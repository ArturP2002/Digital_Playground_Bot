import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { ApiException } from '../common/api';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { ledgerAccounts, ledgerEntries, ledgerTransactions, spkWallets } from '../db/schema';
import type { DbTransaction } from '../db/tx';
import { SPK_LIABILITY_ACCOUNT_CODE, userSpkAccountCode, type SpkOperationType } from './spk.constants';

export const SPK_BALANCE_MAX = 2_147_483_647;

const RESERVED_METADATA_KEYS = new Set([
  'user_id',
  'amount',
  'balance_after',
  'reference_type',
  'reference_id',
  'reason',
  'status',
  'idempotency_key',
]);

export interface SpkLedgerMetadata {
  user_id: string;
  amount: number;
  balance_after: number;
  reference_type: string;
  reference_id: string | null;
  reason: string | null;
  status: 'posted';
  idempotency_key?: string;
  [key: string]: unknown;
}

export interface SpkPostingInput {
  userId: string;
  amount: number;
  entryType: SpkOperationType;
  businessRef: string;
  referenceType: string;
  referenceId?: string | null;
  reason?: string | null;
  idempotencyKey?: string;
  extra?: Record<string, unknown>;
}

export interface SpkPostingResult {
  transactionId: string;
  balanceAfter: number;
  replayed: boolean;
}

@Injectable()
export class SpkLedgerService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async credit(tx: DbTransaction, input: SpkPostingInput): Promise<SpkPostingResult> {
    return this.post(tx, input, 'credit');
  }

  async debit(tx: DbTransaction, input: SpkPostingInput): Promise<SpkPostingResult> {
    return this.post(tx, input, 'debit');
  }

  async lockWallet(tx: DbTransaction, userId: string) {
    await this.ensureWallet(tx, userId);
    const [wallet] = await tx
      .select()
      .from(spkWallets)
      .where(eq(spkWallets.userId, userId))
      .for('update')
      .limit(1);
    if (!wallet) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Кошелёк SPARK пользователя не найден.');
    }
    return wallet;
  }

  private async post(
    tx: DbTransaction,
    input: SpkPostingInput,
    direction: 'credit' | 'debit',
  ): Promise<SpkPostingResult> {
    if (!Number.isInteger(input.amount) || input.amount <= 0) {
      throw new ApiException(400, 'HTTP_ERROR', 'Сумма SPARK должна быть целым положительным числом.');
    }
    if (input.amount > SPK_BALANCE_MAX) {
      throw new ApiException(422, 'SPK_BALANCE_LIMIT', 'Сумма SPARK превышает допустимый лимит.');
    }

    const existing = await this.findByBusinessRef(tx, input.businessRef);
    if (existing) {
      return this.replayExisting(existing, input, direction);
    }

    const wallet = await this.lockWallet(tx, input.userId);
    const replay = await this.findByBusinessRef(tx, input.businessRef);
    if (replay) {
      return this.replayExisting(replay, input, direction);
    }

    const nextBalance = direction === 'credit' ? wallet.balance + input.amount : wallet.balance - input.amount;
    if (nextBalance < 0) {
      throw new ApiException(422, 'INSUFFICIENT_SPK', 'Недостаточно SPARK.', {
        balance: wallet.balance,
        required: input.amount,
      });
    }
    if (nextBalance > SPK_BALANCE_MAX) {
      throw new ApiException(422, 'SPK_BALANCE_LIMIT', 'Баланс SPARK превышает допустимый лимит.', {
        balance: wallet.balance,
        attempted: nextBalance,
      });
    }

    const userAccount = await this.getAccountByCode(tx, userSpkAccountCode(input.userId));
    const liabilityAccount = await this.getAccountByCode(tx, SPK_LIABILITY_ACCOUNT_CODE);
    if (!userAccount || !liabilityAccount) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Счета журнала SPARK не настроены.');
    }

    const signedAmount = direction === 'credit' ? input.amount : -input.amount;
    const extra = Object.fromEntries(
      Object.entries(input.extra ?? {}).filter(([key]) => !RESERVED_METADATA_KEYS.has(key)),
    );
    const metadata: SpkLedgerMetadata = {
      ...extra,
      user_id: input.userId,
      amount: signedAmount,
      balance_after: nextBalance,
      reference_type: input.referenceType,
      reference_id: input.referenceId ?? null,
      reason: input.reason ?? null,
      status: 'posted',
      ...(input.idempotencyKey ? { idempotency_key: input.idempotencyKey } : {}),
    };

    const [transaction] = await tx
      .insert(ledgerTransactions)
      .values({
        businessRef: input.businessRef,
        currency: 'SPK',
        entryType: input.entryType,
        metadata,
      })
      .returning();

    const userSide =
      direction === 'credit'
        ? { accountId: userAccount.id, debit: 0, credit: input.amount }
        : { accountId: userAccount.id, debit: input.amount, credit: 0 };
    const liabilitySide =
      direction === 'credit'
        ? { accountId: liabilityAccount.id, debit: input.amount, credit: 0 }
        : { accountId: liabilityAccount.id, debit: 0, credit: input.amount };

    await tx.insert(ledgerEntries).values([
      { transactionId: transaction.id, ...userSide },
      { transactionId: transaction.id, ...liabilitySide },
    ]);

    const [updated] = await tx
      .update(spkWallets)
      .set({
        balance: nextBalance,
        version: wallet.version + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(spkWallets.userId, input.userId), eq(spkWallets.version, wallet.version)))
      .returning();

    if (!updated) {
      throw new ApiException(409, 'DUPLICATE_REQUEST', 'Конфликт версии кошелька SPARK. Повторите запрос.');
    }

    return {
      transactionId: transaction.id,
      balanceAfter: nextBalance,
      replayed: false,
    };
  }

  private async replayExisting(
    existing: typeof ledgerTransactions.$inferSelect,
    input: SpkPostingInput,
    direction: 'credit' | 'debit',
  ): Promise<SpkPostingResult> {
    const signedAmount = direction === 'credit' ? input.amount : -input.amount;
    const meta = existing.metadata ?? {};
    if (
      existing.entryType !== input.entryType ||
      meta.user_id !== input.userId ||
      meta.amount !== signedAmount
    ) {
      throw new ApiException(409, 'DUPLICATE_REQUEST', 'Повтор операции журнала не совпадает с исходной.');
    }
    return {
      transactionId: existing.id,
      balanceAfter: Number(meta.balance_after ?? 0),
      replayed: true,
    };
  }

  private async findByBusinessRef(tx: DbTransaction, businessRef: string) {
    const [row] = await tx
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.businessRef, businessRef))
      .limit(1);
    return row ?? null;
  }

  private async getAccountByCode(tx: DbTransaction, code: string) {
    const [row] = await tx.select().from(ledgerAccounts).where(eq(ledgerAccounts.code, code)).limit(1);
    return row ?? null;
  }

  private async ensureWallet(tx: DbTransaction, userId: string) {
    const accountCode = userSpkAccountCode(userId);
    await tx
      .insert(ledgerAccounts)
      .values({
        code: accountCode,
        kind: 'user',
        currency: 'SPK',
        ownerUserId: userId,
      })
      .onConflictDoNothing({ target: ledgerAccounts.code });

    const account = await this.getAccountByCode(tx, accountCode);
    if (!account) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Не удалось создать счёт пользователя SPARK.');
    }

    await tx
      .insert(spkWallets)
      .values({
        userId,
        accountId: account.id,
        balance: 0,
      })
      .onConflictDoNothing({ target: spkWallets.userId });
  }
}
