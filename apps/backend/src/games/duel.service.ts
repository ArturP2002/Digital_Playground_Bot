import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { and, desc, eq, inArray, lte, or, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { decodeCursor, encodeCursor, parseLimit } from '../common/query';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import {
  duelConfirmations,
  duelInvites,
  duels,
  gameRounds,
  gameRulesVersions,
  gameStakes,
  platformSettings,
  roundSettlements,
  users,
  walletOperations,
} from '../db/schema';
import type { DbTransaction } from '../db/tx';
import { computeDuelPool, pickDuelWinner, winChanceHundredths } from './math/duel';
import { GAME_FEE_BPS } from './math/fee';
import {
  commitHash,
  createInviteToken,
  createRoundNonce,
  createSecretSeed,
  DUEL_RULES_TITLE,
  DUEL_RULES_VERSION,
  unbiasedRoll,
  verifyCommit,
} from './fairness';
import {
  ACTIVE_DUEL_STATUSES,
  DEFAULT_DUEL_CONFIRM_TIMEOUT_SEC,
  DEFAULT_DUEL_RUNNING_MS,
  DEFAULT_DUEL_WAIT_TIMEOUT_SEC,
  DUEL_CONFIRM_TIMEOUT_KEY,
  DUEL_MAINTENANCE_KEY,
  DUEL_MIN_STAKE_KEY,
  DUEL_RUNNING_MS_KEY,
  DUEL_WAIT_TIMEOUT_KEY,
  GAME_FEE_BPS_KEY,
} from './duel.constants';
import { readIntSetting, readOptionalEnvInt } from './round.constants';
import { RealtimeService } from './realtime.service';
import { DEFAULT_MIN_WALLET_NANOTONS, nanotonsToString, parseNanotons, readSettingNanotons } from '../ton/nanotons';
import { TonLedgerService } from '../ton/ton-ledger.service';
import { TON_PLATFORM_FEE_CODE } from '../ton/ton.constants';
import { NotificationsService } from '../notifications/notifications.service';

type DuelRow = typeof duels.$inferSelect;
type RoundRow = typeof gameRounds.$inferSelect;

@Injectable()
export class DuelService {
  private readonly settleTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(TonLedgerService) private readonly ledger: TonLedgerService,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
    @Optional() @Inject(NotificationsService) private readonly notifications?: NotificationsService,
  ) {}

  async listPublic(userId: string) {
    const rows = await this.db
      .select({ duel: duels, round: gameRounds })
      .from(duels)
      .innerJoin(gameRounds, eq(gameRounds.id, duels.roundId))
      .where(
        and(
          eq(duels.visibility, 'public'),
          inArray(duels.uiStatus, ['open', 'waiting']),
          sql`${duels.opponentUserId} IS NULL`,
        ),
      )
      .orderBy(desc(duels.createdAt))
      .limit(50);
    const items = [];
    for (const row of rows.filter((item) => item.duel.creatorUserId !== userId)) {
      items.push(await this.serializeRoom(row.duel, row.round, userId));
    }
    return items;
  }

  async listMine(userId: string) {
    const rows = await this.db
      .select({ duel: duels, round: gameRounds })
      .from(duels)
      .innerJoin(gameRounds, eq(gameRounds.id, duels.roundId))
      .where(
        and(
          or(eq(duels.creatorUserId, userId), eq(duels.opponentUserId, userId)),
          inArray(duels.uiStatus, [...ACTIVE_DUEL_STATUSES]),
        ),
      )
      .orderBy(desc(duels.updatedAt));
    const items = [];
    for (const row of rows) {
      items.push(await this.serializeRoom(row.duel, row.round, userId));
    }
    return items;
  }

  async getDuel(userId: string, duelId: string) {
    const loaded = await this.loadDuel(duelId);
    this.assertCanView(loaded.duel, userId);
    return this.serializeRoom(loaded.duel, loaded.round, userId);
  }

  async getByInvite(userId: string, tokenOrParam: string) {
    const invite = await this.findInvite(tokenOrParam);
    const loaded = await this.loadDuel(invite.duelId);
    if (loaded.duel.creatorUserId === userId) {
      return this.serializeRoom(loaded.duel, loaded.round, userId, invite, { revealInvite: true });
    }
    if (loaded.duel.uiStatus !== 'open' && loaded.duel.uiStatus !== 'waiting') {
      if (loaded.duel.opponentUserId === userId) {
        return this.serializeRoom(loaded.duel, loaded.round, userId, invite, { revealInvite: true });
      }
      throw new ApiException(409, 'ROUND_CLOSED', 'Эта дуэль уже закрыта.');
    }
    if (invite.expiresAt && invite.expiresAt.getTime() <= Date.now()) {
      throw new ApiException(409, 'ROUND_CLOSED', 'Приглашение истекло.');
    }
    return this.serializeRoom(loaded.duel, loaded.round, userId, invite, { revealInvite: true });
  }

  async create(userId: string, stakeRaw: string, visibility: 'public' | 'private') {
    await this.assertUserActive(userId);
    await this.assertNotMaintenance();
    const stake = parseNanotons(stakeRaw, 'stake_nanotons');
    const settings = await this.readSettings();
    if (stake < settings.minStake) {
      throw new ApiException(422, 'HTTP_ERROR', 'Минимальная ставка Дуэли — 1 TON.', {
        min_nanotons: nanotonsToString(settings.minStake),
      });
    }

    const created = await this.db.transaction(async (tx) => {
      const rules = await this.requireRules(tx);
      const feeBps = await this.currentFeeBps(tx, rules.feeBps);
      await this.ledger.ensureUserWallet(tx, userId);
      const wallet = await this.ledger.lockWallet(tx, userId);
      await this.assertNoActiveDuel(tx, userId);
      if (wallet.availableNanotons < stake) {
        throw new ApiException(422, 'INSUFFICIENT_FUNDS', 'Недостаточно TON.', {
          available_nanotons: nanotonsToString(wallet.availableNanotons),
        });
      }

      const secret = createSecretSeed();
      const nonce = createRoundNonce();
      const waitExpiresAt = new Date(Date.now() + settings.waitTimeoutSec * 1000);
      const [round] = await tx
        .insert(gameRounds)
        .values({
          game: 'duel',
          publicCode: `D${randomBytes(4).toString('hex').toUpperCase()}`,
          status: 'open',
          rulesVersionId: rules.id,
          rulesVersion: rules.version,
          feeBpsSnapshot: feeBps,
          commitHash: commitHash(secret, nonce, rules.version),
          roundNonce: nonce,
          secretSeed: secret,
          potNanotons: stake,
          waitExpiresAt,
        })
        .returning();

      const escrow = await this.ledger.ensureRoundEscrow(tx, round.id);
      await tx
        .update(gameRounds)
        .set({ escrowAccountId: escrow.id, updatedAt: new Date() })
        .where(eq(gameRounds.id, round.id));

      const [duel] = await tx
        .insert(duels)
        .values({
          roundId: round.id,
          visibility,
          uiStatus: visibility === 'private' ? 'waiting' : 'open',
          creatorUserId: userId,
          creatorStakeNanotons: stake,
        })
        .returning();

      await this.reserveStake(tx, {
        userId,
        roundId: round.id,
        amount: stake,
        wallet,
        title: 'Ставка · Дуэль',
      });

      let invite: typeof duelInvites.$inferSelect | null = null;
      if (visibility === 'private') {
        const token = createInviteToken();
        const [row] = await tx
          .insert(duelInvites)
          .values({
            duelId: duel.id,
            token,
            startParam: `duel_${token}`,
            expiresAt: waitExpiresAt,
          })
          .returning();
        invite = row;
      }

      return { duel, round: { ...round, escrowAccountId: escrow.id }, invite };
    });

    const room = await this.serializeRoom(created.duel, created.round, userId, created.invite);
    await this.publishRoom(created.duel.id, 'ROUND_OPENED', room, [userId]);
    return room;
  }

  async join(userId: string, duelId: string, stakeRaw: string, invitationToken?: string) {
    await this.assertUserActive(userId);
    await this.assertNotMaintenance();
    const stake = parseNanotons(stakeRaw, 'stake_nanotons');
    const settings = await this.readSettings();
    if (stake < settings.minStake) {
      throw new ApiException(422, 'HTTP_ERROR', 'Минимальная ставка Дуэли — 1 TON.', {
        min_nanotons: nanotonsToString(settings.minStake),
      });
    }

    const joined = await this.db.transaction(async (tx) => {
      const [duel] = await tx.select().from(duels).where(eq(duels.id, duelId)).for('update').limit(1);
      if (!duel) throw new ApiException(404, 'HTTP_ERROR', 'Дуэль не найдена.');
      if (duel.creatorUserId === userId) {
        throw new ApiException(409, 'HTTP_ERROR', 'Нельзя играть против себя.', { reason: 'SELF_DUEL' });
      }
      if (duel.opponentUserId || (duel.uiStatus !== 'open' && duel.uiStatus !== 'waiting')) {
        throw new ApiException(409, 'ROUND_CLOSED', 'Комната уже занята или закрыта.');
      }
      if (duel.visibility === 'private') {
        const invite = await this.findInviteTx(tx, invitationToken ?? '');
        if (invite.duelId !== duel.id) {
          throw new ApiException(403, 'FORBIDDEN', 'Неверное приглашение.');
        }
        if (invite.consumedAt) {
          throw new ApiException(409, 'ROUND_CLOSED', 'Приглашение уже использовано.');
        }
        if (invite.expiresAt && invite.expiresAt.getTime() <= Date.now()) {
          throw new ApiException(409, 'ROUND_CLOSED', 'Приглашение истекло.');
        }
      }

      const [round] = await tx
        .select()
        .from(gameRounds)
        .where(eq(gameRounds.id, duel.roundId))
        .for('update')
        .limit(1);
      if (!round || round.status !== 'open') {
        throw new ApiException(409, 'ROUND_CLOSED', 'Раунд закрыт.');
      }
      if (round.waitExpiresAt && round.waitExpiresAt.getTime() <= Date.now()) {
        throw new ApiException(409, 'ROUND_CLOSED', 'Время ожидания соперника истекло.');
      }

      await this.ledger.ensureUserWallet(tx, userId);
      const wallet = await this.ledger.lockWallet(tx, userId);
      await this.assertNoActiveDuel(tx, userId, duel.id);
      if (wallet.availableNanotons < stake) {
        throw new ApiException(422, 'INSUFFICIENT_FUNDS', 'Недостаточно TON.', {
          available_nanotons: nanotonsToString(wallet.availableNanotons),
        });
      }

      await this.reserveStake(tx, {
        userId,
        roundId: round.id,
        amount: stake,
        wallet,
        title: 'Ставка · Дуэль',
      });

      const confirmExpiresAt = new Date(Date.now() + settings.confirmTimeoutSec * 1000);
      const [updatedDuel] = await tx
        .update(duels)
        .set({
          opponentUserId: userId,
          opponentStakeNanotons: stake,
          uiStatus: 'confirm',
          updatedAt: new Date(),
        })
        .where(eq(duels.id, duel.id))
        .returning();
      const [updatedRound] = await tx
        .update(gameRounds)
        .set({
          potNanotons: duel.creatorStakeNanotons + stake,
          confirmExpiresAt,
          waitExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(eq(gameRounds.id, round.id))
        .returning();

      if (duel.visibility === 'private') {
        await tx
          .update(duelInvites)
          .set({ consumedAt: new Date() })
          .where(eq(duelInvites.duelId, duel.id));
      }

      return { duel: updatedDuel, round: updatedRound };
    });

    const room = await this.serializeRoom(joined.duel, joined.round, userId);
    await this.publishRoom(joined.duel.id, 'DUEL_JOINED', room, [
      joined.duel.creatorUserId,
      userId,
    ]);
    return room;
  }

  async confirm(userId: string, duelId: string) {
    const confirmed = await this.db.transaction(async (tx) => {
      const [duel] = await tx.select().from(duels).where(eq(duels.id, duelId)).for('update').limit(1);
      if (!duel) throw new ApiException(404, 'HTTP_ERROR', 'Дуэль не найдена.');
      if (duel.creatorUserId !== userId && duel.opponentUserId !== userId) {
        throw new ApiException(403, 'FORBIDDEN', 'Вы не участник этой дуэли.');
      }
      if (duel.uiStatus !== 'confirm' || !duel.opponentUserId || duel.opponentStakeNanotons == null) {
        throw new ApiException(409, 'ROUND_CLOSED', 'Дуэль ещё не готова к подтверждению.');
      }
      const [round] = await tx
        .select()
        .from(gameRounds)
        .where(eq(gameRounds.id, duel.roundId))
        .for('update')
        .limit(1);
      if (!round) throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
      if (round.confirmExpiresAt && round.confirmExpiresAt.getTime() <= Date.now()) {
        throw new ApiException(409, 'ROUND_CLOSED', 'Время подтверждения истекло.');
      }

      await tx
        .insert(duelConfirmations)
        .values({ duelId: duel.id, userId })
        .onConflictDoNothing();

      const creatorConfirmed = duel.creatorConfirmed || duel.creatorUserId === userId;
      const opponentConfirmed = duel.opponentConfirmed || duel.opponentUserId === userId;
      const both = creatorConfirmed && opponentConfirmed;

      let nextDuel = (
        await tx
          .update(duels)
          .set({
            creatorConfirmed,
            opponentConfirmed,
            uiStatus: both ? 'locked' : 'confirm',
            updatedAt: new Date(),
          })
          .where(eq(duels.id, duel.id))
          .returning()
      )[0];
      let nextRound = round;

      if (both) {
        nextRound = await this.lockAndRun(tx, nextDuel, round);
        nextDuel = (
          await tx
            .update(duels)
            .set({ uiStatus: 'running', updatedAt: new Date() })
            .where(eq(duels.id, duel.id))
            .returning()
        )[0];
      }

      return { duel: nextDuel, round: nextRound, both };
    });

    const room = await this.serializeRoom(confirmed.duel, confirmed.round, userId);
    await this.publishRoom(confirmed.duel.id, bothEvent(confirmed.both), room, [
      confirmed.duel.creatorUserId,
      confirmed.duel.opponentUserId!,
    ]);
    if (confirmed.both) {
      this.scheduleSettle(confirmed.duel.id, await this.runningMs());
    }
    return room;
  }

  async cancel(userId: string, duelId: string) {
    const cancelled = await this.db.transaction(async (tx) => {
      const [duel] = await tx.select().from(duels).where(eq(duels.id, duelId)).for('update').limit(1);
      if (!duel) throw new ApiException(404, 'HTTP_ERROR', 'Дуэль не найдена.');
      if (duel.creatorUserId !== userId && duel.opponentUserId !== userId) {
        throw new ApiException(403, 'FORBIDDEN', 'Вы не участник этой дуэли.');
      }
      return this.cancelLocked(tx, duel, 'cancelled_by_player');
    });
    const room = await this.serializeRoom(cancelled.duel, cancelled.round, userId);
    await this.publishRoom(
      cancelled.duel.id,
      'ROUND_SETTLED',
      { ...room, cancelled: true },
      [cancelled.duel.creatorUserId, cancelled.duel.opponentUserId].filter(Boolean) as string[],
    );
    return room;
  }

  async history(userId: string, query: { cursor?: unknown; limit?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [eq(roundSettlements.userId, userId)];
    if (cursor) {
      conditions.push(
        sql`(${roundSettlements.createdAt}, ${roundSettlements.id}) < (
          select created_at, id from round_settlements where id = ${cursor}
        )`,
      );
    }
    const rows = await this.db
      .select({
        settlement: roundSettlements,
        round: gameRounds,
        duel: duels,
      })
      .from(roundSettlements)
      .innerJoin(gameRounds, eq(gameRounds.id, roundSettlements.roundId))
      .innerJoin(duels, eq(duels.roundId, gameRounds.id))
      .where(and(...conditions, eq(gameRounds.game, 'duel')))
      .orderBy(desc(roundSettlements.createdAt), desc(roundSettlements.id))
      .limit(limit + 1);

    const page = rows.slice(0, limit);
    const items = [];
    for (const row of page) {
      items.push(await this.serializeHistoryItem(row.settlement, row.round, row.duel, userId));
    }
    const last = page[page.length - 1];
    return {
      items,
      next_cursor: rows.length > limit && last ? encodeCursor(last.settlement.id) : null,
      limit,
    };
  }

  async fairness(userId: string | null, roundId: string) {
    const [round] = await this.db.select().from(gameRounds).where(eq(gameRounds.id, roundId)).limit(1);
    if (!round) throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
    if (round.game === 'duel' && userId) {
      const [duel] = await this.db.select().from(duels).where(eq(duels.roundId, round.id)).limit(1);
      if (duel) this.assertCanView(duel, userId, true);
    }
    const revealed = round.status === 'settled';
    return {
      round_id: round.id,
      public_code: round.publicCode,
      game: round.game,
      status: round.status,
      commit_hash: round.commitHash,
      round_nonce: round.roundNonce,
      rules_version: round.rulesVersion,
      rules_title: DUEL_RULES_TITLE,
      fee_bps_snapshot: round.feeBpsSnapshot,
      secret_seed: revealed ? round.secretSeed : null,
      roll: revealed && round.roll != null ? round.roll.toString() : null,
      pot_nanotons: nanotonsToString(round.potNanotons),
      fee_nanotons: nanotonsToString(round.feeNanotons),
      prize_nanotons: nanotonsToString(round.prizeNanotons),
      outcome: revealed ? round.outcome : {},
      verified:
        revealed &&
        verifyCommit(round.secretSeed, round.roundNonce, round.rulesVersion, round.commitHash),
    };
  }

  async processTimeouts() {
    const now = new Date();
    const waiting = await this.db
      .select({ duel: duels, round: gameRounds })
      .from(duels)
      .innerJoin(gameRounds, eq(gameRounds.id, duels.roundId))
      .where(
        and(
          inArray(duels.uiStatus, ['open', 'waiting']),
          sql`${gameRounds.waitExpiresAt} IS NOT NULL`,
          lte(gameRounds.waitExpiresAt, now),
        ),
      );
    for (const row of waiting) {
      await this.cancelBySystem(row.duel.id, 'wait_timeout');
    }

    const confirming = await this.db
      .select({ duel: duels, round: gameRounds })
      .from(duels)
      .innerJoin(gameRounds, eq(gameRounds.id, duels.roundId))
      .where(
        and(
          eq(duels.uiStatus, 'confirm'),
          sql`${gameRounds.confirmExpiresAt} IS NOT NULL`,
          lte(gameRounds.confirmExpiresAt, now),
        ),
      );
    for (const row of confirming) {
      await this.cancelBySystem(row.duel.id, 'confirm_timeout');
    }

    const runningMs = await this.runningMs();
    const due = await this.db
      .select({ duel: duels, round: gameRounds })
      .from(duels)
      .innerJoin(gameRounds, eq(gameRounds.id, duels.roundId))
      .where(
        and(
          inArray(duels.uiStatus, ['locked', 'running', 'settling']),
          sql`${gameRounds.runningAt} IS NOT NULL`,
        ),
      );
    for (const row of due) {
      const started = row.round.runningAt?.getTime() ?? 0;
      if (started + runningMs <= Date.now()) {
        await this.settleDuel(row.duel.id);
      }
    }
  }

  async settleDuel(duelId: string) {
    const timer = this.settleTimers.get(duelId);
    if (timer) {
      clearTimeout(timer);
      this.settleTimers.delete(duelId);
    }

    const settled = await this.db.transaction(async (tx) => {
      const [duel] = await tx.select().from(duels).where(eq(duels.id, duelId)).for('update').limit(1);
      if (!duel || !duel.opponentUserId || duel.opponentStakeNanotons == null) return null;
      if (duel.uiStatus === 'settled') return { duel, round: await this.requireRound(tx, duel.roundId) };
      if (duel.uiStatus !== 'running' && duel.uiStatus !== 'locked' && duel.uiStatus !== 'settling') {
        return null;
      }
      const [round] = await tx
        .select()
        .from(gameRounds)
        .where(eq(gameRounds.id, duel.roundId))
        .for('update')
        .limit(1);
      if (!round) return null;
      if (round.status === 'settled') return { duel, round };

      const pool = computeDuelPool(
        duel.creatorStakeNanotons,
        duel.opponentStakeNanotons,
        BigInt(round.feeBpsSnapshot),
      );
      const roll = unbiasedRoll(
        round.secretSeed,
        round.roundNonce,
        round.rulesVersion,
        `${duel.creatorStakeNanotons}:${duel.opponentStakeNanotons}`,
        pool.bankNanotons,
      );
      const winnerSide = pickDuelWinner(duel.creatorStakeNanotons, duel.opponentStakeNanotons, roll);
      const winnerUserId = winnerSide === 'A' ? duel.creatorUserId : duel.opponentUserId;

      await tx
        .update(gameRounds)
        .set({ status: 'settling', updatedAt: new Date() })
        .where(eq(gameRounds.id, round.id));

      const escrow = round.escrowAccountId
        ? { id: round.escrowAccountId }
        : await this.ledger.ensureRoundEscrow(tx, round.id);
      const feeAccount = await this.ledger.getSystemAccount(tx, TON_PLATFORM_FEE_CODE);
      const winnerWallet = await this.ledger.ensureUserWallet(tx, winnerUserId);

      const posting = await this.ledger.post(tx, {
        businessRef: `ton:duel:settle:${round.id}`,
        entryType: 'duel_settle',
        metadata: {
          duel_id: duel.id,
          round_id: round.id,
          winner_user_id: winnerUserId,
          prize_nanotons: nanotonsToString(pool.prizeNanotons),
          fee_nanotons: nanotonsToString(pool.feeNanotons),
        },
        lines: [
          { accountId: escrow.id, debit: pool.bankNanotons, credit: 0n },
          { accountId: winnerWallet.availableAccountId, debit: 0n, credit: pool.prizeNanotons },
          ...(pool.feeNanotons > 0n
            ? [{ accountId: feeAccount.id, debit: 0n, credit: pool.feeNanotons }]
            : []),
        ],
      });

      if (!posting.replayed) {
        await this.ledger.applyWalletDelta(tx, winnerUserId, pool.prizeNanotons, 0n);

        const stakes = await tx.select().from(gameStakes).where(eq(gameStakes.roundId, round.id));
        for (const stake of stakes) {
          const won = stake.userId === winnerUserId;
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
            payoutNanotons: won ? pool.prizeNanotons : 0n,
            feeNanotons: pool.feeNanotons,
            outcome: won ? 'win' : 'loss',
            ledgerTransactionId: posting.transactionId,
          });
          await tx.insert(walletOperations).values({
            userId: stake.userId,
            kind: 'game_settle',
            title: won ? 'Выигрыш · Дуэль' : 'Проигрыш · Дуэль',
            deltaAvailableNanotons: won ? pool.prizeNanotons : 0n,
            deltaLockedNanotons: 0n,
            status: 'success',
            reference: `duel:${duel.id}`,
          });
        }
      }

      const settledAt = new Date();
      const [updatedRound] = await tx
        .update(gameRounds)
        .set({
          status: 'settled',
          roll,
          potNanotons: pool.bankNanotons,
          feeNanotons: pool.feeNanotons,
          prizeNanotons: pool.prizeNanotons,
          outcome: {
            winner_side: winnerSide,
            winner_user_id: winnerUserId,
            roll: roll.toString(),
          },
          settledAt,
          confirmExpiresAt: null,
          updatedAt: settledAt,
        })
        .where(eq(gameRounds.id, round.id))
        .returning();
      const [updatedDuel] = await tx
        .update(duels)
        .set({
          uiStatus: 'settled',
          winnerSide,
          winnerUserId,
          updatedAt: settledAt,
        })
        .where(eq(duels.id, duel.id))
        .returning();
      await this.notifications?.enqueueRoundSettlements(tx, round.id, 'duel');
      return { duel: updatedDuel, round: updatedRound };
    });

    if (!settled) return null;
    const participantIds = [settled.duel.creatorUserId, settled.duel.opponentUserId!];
    for (const userId of participantIds) {
      await this.realtime.publish(`user:${userId}`, 'BALANCE_CHANGED', {
        reason: 'duel_settle',
        duel_id: settled.duel.id,
      });
    }
    const roomForCreator = await this.serializeRoom(settled.duel, settled.round, settled.duel.creatorUserId);
    await this.publishRoom(settled.duel.id, 'ROUND_SETTLED', roomForCreator, participantIds);
    return settled;
  }

  private async lockAndRun(tx: DbTransaction, duel: DuelRow, round: RoundRow) {
    if (!duel.opponentUserId || duel.opponentStakeNanotons == null) {
      throw new ApiException(409, 'INVALID_STATE', 'Нет соперника.');
    }
    const escrow = await this.ledger.ensureRoundEscrow(tx, round.id);
    const stakes = await tx.select().from(gameStakes).where(eq(gameStakes.roundId, round.id));
    for (const stake of stakes) {
      const wallet = await this.ledger.lockWallet(tx, stake.userId);
      const posting = await this.ledger.post(tx, {
        businessRef: `ton:duel:escrow:${round.id}:${stake.userId}`,
        entryType: 'duel_escrow',
        metadata: { duel_id: duel.id, round_id: round.id, user_id: stake.userId },
        lines: [
          { accountId: wallet.lockedAccountId, debit: stake.amountNanotons, credit: 0n },
          { accountId: escrow.id, debit: 0n, credit: stake.amountNanotons },
        ],
      });
      if (posting.replayed) continue;
      await this.ledger.applyWalletDelta(tx, stake.userId, 0n, -stake.amountNanotons);
      await tx
        .update(gameStakes)
        .set({
          status: 'escrowed',
          escrowLedgerTransactionId: posting.transactionId,
          updatedAt: new Date(),
        })
        .where(eq(gameStakes.id, stake.id));
    }

    const now = new Date();
    const [updated] = await tx
      .update(gameRounds)
      .set({
        status: 'running',
        lockedAt: now,
        runningAt: now,
        confirmExpiresAt: null,
        escrowAccountId: escrow.id,
        updatedAt: now,
      })
      .where(eq(gameRounds.id, round.id))
      .returning();
    return updated;
  }

  private async cancelBySystem(duelId: string, reason: string) {
    try {
      const cancelled = await this.db.transaction(async (tx) => {
        const [duel] = await tx.select().from(duels).where(eq(duels.id, duelId)).for('update').limit(1);
        if (!duel) return null;
        return this.cancelLocked(tx, duel, reason);
      });
      if (!cancelled) return;
      const room = await this.serializeRoom(cancelled.duel, cancelled.round, cancelled.duel.creatorUserId);
      await this.publishRoom(
        cancelled.duel.id,
        'ROUND_SETTLED',
        { ...room, cancelled: true, reason },
        [cancelled.duel.creatorUserId, cancelled.duel.opponentUserId].filter(Boolean) as string[],
      );
    } catch {
      // Timeout worker retries on the next tick if the room is still cancellable.
    }
  }

  private async cancelLocked(tx: DbTransaction, duel: DuelRow, reason: string) {
    if (['locked', 'running', 'settling', 'settled', 'cancelled'].includes(duel.uiStatus)) {
      throw new ApiException(409, 'ROUND_CLOSED', 'Дуэль уже зафиксирована и не может быть отменена.');
    }
    const [round] = await tx
      .select()
      .from(gameRounds)
      .where(eq(gameRounds.id, duel.roundId))
      .for('update')
      .limit(1);
    if (!round) throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');

    const stakes = await tx.select().from(gameStakes).where(eq(gameStakes.roundId, round.id));
    for (const stake of stakes) {
      if (stake.status !== 'reserved') continue;
      const wallet = await this.ledger.lockWallet(tx, stake.userId);
      const posting = await this.ledger.post(tx, {
        businessRef: `ton:duel:refund:${round.id}:${stake.userId}`,
        entryType: 'duel_refund',
        metadata: { duel_id: duel.id, reason },
        lines: [
          { accountId: wallet.lockedAccountId, debit: stake.amountNanotons, credit: 0n },
          { accountId: wallet.availableAccountId, debit: 0n, credit: stake.amountNanotons },
        ],
      });
      if (posting.replayed) continue;
      await this.ledger.applyWalletDelta(tx, stake.userId, stake.amountNanotons, -stake.amountNanotons);
      await tx
        .update(gameStakes)
        .set({ status: 'refunded', updatedAt: new Date() })
        .where(eq(gameStakes.id, stake.id));
      await tx.insert(walletOperations).values({
        userId: stake.userId,
        kind: 'game_refund',
        title: 'Возврат · Дуэль',
        deltaAvailableNanotons: stake.amountNanotons,
        deltaLockedNanotons: -stake.amountNanotons,
        status: 'success',
        reference: `duel:${duel.id}`,
      });
    }

    const now = new Date();
    const [updatedRound] = await tx
      .update(gameRounds)
      .set({
        status: 'cancelled',
        cancelledAt: now,
        waitExpiresAt: null,
        confirmExpiresAt: null,
        updatedAt: now,
      })
      .where(eq(gameRounds.id, round.id))
      .returning();
    const [updatedDuel] = await tx
      .update(duels)
      .set({ uiStatus: 'cancelled', updatedAt: now })
      .where(eq(duels.id, duel.id))
      .returning();
    for (const stake of stakes) {
      await this.notifications?.enqueue(tx, {
        userId: stake.userId,
        kind: 'game',
        title: 'Дуэль: возврат ставки',
        preview: 'Дуэль отменена до фиксации',
        body: 'Дуэль отменена до LOCKED. Ставка возвращена без комиссии.',
        businessRef: `notify:duel:cancel:${round.id}:${stake.userId}`,
        deepLink: { type: 'game', game: 'duel' },
      });
    }
    return { duel: updatedDuel, round: updatedRound };
  }

  private async reserveStake(
    tx: DbTransaction,
    input: {
      userId: string;
      roundId: string;
      amount: bigint;
      wallet: { availableAccountId: string; lockedAccountId: string };
      title: string;
    },
  ) {
    const posting = await this.ledger.post(tx, {
      businessRef: `ton:duel:reserve:${input.roundId}:${input.userId}`,
      entryType: 'duel_reserve',
      metadata: { round_id: input.roundId, user_id: input.userId },
      lines: [
        { accountId: input.wallet.availableAccountId, debit: input.amount, credit: 0n },
        { accountId: input.wallet.lockedAccountId, debit: 0n, credit: input.amount },
      ],
    });
    if (posting.replayed) return;
    await this.ledger.applyWalletDelta(tx, input.userId, -input.amount, input.amount);
    await tx.insert(gameStakes).values({
      roundId: input.roundId,
      userId: input.userId,
      amountNanotons: input.amount,
      status: 'reserved',
      reserveLedgerTransactionId: posting.transactionId,
    });
    await tx.insert(walletOperations).values({
      userId: input.userId,
      kind: 'game_lock',
      title: input.title,
      deltaAvailableNanotons: -input.amount,
      deltaLockedNanotons: input.amount,
      status: 'success',
      reference: `round:${input.roundId}`,
    });
  }

  private scheduleSettle(duelId: string, delayMs: number) {
    const existing = this.settleTimers.get(duelId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.settleTimers.delete(duelId);
      void this.settleDuel(duelId);
    }, Math.max(0, delayMs));
    this.settleTimers.set(duelId, timer);
  }

  private async publishRoom(
    duelId: string,
    eventType: string,
    room: Record<string, unknown>,
    userIds: string[],
  ) {
    await this.realtime.publish(`duel:${duelId}`, eventType, {
      duel_id: duelId,
      status: typeof room.status === 'string' ? room.status : null,
    });
    for (const userId of userIds) {
      const loaded = await this.loadDuel(duelId);
      const personal = await this.serializeRoom(loaded.duel, loaded.round, userId);
      await this.realtime.publish(`user:${userId}`, eventType, {
        duel_id: duelId,
        duel: personal,
      });
    }
  }

  private async serializeRoom(
    duel: DuelRow,
    round: RoundRow,
    viewerId: string,
    invite?: typeof duelInvites.$inferSelect | null,
    options?: { revealInvite?: boolean },
  ) {
    const creator = await this.requireUser(duel.creatorUserId);
    const opponent = duel.opponentUserId ? await this.requireUser(duel.opponentUserId) : null;
    const revealed = duel.uiStatus === 'settled';
    const pool =
      duel.opponentStakeNanotons != null
        ? computeDuelPool(duel.creatorStakeNanotons, duel.opponentStakeNanotons, BigInt(round.feeBpsSnapshot))
        : null;
    const inviteRow = invite === undefined ? await this.findInviteByDuel(duel.id) : invite;
    const historyItem =
      revealed ? await this.historyForUser(round.id, duel, viewerId) : null;
    return {
      id: duel.id,
      round_id: round.id,
      public_code: round.publicCode,
      visibility: duel.visibility,
      status: duel.uiStatus,
      invitation_token:
        duel.visibility === 'private' &&
        (options?.revealInvite || viewerId === duel.creatorUserId || viewerId === duel.opponentUserId)
          ? inviteRow?.token ?? null
          : null,
      start_param:
        duel.visibility === 'private' && viewerId === duel.creatorUserId ? inviteRow?.startParam ?? null : null,
      invite_url:
        duel.visibility === 'private' && viewerId === duel.creatorUserId
          ? this.inviteUrl(inviteRow?.startParam ?? null)
          : null,
      creator: {
        id: creator.id,
        display_name: creator.displayName,
        stake_nanotons: nanotonsToString(duel.creatorStakeNanotons),
        confirmed: duel.creatorConfirmed,
        is_self: creator.id === viewerId,
      },
      opponent: opponent
        ? {
            id: opponent.id,
            display_name: opponent.displayName,
            stake_nanotons: nanotonsToString(duel.opponentStakeNanotons ?? 0n),
            confirmed: duel.opponentConfirmed,
            is_self: opponent.id === viewerId,
          }
        : null,
      fairness: {
        commit_hash: round.commitHash,
        round_nonce: round.roundNonce,
        rules_version: DUEL_RULES_TITLE,
        secret_seed: revealed ? round.secretSeed : null,
        roll: revealed && round.roll != null ? round.roll.toString() : null,
      },
      pool: pool
        ? {
            bank_nanotons: nanotonsToString(pool.bankNanotons),
            fee_nanotons: nanotonsToString(pool.feeNanotons),
            prize_nanotons: nanotonsToString(pool.prizeNanotons),
            creator_chance_hundredths: winChanceHundredths(duel.creatorStakeNanotons, pool.bankNanotons),
            opponent_chance_hundredths: winChanceHundredths(duel.opponentStakeNanotons!, pool.bankNanotons),
          }
        : null,
      winner_side: revealed ? duel.winnerSide : null,
      winner_user_id: revealed ? duel.winnerUserId : null,
      wait_expires_at: round.waitExpiresAt?.toISOString() ?? null,
      confirm_expires_at: round.confirmExpiresAt?.toISOString() ?? null,
      running_at: round.runningAt?.toISOString() ?? null,
      settled_at: round.settledAt?.toISOString() ?? null,
      created_at: duel.createdAt.toISOString(),
      history_item: historyItem,
    };
  }

  private inviteUrl(startParam: string | null): string | null {
    const username = process.env.BOT_USERNAME?.trim().replace(/^@/, '');
    if (!username || !startParam) return null;
    return `https://t.me/${username}?start=${encodeURIComponent(startParam)}`;
  }

  private async serializeHistoryItem(
    settlement: typeof roundSettlements.$inferSelect,
    round: RoundRow,
    duel: DuelRow,
    userId: string,
  ) {
    const selfIsCreator = duel.creatorUserId === userId;
    const opponentId = selfIsCreator ? duel.opponentUserId : duel.creatorUserId;
    const opponent = opponentId ? await this.requireUser(opponentId) : null;
    const selfStake = selfIsCreator ? duel.creatorStakeNanotons : (duel.opponentStakeNanotons ?? 0n);
    const opponentStake = selfIsCreator ? (duel.opponentStakeNanotons ?? 0n) : duel.creatorStakeNanotons;
    return {
      id: settlement.id,
      room_id: duel.id,
      round_id: round.id,
      opponent_name: opponent?.displayName ?? 'Соперник',
      self_stake_nanotons: nanotonsToString(selfStake),
      opponent_stake_nanotons: nanotonsToString(opponentStake),
      bank_nanotons: nanotonsToString(round.potNanotons),
      fee_nanotons: nanotonsToString(round.feeNanotons),
      prize_nanotons: nanotonsToString(round.prizeNanotons),
      outcome: settlement.outcome,
      payout_nanotons: nanotonsToString(settlement.payoutNanotons),
      net_nanotons: nanotonsToString(settlement.payoutNanotons - settlement.stakeNanotons),
      commit_hash: round.commitHash,
      secret_seed: round.secretSeed,
      roll: round.roll?.toString() ?? null,
      created_at: settlement.createdAt.toISOString(),
    };
  }

  private async historyForUser(roundId: string, duel: DuelRow, userId: string) {
    const [settlement] = await this.db
      .select()
      .from(roundSettlements)
      .where(and(eq(roundSettlements.roundId, roundId), eq(roundSettlements.userId, userId)))
      .limit(1);
    if (!settlement) return null;
    const [round] = await this.db.select().from(gameRounds).where(eq(gameRounds.id, roundId)).limit(1);
    if (!round) return null;
    return this.serializeHistoryItem(settlement, round, duel, userId);
  }

  private async loadDuel(duelId: string) {
    const [duel] = await this.db.select().from(duels).where(eq(duels.id, duelId)).limit(1);
    if (!duel) throw new ApiException(404, 'HTTP_ERROR', 'Дуэль не найдена.');
    const [round] = await this.db.select().from(gameRounds).where(eq(gameRounds.id, duel.roundId)).limit(1);
    if (!round) throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
    return { duel, round };
  }

  private async requireRound(tx: DbTransaction, roundId: string) {
    const [round] = await tx.select().from(gameRounds).where(eq(gameRounds.id, roundId)).limit(1);
    if (!round) throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
    return round;
  }

  private async requireUser(userId: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new ApiException(404, 'HTTP_ERROR', 'Игрок не найден.');
    return user;
  }

  private async requireRules(tx: DbTransaction) {
    const [rules] = await tx
      .select()
      .from(gameRulesVersions)
      .where(and(eq(gameRulesVersions.game, 'duel'), eq(gameRulesVersions.active, true)))
      .limit(1);
    if (!rules) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Правила Дуэли не настроены.');
    }
    return rules;
  }

  private async assertNoActiveDuel(tx: DbTransaction, userId: string, exceptDuelId?: string) {
    const rows = await tx
      .select({ id: duels.id })
      .from(duels)
      .where(
        and(
          or(eq(duels.creatorUserId, userId), eq(duels.opponentUserId, userId)),
          inArray(duels.uiStatus, [...ACTIVE_DUEL_STATUSES]),
        ),
      );
    if (rows.some((row) => row.id !== exceptDuelId)) {
      throw new ApiException(409, 'HTTP_ERROR', 'Сначала завершите текущую дуэль.');
    }
  }

  private assertCanView(duel: DuelRow, userId: string, allowPublicHistory = false) {
    if (duel.creatorUserId === userId || duel.opponentUserId === userId) return;
    if (duel.visibility === 'public') return;
    if (allowPublicHistory && duel.uiStatus === 'settled') return;
    throw new ApiException(403, 'FORBIDDEN', 'Приватная дуэль доступна только участникам.');
  }

  private async findInvite(tokenOrParam: string) {
    const raw = tokenOrParam.trim();
    const token = raw.startsWith('duel_') ? raw.slice(5) : raw;
    const [invite] = await this.db
      .select()
      .from(duelInvites)
      .where(or(eq(duelInvites.token, token), eq(duelInvites.startParam, raw), eq(duelInvites.startParam, `duel_${token}`)))
      .limit(1);
    if (!invite) throw new ApiException(404, 'HTTP_ERROR', 'Приглашение не найдено.');
    return invite;
  }

  private async findInviteTx(tx: DbTransaction, tokenOrParam: string) {
    const raw = tokenOrParam.trim();
    if (!raw) throw new ApiException(403, 'FORBIDDEN', 'Для приватной дуэли нужно приглашение.');
    const token = raw.startsWith('duel_') ? raw.slice(5) : raw;
    const [invite] = await tx
      .select()
      .from(duelInvites)
      .where(or(eq(duelInvites.token, token), eq(duelInvites.startParam, raw)))
      .limit(1);
    if (!invite) throw new ApiException(403, 'FORBIDDEN', 'Неверное приглашение.');
    return invite;
  }

  private async findInviteByDuel(duelId: string) {
    const [invite] = await this.db.select().from(duelInvites).where(eq(duelInvites.duelId, duelId)).limit(1);
    return invite ?? null;
  }

  private async assertUserActive(userId: string) {
    const user = await this.requireUser(userId);
    if (user.status === 'restricted') {
      throw new ApiException(403, 'FORBIDDEN', 'Аккаунт ограничен.');
    }
  }

  private async assertNotMaintenance() {
    const [row] = await this.db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, DUEL_MAINTENANCE_KEY))
      .limit(1);
    const value = row?.value as { stop_new_rounds?: boolean; enabled?: boolean } | undefined;
    if (value?.stop_new_rounds || value?.enabled) {
      throw new ApiException(409, 'ROUND_CLOSED', 'Дуэль временно недоступна.');
    }
  }

  private async currentFeeBps(tx: DbTransaction, fallback: number): Promise<number> {
    const [row] = await tx
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, GAME_FEE_BPS_KEY))
      .limit(1);
    return readIntSetting(row?.value, fallback);
  }

  private async readSettings() {
    const rows = await this.db.select().from(platformSettings);
    const map = new Map(rows.map((row) => [row.key, row.value]));
    return {
      minStake: readSettingNanotons(map.get(DUEL_MIN_STAKE_KEY), DEFAULT_MIN_WALLET_NANOTONS),
      waitTimeoutSec: readInt(map.get(DUEL_WAIT_TIMEOUT_KEY), DEFAULT_DUEL_WAIT_TIMEOUT_SEC),
      confirmTimeoutSec: readInt(map.get(DUEL_CONFIRM_TIMEOUT_KEY), DEFAULT_DUEL_CONFIRM_TIMEOUT_SEC),
      runningMs: (() => {
        const override = readOptionalEnvInt('DUEL_RUNNING_MS');
        return override ?? readInt(map.get(DUEL_RUNNING_MS_KEY), DEFAULT_DUEL_RUNNING_MS);
      })(),
      feeBps: readInt(map.get(GAME_FEE_BPS_KEY), Number(GAME_FEE_BPS)),
    };
  }

  private async runningMs() {
    return (await this.readSettings()).runningMs;
  }
}

function readInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.floor(value);
  if (typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)) return Number(value);
  return fallback;
}

function bothEvent(both: boolean) {
  return both ? 'ROUND_LOCKED' : 'DUEL_CONFIRMED';
}
