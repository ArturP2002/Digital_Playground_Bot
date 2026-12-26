import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { paymentEvents, platformSettings, starPayments, starsOrders, users } from '../db/schema';
import { StarsService } from './stars.service';
import { TELEGRAM_STARS_CLIENT, type TelegramStarsClient } from './telegram-stars.client';

const PAYABLE = ['created', 'pending'] as const;
const TX_OFFSET_KEY = 'stars.reconcile_tx_offset';
const TX_PAGE_SIZE = 100;

@Injectable()
export class StarsReconcileService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(StarsService) private readonly stars: StarsService,
    @Inject(TELEGRAM_STARS_CLIENT) private readonly telegram: TelegramStarsClient,
  ) {}

  async run() {
    const expired = await this.expireOrders();
    const credited = await this.creditPaidWithoutLedger();
    const recovered = await this.recoverTelegramTransactions();
    const summary = { expired, credited, recovered, ran_at: new Date().toISOString() };
    await this.db.insert(paymentEvents).values({
      eventType: 'stars_payment_reconcile',
      payload: summary,
    });
    return summary;
  }

  private async expireOrders() {
    const now = new Date();
    const rows = await this.db
      .update(starsOrders)
      .set({ status: 'expired', updatedAt: now })
      .where(and(inArray(starsOrders.status, [...PAYABLE]), lte(starsOrders.expiresAt, now)))
      .returning({ id: starsOrders.id });
    return rows.length;
  }

  private async creditPaidWithoutLedger() {
    const paid = await this.db
      .select()
      .from(starsOrders)
      .where(
        and(
          eq(starsOrders.status, 'paid'),
          sql`not exists (
            select 1 from ledger_transactions
            where business_ref = 'stars_purchase:' || ${starsOrders.id}::text
          )`,
        ),
      );

    let credited = 0;
    for (const order of paid) {
      const [payment] = await this.db
        .select()
        .from(starPayments)
        .where(eq(starPayments.orderId, order.id))
        .limit(1);
      if (!payment) continue;

      const result = await this.stars.applySuccessfulPayment({
        telegramUserId: await this.telegramIdForOrder(order.userId),
        currency: payment.currency,
        totalAmount: payment.totalAmount,
        invoicePayload: payment.invoicePayload,
        telegramPaymentChargeId: payment.telegramPaymentChargeId,
        providerPaymentChargeId: payment.providerPaymentChargeId,
        rawPayload: payment.rawPayload,
      });
      if (result.credited) credited += 1;
    }
    return credited;
  }

  private async recoverTelegramTransactions() {
    let recovered = 0;
    try {
      let offset = await this.loadTxOffset();
      for (;;) {
        const transactions = await this.telegram.getStarTransactions(offset, TX_PAGE_SIZE);
        for (const tx of transactions) {
          if (!tx.incoming || !tx.invoicePayload || !tx.telegramUserId) continue;
          const [existing] = await this.db
            .select({ id: starPayments.id })
            .from(starPayments)
            .where(eq(starPayments.telegramPaymentChargeId, tx.id))
            .limit(1);
          if (existing) continue;

          const result = await this.stars.applySuccessfulPayment({
            telegramUserId: tx.telegramUserId,
            currency: 'XTR',
            totalAmount: tx.amount,
            invoicePayload: tx.invoicePayload,
            telegramPaymentChargeId: tx.id,
            rawPayload: { source: 'stars_payment_reconcile', transaction: tx },
          });
          if (result.credited || result.status === 'requires_review' || result.status === 'unknown_order') {
            recovered += 1;
          }
        }

        offset += transactions.length;
        await this.saveTxOffset(offset);
        if (transactions.length < TX_PAGE_SIZE) break;
      }
    } catch (error) {
      await this.db.insert(paymentEvents).values({
        eventType: 'stars_payment_reconcile_telegram_error',
        payload: { message: error instanceof Error ? error.message : 'telegram_error' },
      });
    }
    return recovered;
  }

  private async loadTxOffset() {
    const [row] = await this.db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, TX_OFFSET_KEY))
      .limit(1);
    const value = row?.value;
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0;
  }

  private async saveTxOffset(offset: number) {
    await this.db
      .insert(platformSettings)
      .values({ key: TX_OFFSET_KEY, value: offset, version: 1, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: offset, updatedAt: new Date(), version: sql`${platformSettings.version} + 1` },
      });
  }

  private async telegramIdForOrder(userId: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new Error(`User ${userId} not found during Stars reconcile`);
    }
    return user.telegramId;
  }
}
