import { Inject, Injectable, Optional } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { decodeCursor, encodeCursor, parseLimit } from '../common/query';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { gameCashouts, gameRounds, gameStakes, roundSettlements, users, walletOperations } from '../db/schema';
import { DEFAULT_MIN_WALLET_NANOTONS, nanotonsToString, parseNanotons, readSettingNanotons } from '../ton/nanotons';
import { TonLedgerService } from '../ton/ton-ledger.service';
import { GameFundsService } from './game-funds.service';
import { settleRocketRound } from './math/rocket';
import { GAME_FEE_BPS } from './math/fee';
import { RealtimeService } from './realtime.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  elapsedSince,
  rocketCrashElapsedMs,
  rocketMultiplierAtElapsedMs,
} from './round-clock';
import {
  DEFAULT_ROCKET_CRASH_MAX_MS,
  DEFAULT_ROCKET_CRASH_MIN_MS,
  DEFAULT_ROCKET_LOCK_DELAY_MS,
  DEFAULT_ROCKET_MIN_PLAYERS,
  DEFAULT_ROCKET_WAIT_TIMEOUT_SEC,
  GAME_FEE_BPS_KEY,
  ROCKET_CRASH_MAX_KEY,
  ROCKET_CRASH_MIN_KEY,
  ROCKET_LOCK_DELAY_KEY,
  ROCKET_MAINTENANCE_KEY,
  ROCKET_MIN_PLAYERS_KEY,
  ROCKET_MIN_STAKE_KEY,
  ROCKET_RULES_TITLE,
  ROCKET_WAIT_TIMEOUT_KEY,
  readEnvInt,
  readIntSetting,
  readOptionalEnvInt,
} from './round.constants';

type RoundRow = typeof gameRounds.$inferSelect;

