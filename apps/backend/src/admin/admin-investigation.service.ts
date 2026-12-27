import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, inArray, or, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import {
  adminGameRounds,
  adminGiftItems,
  deposits,
  duels,
  gameCashouts,
  gameRounds,
  gameStakes,
  giftCustodyEvents,
  giftDeposits,
  giftListings,
  gifts,
  giftWithdrawals,
  ledgerReconcileRuns,
  notificationOutbox,
  paymentEvents,
  roundSettlements,
  starsOrders,
  tonIncomingTransfers,
  tonLedgerEntries,
  tonLedgerTransactions,
  users,
  withdrawals,
} from '../db/schema';

@Injectable()
export class AdminInvestigationService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async getRound(roundId: string) {
    const [round] = await this.db.select().from(gameRounds).where(eq(gameRounds.id, roundId)).limit(1);
    if (!round) {
      return this.getDemoRound(roundId);
    }
    const [duel] = await this.db.select().from(duels).where(eq(duels.roundId, round.id)).limit(1);
    const stakes = await this.db
      .select({ stake: gameStakes, user: users })
      .from(gameStakes)
      .leftJoin(users, eq(users.id, gameStakes.userId))
      .where(eq(gameStakes.roundId, round.id));
    const settlements = await this.db
      .select()
      .from(roundSettlements)
      .where(eq(roundSettlements.roundId, round.id));
    const cashouts = await this.db.select().from(gameCashouts).where(eq(gameCashouts.roundId, round.id));
    const ledger = await this.relatedLedger([
      `ton:duel:settle:${round.id}`,
      `ton:rocket:settle:${round.id}`,
      `ton:ball:settle:${round.id}`,
      `ton:duel:escrow:${round.id}`,
    ]);
    const extraLedger = await this.db
      .select()
      .from(tonLedgerTransactions)
      .where(sql`${tonLedgerTransactions.businessRef} like ${'%' + round.id + '%'}`)
      .orderBy(desc(tonLedgerTransactions.createdAt))
      .limit(50);
    const txs = uniqueById([...ledger, ...extraLedger]);
    const entries = txs.length
      ? await this.db
          .select()
          .from(tonLedgerEntries)
          .where(
            inArray(
              tonLedgerEntries.transactionId,
              txs.map((row) => row.id),
            ),
          )
      : [];

