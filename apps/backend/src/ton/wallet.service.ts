import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { decodeCursor, encodeCursor, parseLimit } from '../common/query';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import type { DbTransaction } from '../db/tx';
import {
  deposits,
  platformSettings,
  tonIncomingTransfers,
  users,
  walletAccounts,
  walletOperations,
  withdrawals,
} from '../db/schema';
import { SpkService } from '../spk/spk.service';
import { DEFAULT_MIN_WALLET_NANOTONS, nanotonsToString, parseNanotons, readSettingNanotons } from './nanotons';
import { addressesEqual, normalizeTonAddress, shortTonAddress } from './ton-address';
import type { IncomingTonTransfer, TonChainClient } from './ton-chain.client';
import { TonLedgerService } from './ton-ledger.service';
import {
  TON_CHAIN_CLIENT,
  TON_NETWORK_FEES_CODE,
  TON_PENDING_EXTERNAL_CODE,
  WALLET_DEPOSIT_TTL_KEY,
  WALLET_MIN_DEPOSIT_KEY,
  WALLET_MIN_WITHDRAW_KEY,
  WALLET_WITHDRAW_FEE_KEY,
} from './ton.constants';
import { NotificationsService } from '../notifications/notifications.service';
import { formatTonFromNanotons } from '../notifications/notifications.constants';