@Injectable()
export class RocketService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(TonLedgerService) private readonly ledger: TonLedgerService,
    @Inject(GameFundsService) private readonly funds: GameFundsService,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
    @Optional() @Inject(NotificationsService) private readonly notifications?: NotificationsService,
  ) {}

  async current(userId: string) {
    await this.processTick();
    const round = await this.ensureRound();
    return this.serializeRound(round, userId);
  }

  async getRound(userId: string, roundId: string) {
    await this.processTick();
    const [round] = await this.db.select().from(gameRounds).where(eq(gameRounds.id, roundId)).limit(1);
    if (!round || round.game !== 'rocket') throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
    return this.serializeRound(round, userId);
  }

  async stake(userId: string, roundId: string, stakeRaw: string) {
    await this.funds.assertUserActive(userId);
    await this.funds.assertNotMaintenance(ROCKET_MAINTENANCE_KEY, 'Ракета временно недоступна.');
    const stake = parseNanotons(stakeRaw, 'stake_nanotons');
    const settings = await this.readSettings();
    if (stake < settings.minStake) {
      throw new ApiException(422, 'HTTP_ERROR', 'Минимальная ставка Ракеты — 1 TON.', {
        min_nanotons: nanotonsToString(settings.minStake),
      });
    }

    await this.db.transaction(async (tx) => {
      const [round] = await tx.select().from(gameRounds).where(eq(gameRounds.id, roundId)).for('update').limit(1);
      if (!round || round.game !== 'rocket') throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
      if (round.status !== 'open') throw new ApiException(409, 'ROUND_CLOSED', 'Раунд закрыт для ставок.');
      const [existing] = await tx
        .select()
        .from(gameStakes)
        .where(and(eq(gameStakes.roundId, round.id), eq(gameStakes.userId, userId)))
        .limit(1);
      if (existing && existing.status !== 'refunded') {
        throw new ApiException(409, 'HTTP_ERROR', 'Вы уже в этом раунде.');
      }
      if (existing?.status === 'refunded') {
        throw new ApiException(409, 'HTTP_ERROR', 'Повторный вход в тот же раунд недоступен.');
      }

      await this.funds.reserveStake(tx, {
        userId,
        roundId: round.id,
        amount: stake,
        game: 'rocket',
        title: 'Ставка · Ракета',
        businessRef: `ton:rocket:reserve:${round.id}:${userId}`,
      });

      const stakes = await tx
        .select()
        .from(gameStakes)
        .where(and(eq(gameStakes.roundId, round.id), inArray(gameStakes.status, ['reserved', 'escrowed'])));
      const pot = stakes.reduce((sum, row) => sum + row.amountNanotons, 0n);
      const waitExpiresAt =
        round.waitExpiresAt ?? new Date(Date.now() + settings.waitTimeoutSec * 1000);
      const lockAt =
        stakes.length >= settings.minPlayers
          ? round.confirmExpiresAt ?? new Date(Date.now() + settings.lockDelayMs)
          : null;
      await tx
        .update(gameRounds)
        .set({
          potNanotons: pot,
          waitExpiresAt,
          confirmExpiresAt: lockAt,
          updatedAt: new Date(),
        })
        .where(eq(gameRounds.id, round.id));
    });

    await this.publishRound(roundId, 'BET_ACCEPTED', userId);
    await this.processTick();
    return this.getRound(userId, roundId);
  }

  async cancelStake(userId: string, roundId: string) {
    await this.db.transaction(async (tx) => {
      const [round] = await tx.select().from(gameRounds).where(eq(gameRounds.id, roundId)).for('update').limit(1);
      if (!round || round.game !== 'rocket') throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
      if (round.status !== 'open') throw new ApiException(409, 'ROUND_CLOSED', 'Ставку можно отменить только до блокировки.');
      const [stake] = await tx
        .select()
        .from(gameStakes)
        .where(and(eq(gameStakes.roundId, round.id), eq(gameStakes.userId, userId)))
        .for('update')
        .limit(1);
      if (!stake || stake.status !== 'reserved') {
        throw new ApiException(409, 'HTTP_ERROR', 'Активной ставки нет.');
      }
      await this.funds.refundStake(tx, round, stake, 'rocket', 'Возврат · Ракета', 'cancelled_by_player');
      const remaining = await tx
        .select()
        .from(gameStakes)
        .where(and(eq(gameStakes.roundId, round.id), eq(gameStakes.status, 'reserved')));
      const pot = remaining.reduce((sum, row) => sum + row.amountNanotons, 0n);
      const settings = await this.readSettings();
      await tx
        .update(gameRounds)
        .set({
          potNanotons: pot,
          confirmExpiresAt: remaining.length >= settings.minPlayers ? round.confirmExpiresAt : null,
          waitExpiresAt: remaining.length === 0 ? null : round.waitExpiresAt,
          updatedAt: new Date(),
        })
        .where(eq(gameRounds.id, round.id));
    });
    const snapshot = await this.getRound(userId, roundId);
    await this.publishRound(roundId, 'BET_ACCEPTED', userId);
    return snapshot;
  }

  async cashout(userId: string, roundId: string) {
    await this.funds.assertUserActive(userId);
    await this.db.transaction(async (tx) => {
      const [round] = await tx.select().from(gameRounds).where(eq(gameRounds.id, roundId)).for('update').limit(1);
      if (!round || round.game !== 'rocket') throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
      if (round.status !== 'running' || !round.runningAt) {
        throw new ApiException(409, 'ROUND_CLOSED', 'Фиксация доступна только во время полёта.');
      }
      const elapsed = elapsedSince(round.runningAt);
      const crash = round.crashElapsedMs ?? 0;
      if (elapsed >= crash) {
        throw new ApiException(409, 'ROUND_CLOSED', 'Ракета уже остановилась.');
      }
      const [stake] = await tx
        .select()
        .from(gameStakes)
        .where(and(eq(gameStakes.roundId, round.id), eq(gameStakes.userId, userId)))
        .limit(1);
      if (!stake || (stake.status !== 'escrowed' && stake.status !== 'reserved')) {
        throw new ApiException(409, 'HTTP_ERROR', 'В этом раунде нет вашей ставки.');
      }
      const [existing] = await tx
        .select()
        .from(gameCashouts)
        .where(and(eq(gameCashouts.roundId, round.id), eq(gameCashouts.userId, userId)))
        .for('update')
        .limit(1);
      if (existing) throw new ApiException(409, 'DUPLICATE_REQUEST', 'Фиксация уже сделана.');
      const multiplier = rocketMultiplierAtElapsedMs(elapsed);
      try {
        await tx.insert(gameCashouts).values({
          roundId: round.id,
          userId,
          multiplierMilli: multiplier,
          elapsedMs: elapsed,
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ApiException(409, 'DUPLICATE_REQUEST', 'Фиксация уже сделана.');
        }
        throw error;
      }
    });
    const snapshot = await this.getRound(userId, roundId);
    await this.publishRound(roundId, 'CASHOUT_CONFIRMED', userId);
    return snapshot;
  }

  async history(userId: string, query: { cursor?: unknown; limit?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [eq(roundSettlements.userId, userId), eq(gameRounds.game, 'rocket')];
    if (cursor) {
      conditions.push(
        sql`(${roundSettlements.createdAt}, ${roundSettlements.id}) < (
          select created_at, id from round_settlements where id = ${cursor}
        )`,
      );
    }
    const rows = await this.db
      .select({ settlement: roundSettlements, round: gameRounds })
      .from(roundSettlements)
      .innerJoin(gameRounds, eq(gameRounds.id, roundSettlements.roundId))
      .where(and(...conditions))
      .orderBy(desc(roundSettlements.createdAt), desc(roundSettlements.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const items = [];
    for (const row of page) {
      items.push(await this.serializeHistoryItem(row.settlement, row.round, userId));
    }
    const last = page[page.length - 1];
    return {
      items,
      next_cursor: rows.length > limit && last ? encodeCursor(last.settlement.id) : null,
      limit,
    };
  }

  async processTick() {
    const settings = await this.readSettings();
    let active = await this.funds.findActiveRound('rocket');
    if (!active) {
      await this.ensureRound();
      return;
    }
    if (active.crashElapsedMs == null) {
      active = await this.ensureRound();
    }
    if (active.status === 'open') {
      const stakes = await this.db
        .select()
        .from(gameStakes)
        .where(and(eq(gameStakes.roundId, active.id), eq(gameStakes.status, 'reserved')));
      if (
        active.waitExpiresAt &&
        active.waitExpiresAt.getTime() <= Date.now() &&
        stakes.length < settings.minPlayers
      ) {
        const cancelled = await this.cancelRound(active.id, 'wait_timeout');
        if (cancelled) return;
        active = (await this.funds.findActiveRound('rocket')) ?? active;
      }
      if (active.status === 'open') {
        const reserved = await this.db
          .select()
          .from(gameStakes)
          .where(and(eq(gameStakes.roundId, active.id), eq(gameStakes.status, 'reserved')));
        if (reserved.length >= settings.minPlayers) {
          await this.lockRound(active.id);
          active = (await this.funds.findActiveRound('rocket')) ?? active;
        } else {
          return;
        }
      }
    }
    if (active.status === 'locked') {
      if (!active.confirmExpiresAt || active.confirmExpiresAt.getTime() <= Date.now()) {
        await this.startRunning(active.id);
      }
      return;
    }
    if (active.status === 'running' && active.runningAt) {
      const elapsed = elapsedSince(active.runningAt);
      if (active.crashElapsedMs != null && elapsed >= active.crashElapsedMs) {
        await this.settleRound(active.id);
        return;
      }
      this.realtime.broadcast(`game:rocket:${active.id}`, 'ROCKET_TICK', {
        round_id: active.id,
        elapsed_ms: elapsed,
        multiplier_milli: rocketMultiplierAtElapsedMs(elapsed).toString(),
      });
      this.realtime.broadcast('game:rocket:current', 'ROCKET_TICK', {
        round_id: active.id,
        elapsed_ms: elapsed,
        multiplier_milli: rocketMultiplierAtElapsedMs(elapsed).toString(),
      });
    }
  }

  private async ensureRound() {
    const settings = await this.readSettings();
    const existing = await this.funds.findActiveRound('rocket');
    if (existing) {
      if (existing.crashElapsedMs == null) {
        const crash = rocketCrashElapsedMs(
          existing.secretSeed,
          existing.roundNonce,
          existing.rulesVersion,
          settings.crashMinMs,
          settings.crashMaxMs,
        );
        await this.db
          .update(gameRounds)
          .set({ crashElapsedMs: crash, updatedAt: new Date() })
          .where(eq(gameRounds.id, existing.id));
        return { ...existing, crashElapsedMs: crash };
      }
      return existing;
    }
    const created = await this.funds.ensureOpenRound('rocket', 'R');
    const crash = rocketCrashElapsedMs(
      created.secretSeed,
      created.roundNonce,
      created.rulesVersion,
      settings.crashMinMs,
      settings.crashMaxMs,
    );
    const [updated] = await this.db
      .update(gameRounds)
      .set({ crashElapsedMs: crash, updatedAt: new Date() })
      .where(eq(gameRounds.id, created.id))
      .returning();
    await this.realtime.publish('game:rocket:current', 'ROUND_OPENED', { round_id: updated.id });
    return updated;
  }

  private async lockRound(roundId: string) {
    const locked = await this.db.transaction(async (tx) => {
      const [round] = await tx.select().from(gameRounds).where(eq(gameRounds.id, roundId)).for('update').limit(1);
      if (!round || round.status !== 'open') return null;
      const settings = await this.readSettings();
      const stakes = await tx
        .select()
        .from(gameStakes)
        .where(and(eq(gameStakes.roundId, round.id), eq(gameStakes.status, 'reserved')));
      if (stakes.length < settings.minPlayers) return null;
      await this.funds.escrowReservedStakes(tx, round, 'rocket');
      const now = new Date();
      const lockAt = round.confirmExpiresAt ?? new Date(now.getTime() + settings.lockDelayMs);
      const [updated] = await tx
        .update(gameRounds)
        .set({
          status: 'locked',
          lockedAt: now,
          confirmExpiresAt: lockAt,
          waitExpiresAt: null,
          updatedAt: now,
        })
        .where(eq(gameRounds.id, round.id))
        .returning();
      return updated;
    });
    if (!locked) return;
    await this.realtime.publish(`game:rocket:${locked.id}`, 'ROUND_LOCKED', {
      round_id: locked.id,
      status: 'locked',
      lock_at: locked.confirmExpiresAt?.toISOString() ?? null,
    });
    await this.realtime.publish('game:rocket:current', 'ROUND_LOCKED', {
      round_id: locked.id,
      status: 'locked',
    });
  }

  private async startRunning(roundId: string) {
    const running = await this.db.transaction(async (tx) => {
      const [round] = await tx.select().from(gameRounds).where(eq(gameRounds.id, roundId)).for('update').limit(1);
      if (!round || round.status !== 'locked') return null;
      const now = new Date();
      const [updated] = await tx
        .update(gameRounds)
        .set({
          status: 'running',
          runningAt: now,
          confirmExpiresAt: null,
          updatedAt: now,
        })
        .where(eq(gameRounds.id, round.id))
        .returning();
      return updated;
    });
    if (!running) return;
    await this.realtime.publish(`game:rocket:${running.id}`, 'ROUND_LOCKED', {
      round_id: running.id,
      status: 'running',
      running_at: running.runningAt?.toISOString() ?? null,
    });
    await this.realtime.publish('game:rocket:current', 'ROUND_LOCKED', {
      round_id: running.id,
      status: 'running',
    });
  }

  private async settleRound(roundId: string) {
    let alreadySettled = false;
    const settled = await this.db.transaction(async (tx) => {
      const [round] = await tx.select().from(gameRounds).where(eq(gameRounds.id, roundId)).for('update').limit(1);
      if (!round || round.game !== 'rocket') return null;
      if (round.status === 'settled' || round.status === 'cancelled') {
        alreadySettled = true;
        return round;
      }
      if (round.status !== 'running' && round.status !== 'settling') return null;

      await tx
        .update(gameRounds)
        .set({ status: 'settling', updatedAt: new Date() })
        .where(eq(gameRounds.id, round.id));

      const stakes = await tx
        .select()
        .from(gameStakes)
        .where(and(eq(gameStakes.roundId, round.id), inArray(gameStakes.status, ['escrowed', 'reserved', 'settled'])));
      const cashouts = await tx.select().from(gameCashouts).where(eq(gameCashouts.roundId, round.id));
      const settlement = settleRocketRound(
        stakes.map((stake) => ({ playerId: stake.userId, stakeNanotons: stake.amountNanotons })),
        cashouts.map((row) => ({ playerId: row.userId, multiplierMilli: row.multiplierMilli })),
        BigInt(round.feeBpsSnapshot),
      );

      const escrow = round.escrowAccountId
        ? { id: round.escrowAccountId }
        : await this.ledger.ensureRoundEscrow(tx, round.id);
      const crash = round.crashElapsedMs ?? 0;
      const crashMilli = rocketMultiplierAtElapsedMs(crash);

      if (settlement.kind === 'refund') {
        for (const stake of stakes) {
          if (stake.status === 'settled' || stake.status === 'refunded') continue;
          await this.funds.refundStake(tx, round, stake, 'rocket', 'Возврат · Ракета', 'no_cashouts');
        }
        for (const stake of stakes) {
          await tx
            .insert(roundSettlements)
            .values({
              roundId: round.id,
              userId: stake.userId,
              stakeNanotons: stake.amountNanotons,
              payoutNanotons: stake.amountNanotons,
              feeNanotons: 0n,
              outcome: 'refund',
            })
            .onConflictDoNothing();
        }
        const now = new Date();
        const [updated] = await tx
          .update(gameRounds)
          .set({
            status: 'settled',
            feeNanotons: 0n,
            prizeNanotons: 0n,
            potNanotons: stakes.reduce((sum, stake) => sum + stake.amountNanotons, 0n),
            outcome: {
              kind: 'refund',
              crash_elapsed_ms: crash,
              crash_multiplier_milli: crashMilli.toString(),
            },
            settledAt: now,
            updatedAt: now,
          })
          .where(eq(gameRounds.id, round.id))
          .returning();
        await this.notifications?.enqueueRoundSettlements(tx, round.id, 'rocket');
        return updated;
      }

      const payoutByUser = new Map(settlement.payouts.map((row) => [row.playerId, row.payoutNanotons]));
      const bankNanotons = stakes.reduce((sum, stake) => sum + stake.amountNanotons, 0n);
      const lines = [
        { accountId: escrow.id, debit: bankNanotons, credit: 0n },
        ...settlement.payouts
          .filter((row) => row.payoutNanotons > 0n)
          .map((row) => ({
            accountId: '',
            debit: 0n,
            credit: row.payoutNanotons,
            userId: row.playerId,
          })),
      ];
      const resolved = [];
      for (const line of lines) {
        if ('userId' in line && line.userId) {
          const wallet = await this.ledger.ensureUserWallet(tx, line.userId);
          resolved.push({ accountId: wallet.availableAccountId, debit: 0n, credit: line.credit });
        } else {
          resolved.push({ accountId: line.accountId, debit: line.debit, credit: line.credit });
        }
      }
      if (settlement.feeNanotons > 0n) {
        const fee = await this.funds.feeAccount(tx);
        resolved.push({ accountId: fee.id, debit: 0n, credit: settlement.feeNanotons });
      }
      const posting = await this.ledger.post(tx, {
        businessRef: `ton:rocket:settle:${round.id}`,
        entryType: 'rocket_settle',
        metadata: {
          round_id: round.id,
          prize_nanotons: settlement.prizeNanotons.toString(),
          fee_nanotons: settlement.feeNanotons.toString(),
        },
        lines: resolved,
      });
      if (!posting.replayed) {
        for (const payout of settlement.payouts) {
          if (payout.payoutNanotons > 0n) {
            await this.ledger.applyWalletDelta(tx, payout.playerId, payout.payoutNanotons, 0n);
          }
        }
        for (const stake of stakes) {
          const payout = payoutByUser.get(stake.userId) ?? 0n;
          await tx
            .update(gameStakes)
            .set({
              status: 'settled',
              settleLedgerTransactionId: posting.transactionId,
              updatedAt: new Date(),
            })
            .where(eq(gameStakes.id, stake.id));
          await tx.insert(roundSettlements).values({
            roundId: round.id,
            userId: stake.userId,
            stakeNanotons: stake.amountNanotons,
            payoutNanotons: payout,
            feeNanotons: settlement.feeNanotons,
            outcome: payout > 0n ? 'win' : 'loss',
            ledgerTransactionId: posting.transactionId,
          });
          await tx.insert(walletOperations).values({
            userId: stake.userId,
            kind: 'game_settle',
            title: payout > 0n ? 'Выигрыш · Ракета' : 'Проигрыш · Ракета',
            deltaAvailableNanotons: payout,
            deltaLockedNanotons: 0n,
            status: 'success',
            reference: `round:${round.id}`,
          });
        }
      }
      const now = new Date();
      const [updated] = await tx
        .update(gameRounds)
        .set({
          status: 'settled',
          feeNanotons: settlement.feeNanotons,
          prizeNanotons: settlement.prizeNanotons,
          potNanotons: bankNanotons,
          outcome: {
            kind: 'paid',
            crash_elapsed_ms: crash,
            crash_multiplier_milli: crashMilli.toString(),
            cashouts: cashouts.map((row) => ({
              user_id: row.userId,
              multiplier_milli: row.multiplierMilli.toString(),
              elapsed_ms: row.elapsedMs,
            })),
          },
          settledAt: now,
          updatedAt: now,
        })
        .where(eq(gameRounds.id, round.id))
        .returning();
      await this.notifications?.enqueueRoundSettlements(tx, round.id, 'rocket');
      return updated;
    });

    if (!settled || alreadySettled) return;
    const stakes = await this.db.select().from(gameStakes).where(eq(gameStakes.roundId, settled.id));
    for (const stake of stakes) {
      await this.realtime.publish(`user:${stake.userId}`, 'BALANCE_CHANGED', {
        reason: 'rocket_settle',
        round_id: settled.id,
      });
    }
    await this.realtime.publish(`game:rocket:${settled.id}`, 'ROUND_SETTLED', {
      round_id: settled.id,
    });
    await this.realtime.publish('game:rocket:current', 'ROUND_SETTLED', {
      round_id: settled.id,
    });
    await this.ensureRound();
  }

  private async cancelRound(roundId: string, reason: string) {
    const cancelled = await this.db.transaction(async (tx) => {
      const [round] = await tx.select().from(gameRounds).where(eq(gameRounds.id, roundId)).for('update').limit(1);
      if (!round || round.status !== 'open') return false;
      const settings = await this.readSettings();
      const reserved = await tx
        .select()
        .from(gameStakes)
        .where(and(eq(gameStakes.roundId, round.id), eq(gameStakes.status, 'reserved')));
      if (
        !round.waitExpiresAt ||
        round.waitExpiresAt.getTime() > Date.now() ||
        reserved.length >= settings.minPlayers
      ) {
        return false;
      }
      const stakes = await tx.select().from(gameStakes).where(eq(gameStakes.roundId, round.id));
      for (const stake of stakes) {
        await this.funds.refundStake(tx, round, stake, 'rocket', 'Возврат · Ракета', reason);
        if (stake.status === 'reserved' || stake.status === 'escrowed') {
          await tx
            .insert(roundSettlements)
            .values({
              roundId: round.id,
              userId: stake.userId,
              stakeNanotons: stake.amountNanotons,
              payoutNanotons: stake.amountNanotons,
              feeNanotons: 0n,
              outcome: 'refund',
            })
            .onConflictDoNothing();
        }
      }
      const now = new Date();
      await tx
        .update(gameRounds)
        .set({
          status: 'cancelled',
          cancelledAt: now,
          waitExpiresAt: null,
          confirmExpiresAt: null,
          updatedAt: now,
        })
        .where(eq(gameRounds.id, round.id));
      await this.notifications?.enqueueRoundSettlements(tx, round.id, 'rocket');
      return true;
    });
    if (!cancelled) return false;
    await this.realtime.publish('game:rocket:current', 'ROUND_SETTLED', {
      round_id: roundId,
      cancelled: true,
      reason,
    });
    await this.ensureRound();
    return true;
  }

  private async serializeRound(round: RoundRow, viewerId: string) {
    const stakes = await this.db
      .select({ stake: gameStakes, user: users })
      .from(gameStakes)
      .innerJoin(users, eq(users.id, gameStakes.userId))
      .where(and(eq(gameStakes.roundId, round.id), inArray(gameStakes.status, ['reserved', 'escrowed', 'settled'])));
    const cashouts = await this.db.select().from(gameCashouts).where(eq(gameCashouts.roundId, round.id));
    const cashoutByUser = new Map(cashouts.map((row) => [row.userId, row]));
    const settlements = await this.db
      .select()
      .from(roundSettlements)
      .where(eq(roundSettlements.roundId, round.id));
    const payoutByUser = new Map(settlements.map((row) => [row.userId, row.payoutNanotons]));
    const revealed = round.status === 'settled';
    const runningElapsed = round.status === 'running' ? elapsedSince(round.runningAt) : 0;
    return {
      id: round.id,
      public_code: round.publicCode,
      game: 'rocket',
      status: round.status,
      min_players: (await this.readSettings()).minPlayers,
      bank_nanotons: nanotonsToString(round.potNanotons),
      fee_nanotons: nanotonsToString(round.feeNanotons),
      prize_nanotons: nanotonsToString(round.prizeNanotons),
      players: stakes.map(({ stake, user }) => {
        const cashout = cashoutByUser.get(user.id);
        return {
          id: user.id,
          display_name: user.displayName,
          stake_nanotons: nanotonsToString(stake.amountNanotons),
          is_self: user.id === viewerId,
          cashout_multiplier_milli: cashout ? cashout.multiplierMilli.toString() : null,
          cashout_elapsed_ms: cashout?.elapsedMs ?? null,
          payout_nanotons: revealed ? nanotonsToString(payoutByUser.get(user.id) ?? 0n) : null,
        };
      }),
      fairness: {
        commit_hash: round.commitHash,
        round_nonce: round.roundNonce,
        rules_version: round.rulesVersion,
        rules_title: ROCKET_RULES_TITLE,
        secret_seed: revealed ? round.secretSeed : null,
        crash_elapsed_ms: revealed ? round.crashElapsedMs : null,
        crash_multiplier_milli:
          revealed && round.crashElapsedMs != null
            ? rocketMultiplierAtElapsedMs(round.crashElapsedMs).toString()
            : null,
      },
      running_at: round.runningAt?.toISOString() ?? null,
      elapsed_ms: round.status === 'running' ? runningElapsed : null,
      multiplier_milli:
        round.status === 'running' ? rocketMultiplierAtElapsedMs(runningElapsed).toString() : null,
      wait_expires_at: round.waitExpiresAt?.toISOString() ?? null,
      lock_at: round.confirmExpiresAt?.toISOString() ?? null,
      settled_at: round.settledAt?.toISOString() ?? null,
      created_at: round.createdAt.toISOString(),
      server_timestamp: new Date().toISOString(),
      history_item: revealed
        ? await this.historyForUser(round.id, viewerId)
        : null,
    };
  }

  private async serializeHistoryItem(
    settlement: typeof roundSettlements.$inferSelect,
    round: RoundRow,
    userId: string,
  ) {
    const [cashout] = await this.db
      .select()
      .from(gameCashouts)
      .where(and(eq(gameCashouts.roundId, round.id), eq(gameCashouts.userId, userId)))
      .limit(1);
    const stakes = await this.db.select().from(gameStakes).where(eq(gameStakes.roundId, round.id));
    const cashouts = await this.db.select().from(gameCashouts).where(eq(gameCashouts.roundId, round.id));
    const revealed = round.status === 'settled';
    const crashMs = revealed ? (round.crashElapsedMs ?? 0) : null;
    const remainingPlayers = stakes.filter((row) => row.status !== 'refunded');
    return {
      id: settlement.id,
      round_id: round.id,
      self_stake_nanotons: nanotonsToString(settlement.stakeNanotons),
      bank_nanotons: nanotonsToString(round.potNanotons),
      fee_nanotons: nanotonsToString(round.feeNanotons),
      prize_nanotons: nanotonsToString(round.prizeNanotons),
      crash_multiplier_milli: crashMs != null ? rocketMultiplierAtElapsedMs(crashMs).toString() : null,
      cashed_out: Boolean(cashout),
      cashout_multiplier_milli: cashout ? cashout.multiplierMilli.toString() : null,
      payout_nanotons: nanotonsToString(settlement.payoutNanotons),
      net_nanotons: nanotonsToString(settlement.payoutNanotons - settlement.stakeNanotons),
      outcome: settlement.outcome,
      players_count: remainingPlayers.length > 0 ? remainingPlayers.length : stakes.length,
      cashouts_count: cashouts.length,
      commit_hash: round.commitHash,
      secret_seed: revealed ? round.secretSeed : null,
      crash_elapsed_ms: crashMs,
      created_at: settlement.createdAt.toISOString(),
    };
  }

  private async historyForUser(roundId: string, userId: string) {
    const [settlement] = await this.db
      .select()
      .from(roundSettlements)
      .where(and(eq(roundSettlements.roundId, roundId), eq(roundSettlements.userId, userId)))
      .limit(1);
    if (!settlement) return null;
    const [round] = await this.db.select().from(gameRounds).where(eq(gameRounds.id, roundId)).limit(1);
    if (!round) return null;
    return this.serializeHistoryItem(settlement, round, userId);
  }

  private async publishRound(roundId: string, eventType: string, userId: string) {
    await this.realtime.publish(`game:rocket:${roundId}`, eventType, {
      round_id: roundId,
    });
    await this.realtime.publish('game:rocket:current', eventType, {
      round_id: roundId,
    });
    await this.realtime.publish(`user:${userId}`, eventType, {
      round_id: roundId,
      game: 'rocket',
    });
    await this.realtime.publish(`user:${userId}`, 'BALANCE_CHANGED', {
      reason: 'rocket_stake',
      round_id: roundId,
    });
  }

  async readSettings() {
    const map = await this.funds.settingsMap();
    const crashMin = readEnvInt(
      'ROCKET_CRASH_MIN_MS',
      readIntSetting(map.get(ROCKET_CRASH_MIN_KEY), DEFAULT_ROCKET_CRASH_MIN_MS),
    );
    const crashMax = readEnvInt(
      'ROCKET_CRASH_MAX_MS',
      readIntSetting(map.get(ROCKET_CRASH_MAX_KEY), DEFAULT_ROCKET_CRASH_MAX_MS),
    );
    const fixedCrash = readOptionalEnvInt('ROCKET_CRASH_MS');
    return {
      minStake: readSettingNanotons(map.get(ROCKET_MIN_STAKE_KEY), DEFAULT_MIN_WALLET_NANOTONS),
      minPlayers: readEnvInt(
        'ROCKET_MIN_PLAYERS',
        readIntSetting(map.get(ROCKET_MIN_PLAYERS_KEY), DEFAULT_ROCKET_MIN_PLAYERS),
      ),
      waitTimeoutSec: readIntSetting(map.get(ROCKET_WAIT_TIMEOUT_KEY), DEFAULT_ROCKET_WAIT_TIMEOUT_SEC),
      lockDelayMs: readEnvInt(
        'ROCKET_LOCK_DELAY_MS',
        readIntSetting(map.get(ROCKET_LOCK_DELAY_KEY), DEFAULT_ROCKET_LOCK_DELAY_MS),
      ),
      crashMinMs: fixedCrash ?? crashMin,
      crashMaxMs: fixedCrash ?? crashMax,
      feeBps: readIntSetting(map.get(GAME_FEE_BPS_KEY), Number(GAME_FEE_BPS)),
    };
  }
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let i = 0; i < 4 && current; i += 1) {
    if (typeof current === 'object' && current && 'code' in current && (current as { code?: string }).code === '23505') {
      return true;
    }
    current = typeof current === 'object' && current && 'cause' in current ? (current as { cause?: unknown }).cause : null;
  }
  return false;
}
