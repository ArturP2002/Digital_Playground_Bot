import { Inject, Injectable, Optional } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { decodeCursor, encodeCursor, parseLimit } from '../common/query';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import {
  ballStakeLegs,
  gameRounds,
  gameStakes,
  jackpotAccounts,
  roundSettlements,
  users,
  walletOperations,
} from '../db/schema';
import { DEFAULT_MIN_WALLET_NANOTONS, nanotonsToString, parseNanotons, readSettingNanotons } from '../ton/nanotons';
import { TonLedgerService } from '../ton/ton-ledger.service';
import { GameFundsService } from './game-funds.service';
import { assertBallSector, settleBallRound, type BallSector } from './math/ball';
import { RealtimeService } from './realtime.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ballWinningSector, elapsedSince } from './round-clock';
import {
  BALL_LOCK_DELAY_KEY,
  BALL_MAINTENANCE_KEY,
  BALL_MIN_PLAYERS_KEY,
  BALL_MIN_STAKE_KEY,
  BALL_RULES_TITLE,
  BALL_SPIN_MS_KEY,
  BALL_WAIT_TIMEOUT_KEY,
  DEFAULT_BALL_LOCK_DELAY_MS,
  DEFAULT_BALL_MIN_PLAYERS,
  DEFAULT_BALL_SPIN_MS,
  DEFAULT_BALL_WAIT_TIMEOUT_SEC,
  readEnvInt,
  readIntSetting,
} from './round.constants';

type RoundRow = typeof gameRounds.$inferSelect;

