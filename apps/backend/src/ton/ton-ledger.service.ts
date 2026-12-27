import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import {
  tonLedgerAccounts,
  tonLedgerEntries,
  tonLedgerTransactions,
  walletAccounts,
} from '../db/schema';
import type { DbTransaction } from '../db/tx';
import {
  TON_NETWORK_FEES_CODE,
  TON_PENDING_EXTERNAL_CODE,
  TON_BALL_JACKPOT_CODE,
  TON_PLATFORM_FEE_CODE,
  TON_MARKETPLACE_ESCROW_CODE,
  TON_PLATFORM_TREASURY_CODE,
  roundEscrowCode,
  userTonAvailableCode,
  userTonLockedCode,
} from './ton.constants';

export interface TonLedgerLine {
  accountId: string;
  debit: bigint;
  credit: bigint;
}

export interface TonPostingInput {
  businessRef: string;
  entryType: string;
  lines: TonLedgerLine[];
  metadata?: Record<string, unknown>;
}

export interface TonPostingResult {
  transactionId: string;
  replayed: boolean;
}

@Injectable()
export class TonLedgerService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async ensureSystemAccounts(tx: DbTransaction | Database = this.db) {
    const rows = [
      { code: TON_PENDING_EXTERNAL_CODE, kind: 'pending_external' as const },
      { code: TON_PLATFORM_TREASURY_CODE, kind: 'platform_treasury' as const },
      { code: TON_NETWORK_FEES_CODE, kind: 'network_fees' as const },
      { code: TON_PLATFORM_FEE_CODE, kind: 'platform_fee' as const },
      { code: TON_BALL_JACKPOT_CODE, kind: 'jackpot_escrow' as const },
      { code: TON_MARKETPLACE_ESCROW_CODE, kind: 'marketplace_escrow' as const },
    ];
    for (const row of rows) {
      await tx
        .insert(tonLedgerAccounts)
        .values({ code: row.code, kind: row.kind, ownerUserId: null })
        .onConflictDoNothing({ target: tonLedgerAccounts.code });
    }
  }

  async ensureUserWallet(tx: DbTransaction, userId: string) {
    await this.ensureSystemAccounts(tx);
    const availableCode = userTonAvailableCode(userId);
    const lockedCode = userTonLockedCode(userId);

    await tx
      .insert(tonLedgerAccounts)
      .values({
        code: availableCode,
        kind: 'user_available',
        ownerUserId: userId,
      })
      .onConflictDoNothing({ target: tonLedgerAccounts.code });
    await tx
      .insert(tonLedgerAccounts)
      .values({
        code: lockedCode,
        kind: 'user_locked',
        ownerUserId: userId,
      })
      .onConflictDoNothing({ target: tonLedgerAccounts.code });

    const available = await this.getAccountByCode(tx, availableCode);
    const locked = await this.getAccountByCode(tx, lockedCode);
    if (!available || !locked) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Не удалось создать счета TON пользователя.');
    }

    await tx
      .insert(walletAccounts)
      .values({
        userId,
        availableAccountId: available.id,
        lockedAccountId: locked.id,
        availableNanotons: 0n,
        lockedNanotons: 0n,
      })
      .onConflictDoNothing({ target: walletAccounts.userId });

    return this.getWallet(tx, userId);
  }

  async getWallet(executor: DbTransaction | Database, userId: string) {
    const [wallet] = await executor
      .select()
      .from(walletAccounts)
      .where(eq(walletAccounts.userId, userId))
      .limit(1);
    if (!wallet) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Кошелёк TON пользователя не найден.');
    }
    return wallet;
  }

  async lockWallet(tx: DbTransaction, userId: string) {
    const [wallet] = await tx
      .select()
      .from(walletAccounts)
      .where(eq(walletAccounts.userId, userId))
      .for('update')
      .limit(1);
    if (!wallet) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Кошелёк TON пользователя не найден.');
    }
    return wallet;
  }

  async post(tx: DbTransaction, input: TonPostingInput): Promise<TonPostingResult> {
    const existing = await this.findByBusinessRef(tx, input.businessRef);
    if (existing) {
      return { transactionId: existing.id, replayed: true };
    }

    this.assertLines(input.lines);

    const [transaction] = await tx
      .insert(tonLedgerTransactions)
      .values({
        businessRef: input.businessRef,
        entryType: input.entryType,
        metadata: input.metadata ?? {},
      })
      .returning();

    await tx.insert(tonLedgerEntries).values(
      input.lines.map((line) => ({
        transactionId: transaction.id,
        accountId: line.accountId,
        debit: line.debit,
        credit: line.credit,
      })),
    );

    await this.assertBalanced(tx, transaction.id);
    return { transactionId: transaction.id, replayed: false };
  }

  async applyWalletDelta(
    tx: DbTransaction,
    userId: string,
    availableDelta: bigint,
    lockedDelta: bigint,
  ) {
    const wallet = await this.lockWallet(tx, userId);
    const nextAvailable = wallet.availableNanotons + availableDelta;
    const nextLocked = wallet.lockedNanotons + lockedDelta;
    if (nextAvailable < 0n) {
      throw new ApiException(422, 'INSUFFICIENT_FUNDS', 'Недостаточно TON.', {
        available_nanotons: wallet.availableNanotons.toString(),
      });
    }
    if (nextLocked < 0n) {
      throw new ApiException(409, 'INVALID_STATE', 'Некорректный резерв TON.');
    }

    const [updated] = await tx
      .update(walletAccounts)
      .set({
        availableNanotons: nextAvailable,
        lockedNanotons: nextLocked,
        version: wallet.version + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(walletAccounts.userId, userId), eq(walletAccounts.version, wallet.version)))
      .returning();

    if (!updated) {
      throw new ApiException(409, 'DUPLICATE_REQUEST', 'Конфликт версии кошелька TON. Повторите запрос.');
    }
    return updated;
  }

  async ensureJackpotEscrow(tx: DbTransaction) {
    await this.ensureSystemAccounts(tx);
    const account = await this.getAccountByCode(tx, TON_BALL_JACKPOT_CODE);
    if (!account) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Не удалось создать счёт Jackpot.escrow.');
    }
    return account;
  }

  async ensureRoundEscrow(tx: DbTransaction, roundId: string) {
    await this.ensureSystemAccounts(tx);
    const code = roundEscrowCode(roundId);
    await tx
      .insert(tonLedgerAccounts)
      .values({ code, kind: 'round_escrow', ownerUserId: null })
      .onConflictDoNothing({ target: tonLedgerAccounts.code });
    const account = await this.getAccountByCode(tx, code);
    if (!account) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Не удалось создать эскроу раунда.');
    }
    return account;
  }

  async getSystemAccount(tx: DbTransaction, code: string) {
    const account = await this.getAccountByCode(tx, code);
    if (!account) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Системный счёт TON не настроен.');
    }
    return account;
  }

  async assertBalanced(tx: DbTransaction | Database, transactionId: string) {
    const [row] = await tx
      .select({
        debit: sql<string>`coalesce(sum(${tonLedgerEntries.debit}), 0)`,
        credit: sql<string>`coalesce(sum(${tonLedgerEntries.credit}), 0)`,
      })
      .from(tonLedgerEntries)
      .where(eq(tonLedgerEntries.transactionId, transactionId));
    if (!row || BigInt(row.debit) !== BigInt(row.credit)) {
      throw new Error(`TON ledger transaction ${transactionId} is not balanced`);
    }
  }

  private assertLines(lines: TonLedgerLine[]) {
    if (lines.length < 2) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Проводка TON должна содержать минимум две стороны.');
    }
    let debit = 0n;
    let credit = 0n;
    for (const line of lines) {
      if (line.debit < 0n || line.credit < 0n) {
        throw new ApiException(500, 'INTERNAL_ERROR', 'Суммы проводки TON не могут быть отрицательными.');
      }
      if ((line.debit > 0n && line.credit > 0n) || (line.debit === 0n && line.credit === 0n)) {
        throw new ApiException(500, 'INTERNAL_ERROR', 'Строка проводки TON должна быть односторонней.');
      }
      debit += line.debit;
      credit += line.credit;
    }
    if (debit !== credit) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Проводка TON не сбалансирована.');
    }
  }

  private async findByBusinessRef(tx: DbTransaction, businessRef: string) {
    const [row] = await tx
      .select()
      .from(tonLedgerTransactions)
      .where(eq(tonLedgerTransactions.businessRef, businessRef))
      .limit(1);
    return row ?? null;
  }

  private async getAccountByCode(tx: DbTransaction, code: string) {
    const [row] = await tx.select().from(tonLedgerAccounts).where(eq(tonLedgerAccounts.code, code)).limit(1);
    return row ?? null;
  }
}