    return {
      can_assign_winner: false,
      round: {
        id: round.id,
        game: round.game,
        public_code: round.publicCode,
        status: round.status,
        pot_nanotons: round.potNanotons.toString(),
        fee_nanotons: round.feeNanotons.toString(),
        prize_nanotons: round.prizeNanotons.toString(),
        fee_bps_snapshot: round.feeBpsSnapshot,
        commit_hash: round.commitHash,
        rules_version: round.rulesVersion,
        outcome: round.outcome,
        winning_sector: round.winningSector,
        created_at: round.createdAt.toISOString(),
        settled_at: round.settledAt ? round.settledAt.toISOString() : null,
      },
      duel: duel
        ? {
            id: duel.id,
            visibility: duel.visibility,
            ui_status: duel.uiStatus,
            creator_user_id: duel.creatorUserId,
            opponent_user_id: duel.opponentUserId,
            creator_stake_nanotons: duel.creatorStakeNanotons.toString(),
            opponent_stake_nanotons: duel.opponentStakeNanotons?.toString() ?? null,
            winner_side: duel.winnerSide,
          }
        : null,
      stakes: stakes.map((row) => ({
        id: row.stake.id,
        user_id: row.stake.userId,
        user_display_name: row.user?.displayName ?? null,
        amount_nanotons: row.stake.amountNanotons.toString(),
        status: row.stake.status,
      })),
      settlements: settlements.map((row) => ({
        user_id: row.userId,
        stake_nanotons: row.stakeNanotons.toString(),
        payout_nanotons: row.payoutNanotons.toString(),
        fee_nanotons: row.feeNanotons.toString(),
        outcome: row.outcome,
        ledger_transaction_id: row.ledgerTransactionId,
      })),
      cashouts: cashouts.map((row) => ({
        user_id: row.userId,
        multiplier_milli: row.multiplierMilli.toString(),
        elapsed_ms: row.elapsedMs,
      })),
      ledger_transactions: txs.map((row) => ({
        id: row.id,
        business_ref: row.businessRef,
        entry_type: row.entryType,
        created_at: row.createdAt.toISOString(),
        entries: entries
          .filter((entry) => entry.transactionId === row.id)
          .map((entry) => ({
            account_id: entry.accountId,
            debit: entry.debit.toString(),
            credit: entry.credit.toString(),
          })),
      })),
    };
  }

  async getGift(giftId: string) {
    const [gift] = await this.db.select().from(gifts).where(eq(gifts.id, giftId)).limit(1);
    if (!gift) {
      return this.getDemoGift(giftId);
    }
    const [owner] = gift.ownerUserId
      ? await this.db.select().from(users).where(eq(users.id, gift.ownerUserId)).limit(1)
      : [null];
    const depositsRows = await this.db
      .select()
      .from(giftDeposits)
      .where(or(eq(giftDeposits.giftId, gift.id), eq(giftDeposits.telegramUniqueId, gift.telegramUniqueId)))
      .orderBy(desc(giftDeposits.createdAt));
    const withdrawalsRows = await this.db
      .select()
      .from(giftWithdrawals)
      .where(eq(giftWithdrawals.giftId, gift.id))
      .orderBy(desc(giftWithdrawals.createdAt));
    const listings = await this.db
      .select()
      .from(giftListings)
      .where(eq(giftListings.giftId, gift.id))
      .orderBy(desc(giftListings.createdAt));
    const events = await this.db
      .select()
      .from(giftCustodyEvents)
      .where(eq(giftCustodyEvents.giftId, gift.id))
      .orderBy(desc(giftCustodyEvents.createdAt))
      .limit(50);

    return {
      gift: {
        id: gift.id,
        telegram_unique_id: gift.telegramUniqueId,
        title: gift.title,
        custody_status: gift.custodyStatus,
        owner_user_id: gift.ownerUserId,
        owner_display_name: owner?.displayName ?? null,
      },
      deposits: depositsRows.map((row) => ({
        id: row.id,
        user_id: row.userId,
        status: row.status,
        last_error: row.lastError,
        created_at: row.createdAt.toISOString(),
      })),
      withdrawals: withdrawalsRows.map((row) => ({
        id: row.id,
        user_id: row.userId,
        status: row.status,
        transfer_attempted: row.transferAttempted,
        last_error: row.lastError,
        created_at: row.createdAt.toISOString(),
      })),
      listings: listings.map((row) => ({
        id: row.id,
        status: row.status,
        price_nanotons: row.priceNanotons.toString(),
        seller_user_id: row.sellerUserId,
        buyer_user_id: row.buyerUserId,
      })),
      custody_events: events.map((row) => ({
        id: row.id,
        kind: row.kind,
        status: row.status,
        created_at: row.createdAt.toISOString(),
        payload: row.payload,
      })),
      can_simulate_transfer: false,
    };
  }

  async getTonOperation(operationId: string) {
    const [deposit] = await this.db.select().from(deposits).where(eq(deposits.id, operationId)).limit(1);
    if (deposit) {
      const ledger = deposit.ledgerTransactionId
        ? await this.ledgerById(deposit.ledgerTransactionId)
        : deposit.txHash
          ? await this.relatedLedger([`ton:deposit:${deposit.txHash}`])
          : [];
      return {
        kind: 'deposit',
        can_mark_paid: false,
        operation: {
          id: deposit.id,
          user_id: deposit.userId,
          status: deposit.status,
          amount_nanotons: deposit.amountNanotons.toString(),
          credited_nanotons: deposit.creditedNanotons?.toString() ?? null,
          memo: deposit.memo,
          tx_hash: deposit.txHash,
          created_at: deposit.createdAt.toISOString(),
        },
        ledger_transactions: await this.serializeLedger(ledger),
      };
    }
    const [withdrawal] = await this.db.select().from(withdrawals).where(eq(withdrawals.id, operationId)).limit(1);
    if (!withdrawal) {
      throw new ApiException(404, 'HTTP_ERROR', 'Операция не найдена.');
    }
    const ledger = withdrawal.settleLedgerTransactionId
      ? await this.ledgerById(withdrawal.settleLedgerTransactionId)
      : await this.relatedLedger([`ton:withdraw:settle:${withdrawal.id}`, `ton:withdraw:release:${withdrawal.id}`]);
    return {
      kind: 'withdrawal',
      can_mark_paid: false,
      operation: {
        id: withdrawal.id,
        user_id: withdrawal.userId,
        status: withdrawal.status,
        amount_nanotons: withdrawal.amountNanotons.toString(),
        tx_hash: withdrawal.txHash,
        last_error: withdrawal.lastError,
        created_at: withdrawal.createdAt.toISOString(),
      },
      ledger_transactions: await this.serializeLedger(ledger),
    };
  }

  async listOpsErrors() {
    const [outboxFailed, paymentErrorRows, reviewDeposits, unmatchedIncoming, reviewGifts, reviewStars, ledgerMismatches] = await Promise.all([
      this.db
        .select()
        .from(notificationOutbox)
        .where(inArray(notificationOutbox.status, ['failed', 'blocked']))
        .orderBy(desc(notificationOutbox.updatedAt))
        .limit(30),
      this.db
        .select()
        .from(paymentEvents)
        .where(
          inArray(paymentEvents.eventType, [
            'stars_payment_reconcile_telegram_error',
            'refund_telegram_failed',
            'invoice_failed',
          ]),
        )
        .orderBy(desc(paymentEvents.createdAt))
        .limit(30),
      this.db
        .select()
        .from(deposits)
        .where(eq(deposits.status, 'requires_review'))
        .orderBy(desc(deposits.updatedAt))
        .limit(20),
      this.db
        .select()
        .from(tonIncomingTransfers)
        .where(inArray(tonIncomingTransfers.status, ['unmatched', 'requires_review']))
        .orderBy(desc(tonIncomingTransfers.updatedAt))
        .limit(20),
      this.db
        .select()
        .from(giftDeposits)
        .where(eq(giftDeposits.status, 'manual_review'))
        .orderBy(desc(giftDeposits.updatedAt))
        .limit(20),
      this.db
        .select()
        .from(starsOrders)
        .where(eq(starsOrders.status, 'requires_review'))
        .orderBy(desc(starsOrders.updatedAt))
        .limit(20),
      this.db
        .select()
        .from(ledgerReconcileRuns)
        .where(eq(ledgerReconcileRuns.status, 'mismatch'))
        .orderBy(desc(ledgerReconcileRuns.createdAt))
        .limit(10),
    ]);

    return {
      outbox: outboxFailed.map((row) => ({
        id: row.id,
        user_id: row.userId,
        status: row.status,
        attempts: row.attempts,
        last_error: row.lastError,
        updated_at: row.updatedAt.toISOString(),
      })),
      payment_events: paymentErrorRows.map((row) => ({
        id: row.id,
        event_type: row.eventType,
        created_at: row.createdAt.toISOString(),
        payload: row.payload,
      })),
      deposits_requires_review: reviewDeposits.map((row) => ({
        id: row.id,
        user_id: row.userId,
        memo: row.memo,
        status: row.status,
      })),
      unmatched_ton_transfers: unmatchedIncoming.map((row) => ({
        id: row.id,
        tx_hash: row.txHash,
        amount_nanotons: row.amountNanotons.toString(),
        status: row.status,
        reason: row.reason,
      })),
      gifts_manual_review: reviewGifts.map((row) => ({
        id: row.id,
        telegram_unique_id: row.telegramUniqueId,
        status: row.status,
        last_error: row.lastError,
      })),
      stars_requires_review: reviewStars.map((row) => ({
        id: row.id,
        user_id: row.userId,
        status: row.status,
      })),
      ledger_reconcile: ledgerMismatches.map((row) => ({
        id: row.id,
        status: row.status,
        mismatch_count: row.mismatchCount,
        created_at: row.createdAt.toISOString(),
      })),
    };
  }

  private async getDemoRound(roundId: string) {
    const [round] = await this.db.select().from(adminGameRounds).where(eq(adminGameRounds.id, roundId)).limit(1);
    if (!round) {
      throw new ApiException(404, 'HTTP_ERROR', 'Раунд не найден.');
    }
    return {
      can_assign_winner: false,
      adapter: 'read-model',
      round: {
        id: round.id,
        game: round.game,
        public_code: round.publicCode,
        status: round.status,
        pot_nanotons: round.potNanotons.toString(),
        fee_nanotons: '0',
        prize_nanotons: '0',
        fee_bps_snapshot: round.feeBpsSnapshot,
        commit_hash: null,
        rules_version: null,
        outcome: { summary: round.outcomeSummary },
        winning_sector: null,
        created_at: round.startedAt.toISOString(),
        settled_at: round.settledAt ? round.settledAt.toISOString() : null,
      },
      duel: null,
      stakes: [],
      settlements: [],
      cashouts: [],
      ledger_transactions: [],
    };
  }

  private async getDemoGift(giftId: string) {
    const [gift] = await this.db.select().from(adminGiftItems).where(eq(adminGiftItems.id, giftId)).limit(1);
    if (!gift) {
      throw new ApiException(404, 'HTTP_ERROR', 'Подарок не найден.');
    }
    const [owner] = gift.ownerUserId
      ? await this.db.select().from(users).where(eq(users.id, gift.ownerUserId)).limit(1)
      : [null];
    return {
      adapter: 'read-model',
      gift: {
        id: gift.id,
        telegram_unique_id: gift.telegramUniqueId,
        title: gift.title,
        custody_status: gift.custodyStatus,
        owner_user_id: gift.ownerUserId,
        owner_display_name: owner?.displayName ?? null,
      },
      deposits: [],
      withdrawals: [],
      listings: gift.listingStatus !== 'none'
        ? [
            {
              id: gift.id,
              status: gift.listingStatus,
              price_nanotons: gift.priceNanotons?.toString() ?? '0',
              seller_user_id: gift.ownerUserId,
              buyer_user_id: null,
            },
          ]
        : [],
      custody_events: [],
      can_simulate_transfer: false,
    };
  }

  private async relatedLedger(refs: string[]) {
    if (refs.length === 0) return [];
    return this.db.select().from(tonLedgerTransactions).where(inArray(tonLedgerTransactions.businessRef, refs));
  }

  private async ledgerById(id: string) {
    return this.db.select().from(tonLedgerTransactions).where(eq(tonLedgerTransactions.id, id));
  }

  private async serializeLedger(txs: Array<typeof tonLedgerTransactions.$inferSelect>) {
    if (txs.length === 0) return [];
    const entries = await this.db
      .select()
      .from(tonLedgerEntries)
      .where(
        inArray(
          tonLedgerEntries.transactionId,
          txs.map((row) => row.id),
        ),
      );
    return txs.map((row) => ({
      id: row.id,
      business_ref: row.businessRef,
      entry_type: row.entryType,
      created_at: row.createdAt.toISOString(),
      entries: entries
        .filter((entry) => entry.transactionId === row.id)
        .map((entry) => ({
          account_id: entry.accountId,
          debit: entry.debit.toString(),
          credit: entry.credit.toString(),
        })),
    }));
  }
}

function uniqueById<T extends { id: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    result.push(row);
  }
  return result;
}
