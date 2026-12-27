import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { ApiException } from '../common/api';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import {
  gameRounds,
  gameRulesVersions,
  gameStakes,
  jackpotAccounts,
  platformSettings,
  users,
  walletOperations,
} from '../db/schema';
import type { DbTransaction } from '../db/tx';
import { TonLedgerService } from '../ton/ton-ledger.service';
import { TON_PLATFORM_FEE_CODE } from '../ton/ton.constants';
import {
  commitHash,
  createRoundNonce,
  createSecretSeed,
} from './fairness';
import { ACTIVE_SHARED_ROUND_STATUSES, GAME_FEE_BPS_KEY, readIntSetting } from './round.constants';

type GameKind = 'rocket' | 'ball';
type RoundRow = typeof gameRounds.$inferSelect;

@Injectable()
export class GameFundsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(TonLedgerService) private readonly ledger: TonLedgerService,
  ) {}

  async requireUser(userId: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw new ApiException(404, 'HTTP_ERROR', 'Игрок не найден.');
    return user;
  }

  async assertUserActive(userId: string) {
    const user = await this.requireUser(userId);
    if (user.status === 'restricted') {
      throw new ApiException(403, 'FORBIDDEN', 'Аккаунт ограничен.');
    }
    return user;
  }

  async assertNotMaintenance(key: string, message: string) {
    const [row] = await this.db.select().from(platformSettings).where(eq(platformSettings.key, key)).limit(1);
    const value = row?.value as { stop_new_rounds?: boolean; enabled?: boolean } | undefined;
    if (value?.stop_new_rounds || value?.enabled) {
      throw new ApiException(409, 'ROUND_CLOSED', message);
    }
  }

  async settingsMap() {
    const rows = await this.db.select().from(platformSettings);
    return new Map(rows.map((row) => [row.key, row.value]));
  }

  async currentFeeBps(tx: DbTransaction, fallback: number): Promise<number> {
    const [row] = await tx
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, GAME_FEE_BPS_KEY))
      .limit(1);
    return readIntSetting(row?.value, fallback);
  }

  async requireRules(tx: DbTransaction, game: GameKind) {
    const [rules] = await tx
      .select()
      .from(gameRulesVersions)
      .where(and(eq(gameRulesVersions.game, game), eq(gameRulesVersions.active, true)))
      .limit(1);
    if (!rules) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Правила игры не настроены.');
    }
    return rules;
  }

  async findActiveRound(game: GameKind, executor: Database | DbTransaction = this.db) {
    const [round] = await executor
      .select()
      .from(gameRounds)
      .where(and(eq(gameRounds.game, game), inArray(gameRounds.status, [...ACTIVE_SHARED_ROUND_STATUSES])))
      .limit(1);
    return round ?? null;
  }

  async ensureOpenRound(
    game: GameKind,
    prefix: string,
    extra?: Partial<{
      crashElapsedMs: number;
      winningSector: number;
      jackpotInNanotons: bigint;
    }>,
  ): Promise<RoundRow> {
    const existing = await this.findActiveRound(game);
    if (existing) return existing;

    try {
      return await this.db.transaction(async (tx) => {
        const raced = await this.findActiveRound(game, tx);
        if (raced) return raced;
        const rules = await this.requireRules(tx, game);
        const feeBps = await this.currentFeeBps(tx, rules.feeBps);
        const secret = createSecretSeed();
        const nonce = createRoundNonce();
        const [round] = await tx
          .insert(gameRounds)
          .values({
            game,
            publicCode: `${prefix}${randomBytes(4).toString('hex').toUpperCase()}`,
            status: 'open',
            rulesVersionId: rules.id,
            rulesVersion: rules.version,
            feeBpsSnapshot: feeBps,
            commitHash: commitHash(secret, nonce, rules.version),
            roundNonce: nonce,
            secretSeed: secret,
            crashElapsedMs: extra?.crashElapsedMs ?? null,
            winningSector: extra?.winningSector ?? null,
            jackpotInNanotons: extra?.jackpotInNanotons ?? 0n,
          })
          .returning();
        const escrow = await this.ledger.ensureRoundEscrow(tx, round.id);
        const [updated] = await tx
          .update(gameRounds)
          .set({ escrowAccountId: escrow.id, updatedAt: new Date() })
          .where(eq(gameRounds.id, round.id))
          .returning();
        return updated;
      });
    } catch {
      const again = await this.findActiveRound(game);
      if (again) return again;
      throw new ApiException(500, 'INTERNAL_ERROR', 'Не удалось открыть раунд.');
    }
  }

  async reserveStake(
    tx: DbTransaction,
    input: {
      userId: string;
      roundId: string;
      amount: bigint;
      game: GameKind;
      title: string;
      businessRef: string;
    },
  ) {
    await this.ledger.ensureUserWallet(tx, input.userId);
    const wallet = await this.ledger.lockWallet(tx, input.userId);
    if (wallet.availableNanotons < input.amount) {
      throw new ApiException(422, 'INSUFFICIENT_FUNDS', 'Недостаточно TON.', {
        available_nanotons: wallet.availableNanotons.toString(),
      });
    }
    const posting = await this.ledger.post(tx, {
      businessRef: input.businessRef,
      entryType: `${input.game}_reserve`,
      metadata: { round_id: input.roundId, user_id: input.userId },
      lines: [
        { accountId: wallet.availableAccountId, debit: input.amount, credit: 0n },
        { accountId: wallet.lockedAccountId, debit: 0n, credit: input.amount },
      ],
    });
    if (posting.replayed) return wallet;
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
    return wallet;
  }

  async escrowReservedStakes(tx: DbTransaction, round: RoundRow, game: GameKind) {
    const escrow = round.escrowAccountId
      ? { id: round.escrowAccountId }
      : await this.ledger.ensureRoundEscrow(tx, round.id);
    const stakes = await tx.select().from(gameStakes).where(eq(gameStakes.roundId, round.id));
    for (const stake of stakes) {
      if (stake.status !== 'reserved') continue;
      const wallet = await this.ledger.lockWallet(tx, stake.userId);
      const posting = await this.ledger.post(tx, {
        businessRef: `ton:${game}:escrow:${round.id}:${stake.userId}`,
        entryType: `${game}_escrow`,
        metadata: { round_id: round.id, user_id: stake.userId },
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
    return escrow;
  }

  async refundStake(
    tx: DbTransaction,
    round: RoundRow,
    stake: typeof gameStakes.$inferSelect,
    game: GameKind,
    title: string,
    reason: string,
  ) {
    if (stake.status !== 'reserved' && stake.status !== 'escrowed') return;
    const wallet = await this.ledger.lockWallet(tx, stake.userId);
    const fromAccountId =
      stake.status === 'escrowed'
        ? (round.escrowAccountId ?? (await this.ledger.ensureRoundEscrow(tx, round.id)).id)
        : wallet.lockedAccountId;
    const posting = await this.ledger.post(tx, {
      businessRef: `ton:${game}:refund:${round.id}:${stake.userId}`,
      entryType: `${game}_refund`,
      metadata: { round_id: round.id, reason },
      lines: [
        { accountId: fromAccountId, debit: stake.amountNanotons, credit: 0n },
        { accountId: wallet.availableAccountId, debit: 0n, credit: stake.amountNanotons },
      ],
    });
    if (posting.replayed) return;
    const lockedDelta = stake.status === 'reserved' ? -stake.amountNanotons : 0n;
    await this.ledger.applyWalletDelta(tx, stake.userId, stake.amountNanotons, lockedDelta);
    await tx
      .update(gameStakes)
      .set({ status: 'refunded', updatedAt: new Date() })
      .where(eq(gameStakes.id, stake.id));
    await tx.insert(walletOperations).values({
      userId: stake.userId,
      kind: 'game_refund',
      title,
      deltaAvailableNanotons: stake.amountNanotons,
      deltaLockedNanotons: lockedDelta,
      status: 'success',
      reference: `round:${round.id}`,
    });
  }

  async lockJackpot(tx: DbTransaction) {
    const escrow = await this.ledger.ensureJackpotEscrow(tx);
    await tx
      .insert(jackpotAccounts)
      .values({ game: 'ball', escrowAccountId: escrow.id, balanceNanotons: 0n })
      .onConflictDoNothing({ target: jackpotAccounts.game });
    const [row] = await tx
      .select()
      .from(jackpotAccounts)
      .where(eq(jackpotAccounts.game, 'ball'))
      .for('update')
      .limit(1);
    if (!row) throw new ApiException(500, 'INTERNAL_ERROR', 'Jackpot.escrow не настроен.');
    return { row, escrow };
  }

  async moveJackpotIntoRound(tx: DbTransaction, round: RoundRow, jackpotIn: bigint) {
    if (jackpotIn <= 0n) return;
    const { row, escrow } = await this.lockJackpot(tx);
    if (row.balanceNanotons < jackpotIn) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Баланс Jackpot.escrow меньше снимка раунда.');
    }
    const roundEscrow = round.escrowAccountId
      ? { id: round.escrowAccountId }
      : await this.ledger.ensureRoundEscrow(tx, round.id);
    const posting = await this.ledger.post(tx, {
      businessRef: `ton:ball:jackpot-in:${round.id}`,
      entryType: 'ball_jackpot_in',
      metadata: { round_id: round.id, jackpot_in: jackpotIn.toString() },
      lines: [
        { accountId: escrow.id, debit: jackpotIn, credit: 0n },
        { accountId: roundEscrow.id, debit: 0n, credit: jackpotIn },
      ],
    });
    if (posting.replayed) return;
    await tx
      .update(jackpotAccounts)
      .set({
        balanceNanotons: row.balanceNanotons - jackpotIn,
        updatedAt: new Date(),
      })
      .where(eq(jackpotAccounts.game, 'ball'));
  }

  async setJackpotBalance(tx: DbTransaction, next: bigint) {
    await this.lockJackpot(tx);
    await tx
      .update(jackpotAccounts)
      .set({ balanceNanotons: next, updatedAt: new Date() })
      .where(eq(jackpotAccounts.game, 'ball'));
  }

  async feeAccount(tx: DbTransaction) {
    return this.ledger.getSystemAccount(tx, TON_PLATFORM_FEE_CODE);
  }
}