@Injectable()
export class BallService {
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
    const jackpot = await this.readDisplayJackpot(round);
    return {
      jackpot_nanotons: nanotonsToString(jackpot),
      round: await this.serializeRound(round, userId),
    };
  }

  async getRound(userId: string, roundId: string) {
    await this.processTick();
    const [round] = await this.db.select().from(gameRounds).where(eq(gameRounds.id, roundId)).limit(1);
    if (!round || round.game !== 'ball') throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
    return this.serializeRound(round, userId);
  }

  async stake(userId: string, roundId: string, sectorsRaw: number[], stakePerSectorRaw: string) {
    await this.funds.assertUserActive(userId);
    await this.funds.assertNotMaintenance(BALL_MAINTENANCE_KEY, 'Игра с шаром временно недоступна.');
    const sectors = uniqueSectors(sectorsRaw);
    const perSector = parseNanotons(stakePerSectorRaw, 'stake_per_sector_nanotons');
    const settings = await this.readSettings();
    if (perSector < settings.minStake) {
      throw new ApiException(422, 'HTTP_ERROR', 'Минимальная ставка на сектор — 1 TON.', {
        min_nanotons: nanotonsToString(settings.minStake),
      });
    }
    const total = perSector * BigInt(sectors.length);

    await this.db.transaction(async (tx) => {
      const [round] = await tx.select().from(gameRounds).where(eq(gameRounds.id, roundId)).for('update').limit(1);
      if (!round || round.game !== 'ball') throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
      if (round.status !== 'open') throw new ApiException(409, 'ROUND_CLOSED', 'Раунд закрыт для ставок.');
      const [existing] = await tx
        .select()
        .from(gameStakes)
        .where(and(eq(gameStakes.roundId, round.id), eq(gameStakes.userId, userId)))
        .limit(1);
      if (existing) throw new ApiException(409, 'HTTP_ERROR', 'Вы уже в этом раунде.');

      await this.funds.reserveStake(tx, {
        userId,
        roundId: round.id,
        amount: total,
        game: 'ball',
        title: 'Ставка · Игра с шаром',
        businessRef: `ton:ball:reserve:${round.id}:${userId}`,
      });
      for (const sector of sectors) {
        await tx.insert(ballStakeLegs).values({
          roundId: round.id,
          userId,
          sector,
          amountNanotons: perSector,
        });
      }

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
      if (!round || round.game !== 'ball') throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
      if (round.status !== 'open') {
        throw new ApiException(409, 'ROUND_CLOSED', 'Ставку можно отменить только до блокировки.');
      }
      const [stake] = await tx
        .select()
        .from(gameStakes)
        .where(and(eq(gameStakes.roundId, round.id), eq(gameStakes.userId, userId)))
        .for('update')
        .limit(1);
      if (!stake || stake.status !== 'reserved') {
        throw new ApiException(409, 'HTTP_ERROR', 'Активной ставки нет.');
      }
      await this.funds.refundStake(tx, round, stake, 'ball', 'Возврат · Игра с шаром', 'cancelled_by_player');
      await tx
        .delete(ballStakeLegs)
        .where(and(eq(ballStakeLegs.roundId, round.id), eq(ballStakeLegs.userId, userId)));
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

  async history(userId: string, query: { cursor?: unknown; limit?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [eq(roundSettlements.userId, userId), eq(gameRounds.game, 'ball')];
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
    let active = await this.funds.findActiveRound('ball');
    if (!active) {
      await this.ensureRound();
      return;
    }
    if (active.winningSector == null) {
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
        active = (await this.funds.findActiveRound('ball')) ?? active;
      }
      if (active.status === 'open') {
        const reserved = await this.db
          .select()
          .from(gameStakes)
          .where(and(eq(gameStakes.roundId, active.id), eq(gameStakes.status, 'reserved')));
        if (reserved.length >= settings.minPlayers) {
          await this.lockRound(active.id);
          active = (await this.funds.findActiveRound('ball')) ?? active;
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
      if (elapsedSince(active.runningAt) >= settings.spinMs) {
        await this.settleRound(active.id);
      }
    }
  }

  private async ensureRound() {
    const existing = await this.funds.findActiveRound('ball');
    if (existing) {
      if (existing.winningSector == null) {
        const sector = ballWinningSector(existing.secretSeed, existing.roundNonce, existing.rulesVersion);
        await this.db
          .update(gameRounds)
          .set({ winningSector: sector, updatedAt: new Date() })
          .where(eq(gameRounds.id, existing.id));
        return { ...existing, winningSector: sector };
      }
      return existing;
    }
    const jackpot = await this.readJackpot();
    const created = await this.funds.ensureOpenRound('ball', 'B', { jackpotInNanotons: jackpot });
    const sector = ballWinningSector(created.secretSeed, created.roundNonce, created.rulesVersion);
    const [updated] = await this.db
      .update(gameRounds)
      .set({ winningSector: sector, jackpotInNanotons: jackpot, updatedAt: new Date() })
      .where(eq(gameRounds.id, created.id))
      .returning();
    await this.realtime.publish('game:ball:current', 'ROUND_OPENED', { round_id: updated.id });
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
      const jackpot = await this.funds.lockJackpot(tx);
      await this.funds.escrowReservedStakes(tx, round, 'ball');
      await this.funds.moveJackpotIntoRound(tx, { ...round, jackpotInNanotons: jackpot.row.balanceNanotons }, jackpot.row.balanceNanotons);
      const now = new Date();
      const lockAt = round.confirmExpiresAt ?? new Date(now.getTime() + settings.lockDelayMs);
      const [updated] = await tx
        .update(gameRounds)
        .set({
          status: 'locked',
          lockedAt: now,
          jackpotInNanotons: jackpot.row.balanceNanotons,
          confirmExpiresAt: lockAt,
          waitExpiresAt: null,
          updatedAt: now,
        })
        .where(eq(gameRounds.id, round.id))
        .returning();
      return updated;
    });
    if (!locked) return;
    await this.realtime.publish(`game:ball:${locked.id}`, 'ROUND_LOCKED', {
      round_id: locked.id,
      status: 'locked',
      lock_at: locked.confirmExpiresAt?.toISOString() ?? null,
    });
    await this.realtime.publish('game:ball:current', 'ROUND_LOCKED', {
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
    await this.realtime.publish(`game:ball:${running.id}`, 'BALL_SPINNING', {
      round_id: running.id,
      winning_sector: running.winningSector,
      running_at: running.runningAt?.toISOString() ?? null,
    });
    await this.realtime.publish('game:ball:current', 'BALL_SPINNING', {
      round_id: running.id,
    });
  }

  private async settleRound(roundId: string) {
    let alreadySettled = false;
    const settled = await this.db.transaction(async (tx) => {
      const [round] = await tx.select().from(gameRounds).where(eq(gameRounds.id, roundId)).for('update').limit(1);
      if (!round || round.game !== 'ball') return null;
      if (round.status === 'settled' || round.status === 'cancelled') {
        alreadySettled = true;
        return round;
      }
      if (round.status !== 'running' && round.status !== 'settling') return null;
      const winning = round.winningSector;
      if (winning == null) throw new ApiException(500, 'INTERNAL_ERROR', 'Исход раунда не зафиксирован.');

      await tx
        .update(gameRounds)
        .set({ status: 'settling', updatedAt: new Date() })
        .where(eq(gameRounds.id, round.id));

      const stakes = await tx
        .select()
        .from(gameStakes)
        .where(and(eq(gameStakes.roundId, round.id), inArray(gameStakes.status, ['escrowed', 'reserved', 'settled'])));
      const legs = await tx.select().from(ballStakeLegs).where(eq(ballStakeLegs.roundId, round.id));
      const winners = stakes
        .map((stake) => {
          const onSector = legs
            .filter((leg) => leg.userId === stake.userId && leg.sector === winning)
            .reduce((sum, leg) => sum + leg.amountNanotons, 0n);
          return { playerId: stake.userId, stakeOnWinningSectorNanotons: onSector };
        })
        .filter((row) => row.stakeOnWinningSectorNanotons > 0n);

      const newBets = stakes.reduce((sum, stake) => sum + stake.amountNanotons, 0n);
      const result = settleBallRound(round.jackpotInNanotons, newBets, winners, BigInt(round.feeBpsSnapshot));
      const escrow = round.escrowAccountId
        ? { id: round.escrowAccountId }
        : await this.ledger.ensureRoundEscrow(tx, round.id);
      const fee = await this.funds.feeAccount(tx);
      const jackpot = await this.funds.lockJackpot(tx);
      const escrowTotal = round.jackpotInNanotons + newBets;

      const lines: Array<{ accountId: string; debit: bigint; credit: bigint }> = [
        { accountId: escrow.id, debit: escrowTotal, credit: 0n },
      ];
      if (result.payouts.length > 0) {
        for (const payout of result.payouts) {
          if (payout.payoutNanotons <= 0n) continue;
          const wallet = await this.ledger.ensureUserWallet(tx, payout.playerId);
          lines.push({ accountId: wallet.availableAccountId, debit: 0n, credit: payout.payoutNanotons });
        }
      } else if (result.jackpotOutNanotons > 0n) {
        lines.push({ accountId: jackpot.escrow.id, debit: 0n, credit: result.jackpotOutNanotons });
      }
      if (result.pool.feeNanotons > 0n) {
        lines.push({ accountId: fee.id, debit: 0n, credit: result.pool.feeNanotons });
      }

      const posting = await this.ledger.post(tx, {
        businessRef: `ton:ball:settle:${round.id}`,
        entryType: 'ball_settle',
        metadata: {
          round_id: round.id,
          winning_sector: winning,
          prize_nanotons: result.pool.prizeNanotons.toString(),
          jackpot_out: result.jackpotOutNanotons.toString(),
        },
        lines,
      });

      const payoutByUser = new Map(result.payouts.map((row) => [row.playerId, row.payoutNanotons]));
      if (!posting.replayed) {
        for (const payout of result.payouts) {
          if (payout.payoutNanotons > 0n) {
            await this.ledger.applyWalletDelta(tx, payout.playerId, payout.payoutNanotons, 0n);
          }
        }
        await this.funds.setJackpotBalance(tx, result.jackpotOutNanotons);
        for (const stake of stakes) {
          const payout = payoutByUser.get(stake.userId) ?? 0n;
          const hit = (winners.find((row) => row.playerId === stake.userId)?.stakeOnWinningSectorNanotons ?? 0n) > 0n;
          const outcome = result.jackpotOutNanotons > 0n ? 'carry' : hit ? 'win' : 'loss';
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
            feeNanotons: result.pool.feeNanotons,
            outcome,
            ledgerTransactionId: posting.transactionId,
          });
          await tx.insert(walletOperations).values({
            userId: stake.userId,
            kind: 'game_settle',
            title:
              outcome === 'win'
                ? 'Выигрыш · Игра с шаром'
                : outcome === 'carry'
                  ? 'Джекпот · Игра с шаром'
                  : 'Проигрыш · Игра с шаром',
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
          potNanotons: newBets,
          feeNanotons: result.pool.feeNanotons,
          prizeNanotons: result.pool.prizeNanotons,
          outcome: {
            winning_sector: winning,
            jackpot_in: round.jackpotInNanotons.toString(),
            jackpot_out: result.jackpotOutNanotons.toString(),
            winning_sector_stake: result.winningSectorStakeNanotons.toString(),
          },
          settledAt: now,
          updatedAt: now,
        })
        .where(eq(gameRounds.id, round.id))
        .returning();
      await this.notifications?.enqueueRoundSettlements(tx, round.id, 'ball');
      return updated;
    });

    if (!settled || alreadySettled) return;
    const stakes = await this.db.select().from(gameStakes).where(eq(gameStakes.roundId, settled.id));
    for (const stake of stakes) {
      await this.realtime.publish(`user:${stake.userId}`, 'BALANCE_CHANGED', {
        reason: 'ball_settle',
        round_id: settled.id,
      });
    }
    await this.realtime.publish(`game:ball:${settled.id}`, 'ROUND_SETTLED', { round_id: settled.id });
    await this.realtime.publish('game:ball:current', 'ROUND_SETTLED', { round_id: settled.id });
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
        await this.funds.refundStake(tx, round, stake, 'ball', 'Возврат · Игра с шаром', reason);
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
      await this.notifications?.enqueueRoundSettlements(tx, round.id, 'ball');
      return true;
    });
    if (!cancelled) return false;
    await this.realtime.publish('game:ball:current', 'ROUND_SETTLED', {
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
    const legs = await this.db.select().from(ballStakeLegs).where(eq(ballStakeLegs.roundId, round.id));
    const settlements = await this.db
      .select()
      .from(roundSettlements)
      .where(eq(roundSettlements.roundId, round.id));
    const payoutByUser = new Map(settlements.map((row) => [row.userId, row.payoutNanotons]));
    const revealed = round.status === 'settled';
    const spinning = round.status === 'running' || round.status === 'settling' || revealed;
    const sectorTotals: Record<string, string> = { '1': '0', '2': '0', '3': '0', '4': '0', '5': '0', '6': '0' };
    for (const leg of legs) {
      const key = String(leg.sector);
      sectorTotals[key] = (BigInt(sectorTotals[key] ?? '0') + leg.amountNanotons).toString();
    }
    return {
      id: round.id,
      public_code: round.publicCode,
      game: 'ball',
      status: round.status,
      min_players: (await this.readSettings()).minPlayers,
      jackpot_in_nanotons: nanotonsToString(round.jackpotInNanotons),
      new_bets_nanotons: nanotonsToString(round.potNanotons),
      fee_nanotons: nanotonsToString(round.feeNanotons),
      prize_nanotons: nanotonsToString(round.prizeNanotons),
      jackpot_out_nanotons: revealed
        ? nanotonsToString(BigInt(String(round.outcome.jackpot_out ?? '0')))
        : null,
      winning_sector: spinning ? round.winningSector : null,
      sector_totals: sectorTotals,
      players: stakes.map(({ stake, user }) => {
        const playerLegs = legs.filter((leg) => leg.userId === user.id);
        const sectors = playerLegs.map((leg) => leg.sector).sort((a, b) => a - b);
        const per = playerLegs[0]?.amountNanotons ?? 0n;
        return {
          id: user.id,
          display_name: user.displayName,
          is_self: user.id === viewerId,
          sectors,
          stake_per_sector_nanotons: nanotonsToString(per),
          total_stake_nanotons: nanotonsToString(stake.amountNanotons),
          payout_nanotons: revealed ? nanotonsToString(payoutByUser.get(user.id) ?? 0n) : null,
        };
      }),
      fairness: {
        commit_hash: round.commitHash,
        round_nonce: round.roundNonce,
        rules_version: round.rulesVersion,
        rules_title: BALL_RULES_TITLE,
        secret_seed: revealed ? round.secretSeed : null,
        winning_sector: revealed ? round.winningSector : spinning ? round.winningSector : null,
      },
      running_at: round.runningAt?.toISOString() ?? null,
      wait_expires_at: round.waitExpiresAt?.toISOString() ?? null,
      lock_at: round.confirmExpiresAt?.toISOString() ?? null,
      settled_at: round.settledAt?.toISOString() ?? null,
      created_at: round.createdAt.toISOString(),
      server_timestamp: new Date().toISOString(),
      history_item: revealed ? await this.historyForUser(round.id, viewerId) : null,
    };
  }

  private async serializeHistoryItem(
    settlement: typeof roundSettlements.$inferSelect,
    round: RoundRow,
    userId: string,
  ) {
    const legs = await this.db
      .select()
      .from(ballStakeLegs)
      .where(and(eq(ballStakeLegs.roundId, round.id), eq(ballStakeLegs.userId, userId)));
    const stakes = await this.db.select().from(gameStakes).where(eq(gameStakes.roundId, round.id));
    const revealed = round.status === 'settled';
    const remainingPlayers = stakes.filter((row) => row.status !== 'refunded');
    return {
      id: settlement.id,
      round_id: round.id,
      self_sectors: legs.map((leg) => leg.sector).sort((a, b) => a - b),
      self_stake_nanotons: nanotonsToString(settlement.stakeNanotons),
      winning_sector: revealed ? round.winningSector : null,
      jackpot_in_nanotons: nanotonsToString(round.jackpotInNanotons),
      new_bets_nanotons: nanotonsToString(round.potNanotons),
      fee_nanotons: nanotonsToString(round.feeNanotons),
      prize_nanotons: nanotonsToString(round.prizeNanotons),
      jackpot_out_nanotons: String(round.outcome.jackpot_out ?? '0'),
      payout_nanotons: nanotonsToString(settlement.payoutNanotons),
      net_nanotons: nanotonsToString(settlement.payoutNanotons - settlement.stakeNanotons),
      outcome: settlement.outcome,
      players_count: remainingPlayers.length > 0 ? remainingPlayers.length : stakes.length,
      commit_hash: round.commitHash,
      secret_seed: revealed ? round.secretSeed : null,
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
    await this.realtime.publish(`game:ball:${roundId}`, eventType, { round_id: roundId });
    await this.realtime.publish('game:ball:current', eventType, { round_id: roundId });
    await this.realtime.publish(`user:${userId}`, eventType, { round_id: roundId, game: 'ball' });
    await this.realtime.publish(`user:${userId}`, 'BALANCE_CHANGED', { reason: 'ball_stake', round_id: roundId });
  }

  private async readJackpot() {
    const [row] = await this.db.select().from(jackpotAccounts).where(eq(jackpotAccounts.game, 'ball')).limit(1);
    return row?.balanceNanotons ?? 0n;
  }

  private async readDisplayJackpot(round: RoundRow) {
    if (round.status === 'locked' || round.status === 'running' || round.status === 'settling') {
      return round.jackpotInNanotons;
    }
    return this.readJackpot();
  }

  private async readSettings() {
    const map = await this.funds.settingsMap();
    return {
      minStake: readSettingNanotons(map.get(BALL_MIN_STAKE_KEY), DEFAULT_MIN_WALLET_NANOTONS),
      minPlayers: readEnvInt(
        'BALL_MIN_PLAYERS',
        readIntSetting(map.get(BALL_MIN_PLAYERS_KEY), DEFAULT_BALL_MIN_PLAYERS),
      ),
      waitTimeoutSec: readIntSetting(map.get(BALL_WAIT_TIMEOUT_KEY), DEFAULT_BALL_WAIT_TIMEOUT_SEC),
      lockDelayMs: readEnvInt(
        'BALL_LOCK_DELAY_MS',
        readIntSetting(map.get(BALL_LOCK_DELAY_KEY), DEFAULT_BALL_LOCK_DELAY_MS),
      ),
      spinMs: readEnvInt('BALL_SPIN_MS', readIntSetting(map.get(BALL_SPIN_MS_KEY), DEFAULT_BALL_SPIN_MS)),
    };
  }
}

function uniqueSectors(raw: number[]): BallSector[] {
  const unique = [...new Set(raw)].sort((a, b) => a - b);
  if (unique.length === 0) {
    throw new ApiException(422, 'HTTP_ERROR', 'Выберите хотя бы один сектор.');
  }
  try {
    return unique.map((value) => assertBallSector(value));
  } catch {
    throw new ApiException(422, 'HTTP_ERROR', 'Сектор должен быть целым числом от 1 до 6.');
  }
}