@Injectable()
export class WalletService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(TonLedgerService) private readonly ledger: TonLedgerService,
    @Inject(SpkService) private readonly spk: SpkService,
    @Inject(TON_CHAIN_CLIENT) private readonly chain: TonChainClient,
    @Optional() @Inject(NotificationsService) private readonly notifications?: NotificationsService,
  ) {}

  async getBalances(userId: string) {
    await this.ensureWallet(userId);
    const wallet = await this.ledger.getWallet(this.db, userId);
    const spk = await this.spk.getWallet(userId);
    const mins = await this.readLimits();
    return {
      ton: {
        currency: 'TON' as const,
        available_nanotons: nanotonsToString(wallet.availableNanotons),
        locked_nanotons: nanotonsToString(wallet.lockedNanotons),
        total_nanotons: nanotonsToString(wallet.availableNanotons + wallet.lockedNanotons),
      },
      spk: {
        currency: 'SPK' as const,
        balance: spk.balance,
      },
      ton_connect: wallet.tonAddress
        ? { address: wallet.tonAddress, short_address: shortTonAddress(wallet.tonAddress) }
        : null,
      deposit: {
        address: this.chain.getDepositAddress(),
        min_nanotons: nanotonsToString(mins.minDeposit),
        network: (process.env.TON_NETWORK || 'testnet').toLowerCase(),
      },
      withdraw: {
        min_nanotons: nanotonsToString(mins.minWithdraw),
        network_fee_nanotons: nanotonsToString(mins.withdrawFee),
      },
    };
  }

  async linkTonConnect(userId: string, addressRaw: string) {
    const address = normalizeTonAddress(addressRaw);
    await this.ensureWallet(userId);
    await this.db
      .update(walletAccounts)
      .set({ tonAddress: address, updatedAt: new Date() })
      .where(eq(walletAccounts.userId, userId));
    return { address, short_address: shortTonAddress(address) };
  }

  async unlinkTonConnect(userId: string) {
    await this.ensureWallet(userId);
    await this.db
      .update(walletAccounts)
      .set({ tonAddress: null, updatedAt: new Date() })
      .where(eq(walletAccounts.userId, userId));
    return { address: null };
  }

  async createDeposit(userId: string, amountRaw: string, fromAddress?: string) {
    await this.assertUserActive(userId);
    const depositAddress = this.chain.getDepositAddress();
    if (!depositAddress) {
      throw new ApiException(503, 'HTTP_ERROR', 'Адрес пополнения TON ещё не настроен.');
    }
    const amount = parseNanotons(amountRaw);
    const limits = await this.readLimits();
    if (amount < limits.minDeposit) {
      throw new ApiException(422, 'HTTP_ERROR', 'Минимальная сумма пополнения — 1 TON.', {
        min_nanotons: nanotonsToString(limits.minDeposit),
      });
    }

    const from = fromAddress ? normalizeTonAddress(fromAddress) : null;
    const memo = this.nextMemo();
    const expiresAt = new Date(Date.now() + limits.depositTtlSec * 1000);

    const created = await this.db.transaction(async (tx) => {
      const wallet = await this.ledger.ensureUserWallet(tx, userId);
      if (from && wallet.tonAddress !== from) {
        await tx
          .update(walletAccounts)
          .set({ tonAddress: from, updatedAt: new Date() })
          .where(eq(walletAccounts.userId, userId));
      }

      const [deposit] = await tx
        .insert(deposits)
        .values({
          userId,
          amountNanotons: amount,
          memo,
          fromAddress: from ?? wallet.tonAddress,
          depositAddress,
          status: 'pending',
          expiresAt,
        })
        .returning();

      await tx.insert(walletOperations).values({
        userId,
        kind: 'deposit',
        title: 'Пополнение',
        deltaAvailableNanotons: amount,
        deltaLockedNanotons: 0n,
        status: 'pending',
        reference: memo,
        depositId: deposit.id,
      });

      return deposit;
    });

    return this.serializeDeposit(created);
  }

  async getDeposit(userId: string, depositId: string) {
    const [row] = await this.db
      .select()
      .from(deposits)
      .where(and(eq(deposits.id, depositId), eq(deposits.userId, userId)))
      .limit(1);
    if (!row) {
      throw new ApiException(404, 'HTTP_ERROR', 'Заявка на пополнение не найдена.');
    }
    return this.serializeDeposit(row);
  }

  async createWithdrawal(userId: string, amountRaw: string, destinationRaw: string) {
    await this.assertUserActive(userId);
    const amount = parseNanotons(amountRaw);
    const destination = normalizeTonAddress(destinationRaw);
    const limits = await this.readLimits();
    if (amount < limits.minWithdraw) {
      throw new ApiException(422, 'HTTP_ERROR', 'Минимальная сумма вывода — 1 TON.', {
        min_nanotons: nanotonsToString(limits.minWithdraw),
      });
    }
    if (amount <= limits.withdrawFee) {
      throw new ApiException(422, 'HTTP_ERROR', 'Сумма вывода должна быть больше сетевой комиссии.', {
        network_fee_nanotons: nanotonsToString(limits.withdrawFee),
      });
    }
    const depositAddress = this.chain.getDepositAddress();
    if (depositAddress && destination === normalizeTonAddress(depositAddress)) {
      throw new ApiException(422, 'HTTP_ERROR', 'Нельзя вывести средства на адрес пополнения платформы.');
    }

    const created = await this.db.transaction(async (tx) => {
      await this.ledger.ensureUserWallet(tx, userId);
      const wallet = await this.ledger.lockWallet(tx, userId);
      if (wallet.availableNanotons < amount) {
        throw new ApiException(422, 'INSUFFICIENT_FUNDS', 'Недостаточно TON.', {
          available_nanotons: nanotonsToString(wallet.availableNanotons),
          required_nanotons: nanotonsToString(amount),
        });
      }

      const [withdrawal] = await tx
        .insert(withdrawals)
        .values({
          userId,
          amountNanotons: amount,
          networkFeeNanotons: limits.withdrawFee,
          destinationAddress: destination,
          status: 'reserved',
        })
        .returning();

      const posting = await this.ledger.post(tx, {
        businessRef: `ton:withdraw:reserve:${withdrawal.id}`,
        entryType: 'withdraw_reserve',
        metadata: {
          user_id: userId,
          withdrawal_id: withdrawal.id,
          amount_nanotons: nanotonsToString(amount),
        },
        lines: [
          { accountId: wallet.availableAccountId, debit: amount, credit: 0n },
          { accountId: wallet.lockedAccountId, debit: 0n, credit: amount },
        ],
      });

      await this.ledger.applyWalletDelta(tx, userId, -amount, amount);

      await tx
        .update(withdrawals)
        .set({ reserveLedgerTransactionId: posting.transactionId, updatedAt: new Date() })
        .where(eq(withdrawals.id, withdrawal.id));

      await tx.insert(walletOperations).values({
        userId,
        kind: 'withdrawal',
        title: 'Вывод',
        deltaAvailableNanotons: -amount,
        deltaLockedNanotons: amount,
        status: 'pending',
        reference: `wd_${withdrawal.id}`,
        destinationAddress: destination,
        withdrawalId: withdrawal.id,
      });

      return { ...withdrawal, reserveLedgerTransactionId: posting.transactionId };
    });

    return this.serializeWithdrawal(created);
  }

  async getWithdrawal(userId: string, withdrawalId: string) {
    const [row] = await this.db
      .select()
      .from(withdrawals)
      .where(and(eq(withdrawals.id, withdrawalId), eq(withdrawals.userId, userId)))
      .limit(1);
    if (!row) {
      throw new ApiException(404, 'HTTP_ERROR', 'Заявка на вывод не найдена.');
    }
    return this.serializeWithdrawal(row);
  }

  async listOperations(
    userId: string,
    query: { cursor?: unknown; limit?: unknown; kind?: unknown },
  ) {
    await this.ensureWallet(userId);
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [eq(walletOperations.userId, userId)];
    if (query.kind === 'deposit' || query.kind === 'withdrawal') {
      conditions.push(eq(walletOperations.kind, query.kind));
    } else if (query.kind != null && query.kind !== '' && query.kind !== 'all') {
      throw new ApiException(400, 'HTTP_ERROR', 'Некорректный фильтр типа операции.');
    }
    if (cursor) {
      conditions.push(
        sql`(${walletOperations.createdAt}, ${walletOperations.id}) < (
          select created_at, id from wallet_operations
          where id = ${cursor} and user_id = ${userId}
        )`,
      );
    }

    const rows = await this.db
      .select()
      .from(walletOperations)
      .where(and(...conditions))
      .orderBy(desc(walletOperations.createdAt), desc(walletOperations.id))
      .limit(limit + 1);

    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => this.serializeOperation(row)),
      next_cursor: rows.length > limit && last ? encodeCursor(last.id) : null,
      limit,
    };
  }

  async creditConfirmedDeposit(transfer: IncomingTonTransfer): Promise<boolean> {
    if (transfer.amountNanotons <= 0n) return false;

    return this.db.transaction(async (tx) => {
      const existing = await this.lockIncoming(tx, transfer);
      if (
        existing.status === 'credited' ||
        existing.status === 'credited_manual' ||
        existing.status === 'marked_refund' ||
        existing.status === 'unmatched' ||
        existing.status === 'requires_review'
      ) {
        return false;
      }

      const depositAddress = this.chain.getDepositAddress() ?? transfer.toAddress;
      const memo = transfer.comment?.trim() || null;

      if (transfer.bounced) {
        await this.markIncoming(tx, existing.id, {
          status: 'unmatched',
          reason: 'bounced',
        });
        return false;
      }
      if (!memo) {
        await this.markIncoming(tx, existing.id, { status: 'unmatched', reason: 'missing_memo' });
        return false;
      }

      const [deposit] = await tx.select().from(deposits).where(eq(deposits.memo, memo)).for('update').limit(1);
      if (!deposit) {
        await this.markIncoming(tx, existing.id, { status: 'unmatched', reason: 'unknown_memo' });
        return false;
      }
      if (!addressesEqual(transfer.toAddress, deposit.depositAddress) || !addressesEqual(transfer.toAddress, depositAddress)) {
        await this.markIncoming(tx, existing.id, {
          status: 'unmatched',
          reason: 'address_mismatch',
          matchedDepositId: deposit.id,
          matchedUserId: deposit.userId,
        });
        return false;
      }
      if (deposit.status === 'confirmed') {
        if (deposit.txHash === transfer.txHash) {
          await this.markIncoming(tx, existing.id, {
            status: 'credited',
            reason: null,
            matchedDepositId: deposit.id,
            matchedUserId: deposit.userId,
            creditedUserId: deposit.userId,
            ledgerTransactionId: deposit.ledgerTransactionId,
          });
          return false;
        }
        await this.markIncoming(tx, existing.id, {
          status: 'unmatched',
          reason: 'duplicate_memo',
          matchedDepositId: deposit.id,
          matchedUserId: deposit.userId,
        });
        return false;
      }

      const creditible = deposit.status === 'pending' || deposit.status === 'expired';
      if (!creditible) {
        await tx
          .update(deposits)
          .set({
            status: 'requires_review',
            txHash: deposit.txHash ?? transfer.txHash,
            fromAddress: transfer.fromAddress,
            updatedAt: new Date(),
          })
          .where(eq(deposits.id, deposit.id));
        await this.markIncoming(tx, existing.id, {
          status: 'requires_review',
          reason: 'deposit_not_creditible',
          matchedDepositId: deposit.id,
          matchedUserId: deposit.userId,
        });
        return false;
      }

      if (deposit.txHash && deposit.txHash !== transfer.txHash) {
        await this.markIncoming(tx, existing.id, {
          status: 'unmatched',
          reason: 'duplicate_memo',
          matchedDepositId: deposit.id,
          matchedUserId: deposit.userId,
        });
        return false;
      }

      const [dup] = await tx.select({ id: deposits.id }).from(deposits).where(eq(deposits.txHash, transfer.txHash)).limit(1);
      if (dup && dup.id !== deposit.id) {
        await this.markIncoming(tx, existing.id, {
          status: 'unmatched',
          reason: 'tx_hash_conflict',
          matchedDepositId: deposit.id,
          matchedUserId: deposit.userId,
        });
        return false;
      }

      if (transfer.amountNanotons !== deposit.amountNanotons) {
        await tx
          .update(deposits)
          .set({
            status: 'requires_review',
            txHash: transfer.txHash,
            fromAddress: transfer.fromAddress,
            updatedAt: new Date(),
          })
          .where(eq(deposits.id, deposit.id));
        await this.markIncoming(tx, existing.id, {
          status: 'requires_review',
          reason: 'amount_mismatch',
          matchedDepositId: deposit.id,
          matchedUserId: deposit.userId,
        });
        return false;
      }

      const limits = await this.readLimits();
      if (transfer.amountNanotons < limits.minDeposit) {
        await tx
          .update(deposits)
          .set({
            status: 'requires_review',
            txHash: transfer.txHash,
            fromAddress: transfer.fromAddress,
            updatedAt: new Date(),
          })
          .where(eq(deposits.id, deposit.id));
        await this.markIncoming(tx, existing.id, {
          status: 'requires_review',
          reason: 'below_min',
          matchedDepositId: deposit.id,
          matchedUserId: deposit.userId,
        });
        return false;
      }

      const posting = await this.creditUserFromIncoming(tx, {
        userId: deposit.userId,
        amount: transfer.amountNanotons,
        businessRef: `ton:deposit:${transfer.txHash}`,
        entryType: 'deposit_credit',
        metadata: {
          user_id: deposit.userId,
          deposit_id: deposit.id,
          memo,
          amount_nanotons: nanotonsToString(transfer.amountNanotons),
          tx_hash: transfer.txHash,
        },
        alreadyCredited: Boolean(deposit.ledgerTransactionId),
      });

      await tx
        .update(deposits)
        .set({
          status: 'confirmed',
          creditedNanotons: transfer.amountNanotons,
          txHash: transfer.txHash,
          fromAddress: transfer.fromAddress,
          ledgerTransactionId: posting.transactionId,
          confirmedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(deposits.id, deposit.id));

      await tx
        .update(walletOperations)
        .set({
          status: 'success',
          deltaAvailableNanotons: transfer.amountNanotons,
          updatedAt: new Date(),
        })
        .where(eq(walletOperations.depositId, deposit.id));

      await this.markIncoming(tx, existing.id, {
        status: 'credited',
        reason: null,
        matchedDepositId: deposit.id,
        matchedUserId: deposit.userId,
        creditedUserId: deposit.userId,
        ledgerTransactionId: posting.transactionId,
      });

      const creditedLabel = formatTonFromNanotons(transfer.amountNanotons);
      await this.notifications?.enqueue(tx, {
        userId: deposit.userId,
        kind: 'wallet',
        title: 'Пополнение TON зачислено',
        preview: `${creditedLabel} доступны на балансе`,
        body: `Индексатор подтвердил депозит. На доступный баланс зачислено ${creditedLabel}. Callback клиента не используется.`,
        businessRef: `notify:deposit:${deposit.id}`,
        deepLink: { type: 'wallet' },
        metaLabel: creditedLabel,
      });

      return true;
    });
  }

  async listUnmatchedIncoming(limit = 50) {
    const rows = await this.db
      .select()
      .from(tonIncomingTransfers)
      .where(sql`${tonIncomingTransfers.status} in ('unmatched', 'requires_review')`)
      .orderBy(desc(tonIncomingTransfers.createdAt))
      .limit(limit);
    return rows.map((row) => this.serializeIncoming(row));
  }

  async creditUnmatchedIncoming(input: {
    incomingId: string;
    userId: string;
    adminUserId: string;
    reason: string;
  }) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(tonIncomingTransfers)
        .where(eq(tonIncomingTransfers.id, input.incomingId))
        .for('update')
        .limit(1);
      if (!row) {
        throw new ApiException(404, 'HTTP_ERROR', 'Входящий перевод не найден.');
      }
      if (row.status === 'credited' || row.status === 'credited_manual') {
        return this.serializeIncoming(row);
      }
      if (row.status !== 'unmatched' && row.status !== 'requires_review') {
        throw new ApiException(409, 'INVALID_STATE', 'Этот перевод уже разобран.');
      }
      if (row.bounced) {
        throw new ApiException(409, 'INVALID_STATE', 'Bounced-перевод нельзя зачислять: средства не остались у платформы.');
      }
      const [user] = await tx.select().from(users).where(eq(users.id, input.userId)).limit(1);
      if (!user) {
        throw new ApiException(404, 'HTTP_ERROR', 'Пользователь для зачисления не найден.');
      }

      const posting = await this.creditUserFromIncoming(tx, {
        userId: input.userId,
        amount: row.amountNanotons,
        businessRef: `ton:deposit:manual:${row.txHash}`,
        entryType: 'deposit_credit_manual',
        metadata: {
          user_id: input.userId,
          incoming_id: row.id,
          tx_hash: row.txHash,
          reason: input.reason,
          amount_nanotons: nanotonsToString(row.amountNanotons),
        },
        alreadyCredited: false,
      });

      let closedMatchedDeposit = false;
      if (row.matchedDepositId) {
        const [deposit] = await tx
          .select()
          .from(deposits)
          .where(eq(deposits.id, row.matchedDepositId))
          .for('update')
          .limit(1);
        if (
          deposit &&
          deposit.status !== 'confirmed' &&
          !deposit.ledgerTransactionId &&
          (!deposit.txHash || deposit.txHash === row.txHash)
        ) {
          await tx
            .update(deposits)
            .set({
              status: 'confirmed',
              creditedNanotons: row.amountNanotons,
              txHash: row.txHash,
              fromAddress: row.fromAddress,
              ledgerTransactionId: posting.transactionId,
              confirmedAt: new Date(),
              updatedAt: new Date(),
            })
            .where(eq(deposits.id, deposit.id));
          await tx
            .update(walletOperations)
            .set({
              status: 'success',
              deltaAvailableNanotons: row.amountNanotons,
              updatedAt: new Date(),
            })
            .where(eq(walletOperations.depositId, deposit.id));
          closedMatchedDeposit = true;
        }
      }

      if (!closedMatchedDeposit) {
        await tx.insert(walletOperations).values({
          userId: input.userId,
          kind: 'deposit',
          title: 'Ручное зачисление TON',
          deltaAvailableNanotons: row.amountNanotons,
          deltaLockedNanotons: 0n,
          status: 'success',
          reference: row.txHash,
        });
      }

      const [updated] = await tx
        .update(tonIncomingTransfers)
        .set({
          status: 'credited_manual',
          creditedUserId: input.userId,
          ledgerTransactionId: posting.transactionId,
          reviewNote: input.reason,
          reviewedByAdminId: input.adminUserId,
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(tonIncomingTransfers.id, row.id))
        .returning();

      const creditedLabel = formatTonFromNanotons(row.amountNanotons);
      await this.notifications?.enqueue(tx, {
        userId: input.userId,
        kind: 'wallet',
        title: 'Пополнение TON зачислено',
        preview: `${creditedLabel} доступны на балансе`,
        body: `Финансы вручную зачислили входящий перевод после проверки. На баланс поступило ${creditedLabel}.`,
        businessRef: `notify:deposit:manual:${row.id}`,
        deepLink: { type: 'wallet' },
        metaLabel: creditedLabel,
      });

      return this.serializeIncoming(updated);
    });
  }

  async markUnmatchedRefund(input: { incomingId: string; adminUserId: string; reason: string }) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(tonIncomingTransfers)
        .where(eq(tonIncomingTransfers.id, input.incomingId))
        .for('update')
        .limit(1);
      if (!row) {
        throw new ApiException(404, 'HTTP_ERROR', 'Входящий перевод не найден.');
      }
      if (row.status === 'marked_refund') {
        return this.serializeIncoming(row);
      }
      if (row.status !== 'unmatched' && row.status !== 'requires_review') {
        throw new ApiException(409, 'INVALID_STATE', 'Этот перевод уже разобран.');
      }
      const [updated] = await tx
        .update(tonIncomingTransfers)
        .set({
          status: 'marked_refund',
          reviewNote: input.reason,
          reviewedByAdminId: input.adminUserId,
          reviewedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(tonIncomingTransfers.id, row.id))
        .returning();
      return this.serializeIncoming(updated);
    });
  }

  async expirePendingDeposits() {
    const now = new Date();
    const pending = await this.db.select().from(deposits).where(eq(deposits.status, 'pending'));
    for (const row of pending) {
      if (row.expiresAt.getTime() > now.getTime()) continue;
      await this.db.transaction(async (tx) => {
        const [fresh] = await tx.select().from(deposits).where(eq(deposits.id, row.id)).for('update').limit(1);
        if (!fresh || fresh.status !== 'pending') return;
        await tx
          .update(deposits)
          .set({ status: 'expired', updatedAt: new Date() })
          .where(eq(deposits.id, fresh.id));
      });
    }
  }

  async claimWithdrawalForBroadcast(withdrawalId: string, queryId: string) {
    const [claimed] = await this.db
      .update(withdrawals)
      .set({ sendQueryId: queryId, updatedAt: new Date() })
      .where(
        and(
          eq(withdrawals.id, withdrawalId),
          eq(withdrawals.status, 'reserved'),
          isNull(withdrawals.sendQueryId),
        ),
      )
      .returning();
    return claimed ?? null;
  }

  async markWithdrawalNeedsReview(withdrawalId: string, reason: string) {
    await this.db
      .update(withdrawals)
      .set({ status: 'requires_review', lastError: reason, updatedAt: new Date() })
      .where(
        and(
          eq(withdrawals.id, withdrawalId),
          sql`${withdrawals.status} in ('submitted', 'requires_review')`,
        ),
      );
  }

  async markWithdrawalSubmitted(
    withdrawalId: string,
    input: { queryId: string; txHash: string | null; uncertain: boolean; error?: string | null },
  ) {
    await this.db
      .update(withdrawals)
      .set({
        status: input.uncertain ? 'requires_review' : 'submitted',
        sendQueryId: input.queryId,
        txHash: input.txHash,
        lastError: input.error ?? null,
        submittedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(withdrawals.id, withdrawalId), eq(withdrawals.status, 'reserved')));
  }

  async failWithdrawal(withdrawalId: string, reason: string) {
    await this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(withdrawals).where(eq(withdrawals.id, withdrawalId)).for('update').limit(1);
      if (!row) return;
      if (row.status === 'confirmed' || row.status === 'failed') return;
      if (row.status === 'submitted' || row.status === 'requires_review') {
        await tx
          .update(withdrawals)
          .set({ status: 'requires_review', lastError: reason, updatedAt: new Date() })
          .where(eq(withdrawals.id, row.id));
        return;
      }

      const wallet = await this.ledger.lockWallet(tx, row.userId);
      const posting = await this.ledger.post(tx, {
        businessRef: `ton:withdraw:release:${row.id}`,
        entryType: 'withdraw_release',
        metadata: { user_id: row.userId, withdrawal_id: row.id, reason },
        lines: [
          { accountId: wallet.lockedAccountId, debit: row.amountNanotons, credit: 0n },
          { accountId: wallet.availableAccountId, debit: 0n, credit: row.amountNanotons },
        ],
      });
      if (!row.settleLedgerTransactionId) {
        await this.ledger.applyWalletDelta(tx, row.userId, row.amountNanotons, -row.amountNanotons);
      }
      await tx
        .update(withdrawals)
        .set({
          status: 'failed',
          lastError: reason,
          settleLedgerTransactionId: posting.transactionId,
          updatedAt: new Date(),
        })
        .where(eq(withdrawals.id, row.id));
      await tx
        .update(walletOperations)
        .set({
          status: 'failed',
          deltaAvailableNanotons: 0n,
          deltaLockedNanotons: 0n,
          updatedAt: new Date(),
        })
        .where(eq(walletOperations.withdrawalId, row.id));
      await this.notifications?.enqueue(tx, {
        userId: row.userId,
        kind: 'wallet',
        title: 'Вывод TON не выполнен',
        preview: 'Средства возвращены на доступный баланс',
        body: 'Вывод не подтвердился. Зарезервированная сумма возвращена на доступный баланс.',
        businessRef: `notify:withdraw:fail:${row.id}`,
        deepLink: { type: 'wallet' },
      });
    });
  }

  async confirmWithdrawal(withdrawalId: string, txHash: string | null) {
    await this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(withdrawals).where(eq(withdrawals.id, withdrawalId)).for('update').limit(1);
      if (!row || row.status === 'confirmed' || row.status === 'failed') return;
      if (row.status !== 'submitted' && row.status !== 'requires_review') return;

      const wallet = await this.ledger.lockWallet(tx, row.userId);
      const pendingExternal = await this.ledger.getSystemAccount(tx, TON_PENDING_EXTERNAL_CODE);
      const payout =
        row.amountNanotons > row.networkFeeNanotons
          ? row.amountNanotons - row.networkFeeNanotons
          : row.amountNanotons;
      const fee = row.amountNanotons - payout;
      const lines = [
        { accountId: wallet.lockedAccountId, debit: row.amountNanotons, credit: 0n },
        { accountId: pendingExternal.id, debit: 0n, credit: payout },
      ];
      if (fee > 0n) {
        const networkFees = await this.ledger.getSystemAccount(tx, TON_NETWORK_FEES_CODE);
        lines.push({ accountId: networkFees.id, debit: 0n, credit: fee });
      }
      const posting = await this.ledger.post(tx, {
        businessRef: `ton:withdraw:settle:${row.id}`,
        entryType: 'withdraw_settle',
        metadata: {
          user_id: row.userId,
          withdrawal_id: row.id,
          amount_nanotons: nanotonsToString(row.amountNanotons),
          payout_nanotons: nanotonsToString(payout),
          fee_nanotons: nanotonsToString(fee),
          tx_hash: txHash,
        },
        lines,
      });
      if (!row.settleLedgerTransactionId) {
        await this.ledger.applyWalletDelta(tx, row.userId, 0n, -row.amountNanotons);
      }
      await tx
        .update(withdrawals)
        .set({
          status: 'confirmed',
          txHash: txHash ?? row.txHash,
          settleLedgerTransactionId: posting.transactionId,
          confirmedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(withdrawals.id, row.id));
      await tx
        .update(walletOperations)
        .set({
          status: 'success',
          deltaLockedNanotons: -row.amountNanotons,
          updatedAt: new Date(),
        })
        .where(eq(walletOperations.withdrawalId, row.id));
      const amountLabel = formatTonFromNanotons(row.amountNanotons);
      await this.notifications?.enqueue(tx, {
        userId: row.userId,
        kind: 'wallet',
        title: 'Вывод TON подтверждён',
        preview: `${amountLabel} отправлены`,
        body: `Вывод ${amountLabel} подтверждён сетью. История операций обновлена.`,
        businessRef: `notify:withdraw:ok:${row.id}`,
        deepLink: { type: 'wallet' },
        metaLabel: amountLabel,
      });
    });
  }

  private async lockIncoming(tx: DbTransaction, transfer: IncomingTonTransfer) {
    const [existing] = await tx
      .select()
      .from(tonIncomingTransfers)
      .where(eq(tonIncomingTransfers.txHash, transfer.txHash))
      .for('update')
      .limit(1);
    if (existing) return existing;
    const [created] = await tx
      .insert(tonIncomingTransfers)
      .values({
        txHash: transfer.txHash,
        lt: transfer.lt ?? null,
        depositAddress: this.chain.getDepositAddress() ?? transfer.toAddress,
        fromAddress: transfer.fromAddress,
        toAddress: transfer.toAddress,
        amountNanotons: transfer.amountNanotons,
        comment: transfer.comment,
        utime: transfer.utime,
        bounced: Boolean(transfer.bounced),
        status: 'recorded',
      })
      .onConflictDoNothing({ target: tonIncomingTransfers.txHash })
      .returning();
    if (created) return created;
    const [raced] = await tx
      .select()
      .from(tonIncomingTransfers)
      .where(eq(tonIncomingTransfers.txHash, transfer.txHash))
      .for('update')
      .limit(1);
    if (!raced) {
      throw new ApiException(500, 'HTTP_ERROR', 'Не удалось зафиксировать входящий перевод.');
    }
    return raced;
  }

  private async markIncoming(
    tx: DbTransaction,
    id: string,
    input: {
      status: 'credited' | 'unmatched' | 'requires_review' | 'credited_manual' | 'marked_refund';
      reason: string | null;
      matchedDepositId?: string | null;
      matchedUserId?: string | null;
      creditedUserId?: string | null;
      ledgerTransactionId?: string | null;
    },
  ) {
    await tx
      .update(tonIncomingTransfers)
      .set({
        status: input.status,
        reason: input.reason,
        matchedDepositId: input.matchedDepositId ?? null,
        matchedUserId: input.matchedUserId ?? null,
        creditedUserId: input.creditedUserId ?? null,
        ledgerTransactionId: input.ledgerTransactionId ?? null,
        updatedAt: new Date(),
      })
      .where(eq(tonIncomingTransfers.id, id));
  }

  private async creditUserFromIncoming(
    tx: DbTransaction,
    input: {
      userId: string;
      amount: bigint;
      businessRef: string;
      entryType: string;
      metadata: Record<string, unknown>;
      alreadyCredited: boolean;
    },
  ) {
    await this.ledger.ensureUserWallet(tx, input.userId);
    const wallet = await this.ledger.lockWallet(tx, input.userId);
    const pendingExternal = await this.ledger.getSystemAccount(tx, TON_PENDING_EXTERNAL_CODE);
    const posting = await this.ledger.post(tx, {
      businessRef: input.businessRef,
      entryType: input.entryType,
      metadata: input.metadata,
      lines: [
        { accountId: pendingExternal.id, debit: input.amount, credit: 0n },
        { accountId: wallet.availableAccountId, debit: 0n, credit: input.amount },
      ],
    });
    if (!input.alreadyCredited && !posting.replayed) {
      await this.ledger.applyWalletDelta(tx, input.userId, input.amount, 0n);
    }
    return posting;
  }

  serializeIncoming(row: typeof tonIncomingTransfers.$inferSelect) {
    return {
      id: row.id,
      tx_hash: row.txHash,
      amount_nanotons: nanotonsToString(row.amountNanotons),
      comment: row.comment,
      from_address: row.fromAddress,
      to_address: row.toAddress,
      status: row.status,
      reason: row.reason,
      bounced: row.bounced,
      matched_deposit_id: row.matchedDepositId,
      matched_user_id: row.matchedUserId,
      credited_user_id: row.creditedUserId,
      review_note: row.reviewNote,
      created_at: row.createdAt.toISOString(),
    };
  }

  async ensureWallet(userId: string) {
    await this.db.transaction(async (tx) => {
      await this.ledger.ensureUserWallet(tx, userId);
    });
  }

  serializeDeposit(row: typeof deposits.$inferSelect) {
    return {
      id: row.id,
      amount_nanotons: nanotonsToString(row.amountNanotons),
      credited_nanotons: row.creditedNanotons != null ? nanotonsToString(row.creditedNanotons) : null,
      memo: row.memo,
      deposit_address: row.depositAddress,
      from_address: row.fromAddress,
      status: row.status,
      tx_hash: row.txHash,
      expires_at: row.expiresAt.toISOString(),
      confirmed_at: row.confirmedAt?.toISOString() ?? null,
      created_at: row.createdAt.toISOString(),
      transfer: {
        address: row.depositAddress,
        amount_nanotons: nanotonsToString(row.amountNanotons),
        comment: row.memo,
      },
    };
  }

  serializeWithdrawal(row: typeof withdrawals.$inferSelect) {
    return {
      id: row.id,
      amount_nanotons: nanotonsToString(row.amountNanotons),
      network_fee_nanotons: nanotonsToString(row.networkFeeNanotons),
      destination_address: row.destinationAddress,
      status: row.status,
      tx_hash: row.txHash,
      last_error: row.lastError,
      submitted_at: row.submittedAt?.toISOString() ?? null,
      confirmed_at: row.confirmedAt?.toISOString() ?? null,
      created_at: row.createdAt.toISOString(),
    };
  }

  private serializeOperation(row: typeof walletOperations.$inferSelect) {
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      delta_available_nanotons: nanotonsToString(row.deltaAvailableNanotons),
      delta_locked_nanotons: nanotonsToString(row.deltaLockedNanotons),
      status: row.status,
      reference: row.reference,
      destination_address: row.destinationAddress,
      deposit_id: row.depositId,
      withdrawal_id: row.withdrawalId,
      created_at: row.createdAt.toISOString(),
    };
  }

  private nextMemo(): string {
    return `DP${randomBytes(8).toString('hex').toUpperCase()}`;
  }

  private async assertUserActive(userId: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Пользователь сессии не найден.');
    }
    if (user.status === 'restricted') {
      throw new ApiException(403, 'FORBIDDEN', 'Операции кошелька ограничены для этого аккаунта.');
    }
  }

  withdrawalPayoutNanotons(row: { amountNanotons: bigint; networkFeeNanotons: bigint }): bigint {
    return row.amountNanotons > row.networkFeeNanotons
      ? row.amountNanotons - row.networkFeeNanotons
      : row.amountNanotons;
  }

  private async readLimits() {
    const keys = [
      WALLET_MIN_DEPOSIT_KEY,
      WALLET_MIN_WITHDRAW_KEY,
      WALLET_DEPOSIT_TTL_KEY,
      WALLET_WITHDRAW_FEE_KEY,
    ];
    const rows = await this.db.select().from(platformSettings);
    const map = new Map(rows.filter((row) => keys.includes(row.key)).map((row) => [row.key, row.value]));
    const ttlRaw = map.get(WALLET_DEPOSIT_TTL_KEY);
    const depositTtlSec =
      typeof ttlRaw === 'number' && Number.isInteger(ttlRaw) && ttlRaw > 0
        ? ttlRaw
        : typeof ttlRaw === 'string' && /^\d+$/.test(ttlRaw)
          ? Number(ttlRaw)
          : 1800;
    return {
      minDeposit: readSettingNanotons(map.get(WALLET_MIN_DEPOSIT_KEY), DEFAULT_MIN_WALLET_NANOTONS),
      minWithdraw: readSettingNanotons(map.get(WALLET_MIN_WITHDRAW_KEY), DEFAULT_MIN_WALLET_NANOTONS),
      withdrawFee: readSettingNanotons(map.get(WALLET_WITHDRAW_FEE_KEY), 0n),
      depositTtlSec,
    };
  }
}
