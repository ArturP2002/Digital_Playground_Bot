import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { and, desc, eq, inArray, like, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { decodeCursor, encodeCursor, parseLimit, UUID_RE } from '../common/query';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import {
  ledgerTransactions,
  paymentEvents,
  platformSettings,
  spkPackages,
  starPayments,
  starsOrders,
  tickets,
  users,
} from '../db/schema';
import type { DbTransaction } from '../db/tx';
import { SpkLedgerService } from '../spk/ledger.service';
import { UsersService } from '../users/users.service';
import {
  isTelegramAlreadyRefunded,
  TELEGRAM_STARS_CLIENT,
  type TelegramStarsClient,
} from './telegram-stars.client';
import { NotificationsService } from '../notifications/notifications.service';

const PAYABLE_STATUSES = ['created', 'pending'] as const;
const LATE_CREDIT_STATUSES = ['created', 'pending', 'cancelled', 'expired', 'failed', 'requires_review'] as const;

export interface SuccessfulPaymentInput {
  telegramUserId: number;
  currency: string;
  totalAmount: number;
  invoicePayload: string;
  telegramPaymentChargeId: string;
  providerPaymentChargeId?: string | null;
  rawPayload?: Record<string, unknown>;
}

export interface PreCheckoutInput {
  telegramUserId: number;
  currency: string;
  totalAmount: number;
  invoicePayload: string;
  preCheckoutQueryId?: string;
}

type StarsOrderRow = typeof starsOrders.$inferSelect;
type StarPaymentRow = typeof starPayments.$inferSelect;

@Injectable()
export class StarsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SpkLedgerService) private readonly ledger: SpkLedgerService,
    @Inject(UsersService) private readonly usersService: UsersService,
    @Inject(TELEGRAM_STARS_CLIENT) private readonly telegram: TelegramStarsClient,
    @Optional() @Inject(NotificationsService) private readonly notifications?: NotificationsService,
  ) {}

  async createOrder(userId: string, packageId: string) {
    const [pack] = await this.db.select().from(spkPackages).where(eq(spkPackages.id, packageId)).limit(1);
    if (!pack || pack.status !== 'published') {
      throw new ApiException(404, 'HTTP_ERROR', 'Пакет SPARK недоступен.');
    }

    const orderId = randomUUID();
    const ttlSec = Number(process.env.STARS_ORDER_TTL_SEC || 1800);
    const expiresAt = new Date(Date.now() + Math.max(60, ttlSec) * 1000);

    const [order] = await this.db
      .insert(starsOrders)
      .values({
        id: orderId,
        userId,
        packageId: pack.id,
        spkAmountSnapshot: pack.spkAmount,
        starsPriceSnapshot: pack.starsPrice,
        invoicePayload: orderId,
        status: 'created',
        expiresAt,
      })
      .returning();

    await this.recordEvent(order.id, null, 'order_created', {
      package_id: pack.id,
      spk_amount: pack.spkAmount,
      stars_price: pack.starsPrice,
    });

    try {
      const updated = await this.attachInvoice(order, pack);
      return this.toOrderDto(updated);
    } catch (error) {
      await this.db
        .update(starsOrders)
        .set({ status: 'failed', updatedAt: new Date() })
        .where(eq(starsOrders.id, order.id));
      await this.recordEvent(order.id, null, 'invoice_failed', {
        message: error instanceof Error ? error.message : 'invoice_failed',
      });
      throw new ApiException(502, 'HTTP_ERROR', 'Не удалось создать счёт Telegram Stars.');
    }
  }

  async getOrder(userId: string, orderId: string) {
    const order = await this.loadOwnedOrder(userId, orderId);
    const fresh = await this.expireIfNeeded(order);
    return this.toOrderDto(await this.recoverInvoiceIfMissing(fresh));
  }

  async listOrders(userId: string, query: { cursor?: unknown; limit?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [eq(starsOrders.userId, userId)];
    if (cursor) {
      conditions.push(
        sql`(${starsOrders.createdAt}, ${starsOrders.id}) < (
          select created_at, id from stars_orders where id = ${cursor}
        )`,
      );
    }

    const rows = await this.db
      .select()
      .from(starsOrders)
      .where(and(...conditions))
      .orderBy(desc(starsOrders.createdAt), desc(starsOrders.id))
      .limit(limit + 1);

    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: await Promise.all(
        page.map(async (row) => this.toOrderDto(await this.recoverInvoiceIfMissing(await this.expireIfNeeded(row)))),
      ),
      next_cursor: rows.length > limit && last ? encodeCursor(last.id) : null,
      limit,
    };
  }

  async cancelOrder(userId: string, orderId: string) {
    return this.db.transaction(async (tx) => {
      const order = await this.lockOwnedOrder(tx, userId, orderId);
      if (order.status === 'cancelled') {
        return this.toOrderDto(order);
      }
      if (order.status === 'paid' || order.status === 'refunded') {
        throw new ApiException(409, 'PAYMENT_PENDING', 'Оплаченный заказ нельзя отменить.');
      }
      if (!PAYABLE_STATUSES.includes(order.status as (typeof PAYABLE_STATUSES)[number])) {
        throw new ApiException(409, 'HTTP_ERROR', 'Этот заказ уже нельзя отменить.');
      }

      const [updated] = await tx
        .update(starsOrders)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(eq(starsOrders.id, order.id))
        .returning();
      await this.recordEventTx(tx, order.id, null, 'order_cancelled', {});
      return this.toOrderDto(updated);
    });
  }

  async handlePreCheckout(input: PreCheckoutInput) {
    const order = await this.findOrderByPayload(input.invoicePayload);
    await this.recordEvent(order?.id ?? null, null, 'pre_checkout_received', {
      telegram_user_id: input.telegramUserId,
      currency: input.currency,
      total_amount: input.totalAmount,
      invoice_payload: input.invoicePayload,
      pre_checkout_query_id: input.preCheckoutQueryId ?? null,
    });

    const decision = await this.evaluateCheckout(order, input);
    if (!decision.ok) {
      await this.recordEvent(order?.id ?? null, null, 'pre_checkout_rejected', {
        reason: decision.error_message,
      });
      return decision;
    }

    if (order && order.status === 'created') {
      await this.db
        .update(starsOrders)
        .set({ status: 'pending', updatedAt: new Date() })
        .where(and(eq(starsOrders.id, order.id), eq(starsOrders.status, 'created')));
    }

    await this.recordEvent(order?.id ?? null, null, 'pre_checkout_accepted', {
      telegram_user_id: input.telegramUserId,
    });
    return { ok: true as const, error_message: null };
  }

  async applySuccessfulPayment(input: SuccessfulPaymentInput) {
    await this.recordEvent(null, null, 'successful_payment_received', {
      telegram_user_id: input.telegramUserId,
      currency: input.currency,
      total_amount: input.totalAmount,
      invoice_payload: input.invoicePayload,
      telegram_payment_charge_id: input.telegramPaymentChargeId,
    });

    const payer =
      (await this.usersService.getByTelegramId(input.telegramUserId)) ??
      (await this.usersService.upsertFromTelegram({
        id: input.telegramUserId,
        first_name: 'Игрок',
      }));

    try {
      return await this.db.transaction(async (tx) => this.applySuccessfulPaymentTx(tx, payer.id, input));
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        return this.db.transaction(async (tx) => this.applySuccessfulPaymentTx(tx, payer.id, input));
      }
      throw error;
    }
  }

  async refundOrder(orderId: string, input: { reason: string; actor?: string }) {
    const [order] = await this.db.select().from(starsOrders).where(eq(starsOrders.id, orderId)).limit(1);
    if (!order) {
      throw new ApiException(404, 'HTTP_ERROR', 'Заказ не найден.');
    }
    if (order.status === 'refunded') {
      return { order: this.toOrderDto(order), replayed: true, requires_review: false };
    }
    if (order.status !== 'paid' && order.status !== 'requires_review') {
      throw new ApiException(409, 'HTTP_ERROR', 'Возврат доступен только для оплаченного заказа.');
    }

    const owner = await this.usersService.getById(order.userId);
    if (!owner) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Пользователь заказа не найден.');
    }

    const policy = await this.loadRefundPolicy();
    const actor = input.actor ?? 'refund_token';

    const prepared = await this.db.transaction(async (tx) => {
      const locked = await this.lockOrder(tx, order.id);
      if (locked.status === 'refunded') {
        return {
          done: true as const,
          credited: false,
          holdRef: null as string | null,
          result: { order: this.toOrderDto(locked), replayed: true, requires_review: false },
        };
      }
      if (locked.status !== 'paid' && locked.status !== 'requires_review') {
        throw new ApiException(409, 'HTTP_ERROR', 'Возврат доступен только для оплаченного заказа.');
      }

      const lockedPayments = await tx
        .select()
        .from(starPayments)
        .where(eq(starPayments.orderId, locked.id))
        .orderBy(starPayments.createdAt);
      if (lockedPayments.length === 0) {
        throw new ApiException(409, 'HTTP_ERROR', 'У заказа нет платежа Telegram для возврата.');
      }

      const credited = Boolean(await this.findCreditTransactionTx(tx, locked.id));
      const openHold = await this.findOpenRefundHold(tx, locked.id);
      if (openHold) {
        return { done: false as const, holdRef: openHold, credited, result: null };
      }

      if (credited) {
        const wallet = await this.ledger.lockWallet(tx, locked.userId);
        if (wallet.balance < locked.spkAmountSnapshot && !policy.allow_negative_balance) {
          const [reviewed] = await tx
            .update(starsOrders)
            .set({ status: 'requires_review', updatedAt: new Date() })
            .where(eq(starsOrders.id, locked.id))
            .returning();
          await this.recordEventTx(tx, locked.id, lockedPayments[0]?.id ?? null, 'refund_requires_review', {
            reason: input.reason,
            actor,
            policy: policy.on_spent,
            balance: wallet.balance,
            required: locked.spkAmountSnapshot,
          });
          return {
            done: true as const,
            credited,
            holdRef: null as string | null,
            result: {
              order: this.toOrderDto(reviewed),
              replayed: false,
              requires_review: true,
            },
          };
        }

        const attempt = (await this.listRefundHolds(tx, locked.id)).length + 1;
        const holdRef = this.refundHoldRef(locked.id, attempt);
        await this.ledger.debit(tx, {
          userId: locked.userId,
          amount: locked.spkAmountSnapshot,
          entryType: 'refund_reversal',
          businessRef: holdRef,
          referenceType: 'stars_order',
          referenceId: locked.id,
          reason: input.reason,
          extra: { actor, refund_attempt: attempt },
        });
        return { done: false as const, holdRef, credited, result: null };
      }

      return { done: false as const, holdRef: null, credited, result: null };
    });

    if (prepared.done) {
      return prepared.result;
    }

    const payments = await this.db
      .select()
      .from(starPayments)
      .where(eq(starPayments.orderId, order.id))
      .orderBy(starPayments.createdAt);

    const telegramReturned = new Set<string>();
    try {
      for (const payment of payments) {
        if (payment.refundedAt) {
          telegramReturned.add(payment.id);
          continue;
        }
        await this.refundTelegramCharge(owner.telegramId, payment.telegramPaymentChargeId);
        telegramReturned.add(payment.id);
        await this.db
          .update(starPayments)
          .set({ refundedAt: new Date() })
          .where(eq(starPayments.id, payment.id));
      }
    } catch (error) {
      await this.db.transaction(async (tx) => {
        const locked = await this.lockOrder(tx, order.id);
        if (locked.status === 'refunded') {
          return;
        }
        const latestPayments = await tx
          .select()
          .from(starPayments)
          .where(eq(starPayments.orderId, locked.id));
        const anyTelegramRefund =
          telegramReturned.size > 0 || latestPayments.some((row) => Boolean(row.refundedAt));
        if (prepared.holdRef && prepared.credited && !anyTelegramRefund) {
          const attempt = this.refundAttemptFromHold(prepared.holdRef);
          await this.ledger.credit(tx, {
            userId: locked.userId,
            amount: locked.spkAmountSnapshot,
            entryType: 'correction',
            businessRef: this.refundReleaseRef(locked.id, attempt),
            referenceType: 'stars_order',
            referenceId: locked.id,
            reason: 'Откат резерва SPARK: возврат Telegram не выполнен',
            extra: { actor },
          });
        }
        await tx
          .update(starsOrders)
          .set({ status: 'requires_review', updatedAt: new Date() })
          .where(eq(starsOrders.id, locked.id));
        await this.recordEventTx(tx, locked.id, latestPayments[0]?.id ?? null, 'refund_telegram_failed', {
          reason: input.reason,
          actor,
          held_spk: Boolean(prepared.holdRef && prepared.credited && anyTelegramRefund),
          message: error instanceof Error ? error.message : 'refund_failed',
        });
      });
      throw error;
    }

    return this.db.transaction(async (tx) => {
      const locked = await this.lockOrder(tx, order.id);
      if (locked.status === 'refunded') {
        return { order: this.toOrderDto(locked), replayed: true, requires_review: false };
      }
      const latestPayments = await tx
        .select()
        .from(starPayments)
        .where(eq(starPayments.orderId, locked.id));
      if (latestPayments.some((row) => !row.refundedAt)) {
        throw new ApiException(502, 'HTTP_ERROR', 'Telegram выполнил возврат не для всех платежей заказа.');
      }
      const [updated] = await tx
        .update(starsOrders)
        .set({ status: 'refunded', updatedAt: new Date() })
        .where(eq(starsOrders.id, locked.id))
        .returning();
      await this.recordEventTx(tx, locked.id, latestPayments[0]?.id ?? null, 'refund_completed', {
        reason: input.reason,
        actor,
      });
      await this.notifications?.enqueue(tx, {
        userId: locked.userId,
        kind: 'system',
        title: 'Возврат Stars выполнен',
        preview: `Заказ на ${locked.spkAmountSnapshot} SPARK возвращён`,
        body: 'Stars возвращены. SPARK списаны отдельной проводкой refund_reversal. Если SPARK уже потрачены, заказ остаётся на проверке.',
        businessRef: `notify:stars:refund:${locked.id}`,
        deepLink: { type: 'spark' },
      });
      return { order: this.toOrderDto(updated), replayed: false, requires_review: false };
    });
  }

  async createPaysupportTicket(input: {
    telegramUserId: number;
    username?: string;
    firstName?: string;
    message?: string;
    orderRef?: string;
  }) {
    const existing = await this.usersService.getByTelegramId(input.telegramUserId);
    const user =
      existing ??
      (await this.usersService.upsertFromTelegram({
        id: input.telegramUserId,
        first_name: input.firstName || 'Игрок',
        username: input.username,
      }));

    const linked = await this.resolveTicketLinks(user.id, input.orderRef);
    const [ticket] = await this.db
      .insert(tickets)
      .values({
        userId: user.id,
        orderId: linked.orderId,
        paymentId: linked.paymentId,
        status: 'open',
        subject: 'Помощь по оплате Stars',
        body: (input.message || 'Пользователь запросил помощь по оплате Stars.').slice(0, 2000),
      })
      .returning();

    await this.recordEvent(linked.orderId, linked.paymentId, 'paysupport_ticket', {
      ticket_id: ticket.id,
      telegram_user_id: input.telegramUserId,
    });

    return {
      ticket_id: ticket.id,
      status: ticket.status,
      order_id: ticket.orderId,
      payment_id: ticket.paymentId,
    };
  }

  purchaseBusinessRef(orderId: string) {
    return `stars_purchase:${orderId}`;
  }

  private async applySuccessfulPaymentTx(
    tx: DbTransaction,
    payerUserId: string,
    input: SuccessfulPaymentInput,
  ) {
    const [existingCharge] = await tx
      .select()
      .from(starPayments)
      .where(eq(starPayments.telegramPaymentChargeId, input.telegramPaymentChargeId))
      .limit(1);

    const order = await this.lockOrderByPayload(tx, input.invoicePayload);
    if (!order) {
      await this.recordEventTx(tx, null, existingCharge?.id ?? null, 'successful_payment_unknown_order', {
        ...input,
      });
      return {
        status: 'unknown_order' as const,
        credited: false,
        replayed: Boolean(existingCharge),
        order_id: null,
      };
    }

    if (existingCharge) {
      if (existingCharge.orderId !== order.id) {
        await this.markRequiresReview(tx, order, existingCharge.id, 'charge_bound_to_other_order', {
          ...input,
        });
        return {
          status: 'requires_review' as const,
          credited: false,
          replayed: true,
          order_id: order.id,
        };
      }
      const credited = await this.ensureCreditedIfPaid(tx, order);
      return {
        status: order.status,
        credited,
        replayed: true,
        order_id: order.id,
      };
    }

    let payment: StarPaymentRow;
    if (input.currency === 'XTR') {
      const [inserted] = await tx
        .insert(starPayments)
        .values({
          orderId: order.id,
          userId: order.userId,
          telegramPaymentChargeId: input.telegramPaymentChargeId,
          providerPaymentChargeId: input.providerPaymentChargeId ?? null,
          currency: 'XTR',
          totalAmount: input.totalAmount,
          invoicePayload: input.invoicePayload,
          rawPayload: input.rawPayload ?? { ...input },
        })
        .returning();
      payment = inserted;
    } else {
      await this.markRequiresReview(tx, order, null, 'wrong_currency', { ...input });
      return {
        status: 'requires_review' as const,
        credited: false,
        replayed: false,
        order_id: order.id,
      };
    }

    const orderOwner = await this.loadUserTx(tx, order.userId);
    const mismatch =
      !orderOwner ||
      orderOwner.telegramId !== input.telegramUserId ||
      payerUserId !== order.userId ||
      input.totalAmount !== order.starsPriceSnapshot ||
      input.invoicePayload !== order.invoicePayload;

    if (mismatch) {
      await this.markRequiresReview(tx, order, payment.id, 'payment_mismatch', {
        expected_user: orderOwner?.telegramId ?? null,
        expected_amount: order.starsPriceSnapshot,
        ...input,
      });
      return {
        status: 'requires_review' as const,
        credited: false,
        replayed: false,
        order_id: order.id,
      };
    }

    const alreadyCredited = Boolean(await this.findCreditTransactionTx(tx, order.id));

    if (order.status === 'paid' || order.status === 'refunded' || alreadyCredited) {
      await this.markRequiresReview(tx, order, payment.id, 'duplicate_charge_for_order', { ...input });
      return {
        status: 'requires_review' as const,
        credited: alreadyCredited,
        replayed: false,
        order_id: order.id,
      };
    }

    const late = !LATE_CREDIT_STATUSES.includes(order.status as (typeof LATE_CREDIT_STATUSES)[number])
      ? false
      : order.status === 'cancelled' ||
        order.status === 'expired' ||
        order.status === 'failed' ||
        order.expiresAt.getTime() <= Date.now();

    const posting = await this.ledger.credit(tx, {
      userId: order.userId,
      amount: order.spkAmountSnapshot,
      entryType: 'purchase_credit',
      businessRef: this.purchaseBusinessRef(order.id),
      referenceType: 'stars_order',
      referenceId: order.id,
      reason: `Покупка SPARK за ${order.starsPriceSnapshot} Stars`,
      extra: {
        stars_amount: order.starsPriceSnapshot,
        telegram_payment_charge_id: input.telegramPaymentChargeId,
        late_payment: late,
      },
    });

    const [updated] = await tx
      .update(starsOrders)
      .set({ status: 'paid', paidAt: new Date(), updatedAt: new Date() })
      .where(eq(starsOrders.id, order.id))
      .returning();

    await this.recordEventTx(tx, order.id, payment.id, late ? 'late_payment_credited' : 'purchase_credited', {
      transaction_id: posting.transactionId,
      balance_after: posting.balanceAfter,
      replayed: posting.replayed,
    });

    if (!posting.replayed) {
      await this.notifications?.enqueue(tx, {
        userId: order.userId,
        kind: 'system',
        title: 'SPARK начислены',
        preview: `${order.spkAmountSnapshot} SPARK после оплаты Stars`,
        body: `Оплата ${order.starsPriceSnapshot} Stars подтверждена сервером. На баланс зачислено ${order.spkAmountSnapshot} SPARK. SPARK покупается только за Telegram Stars.`,
        businessRef: `notify:stars:paid:${order.id}`,
        deepLink: { type: 'spark' },
        metaLabel: `+${order.spkAmountSnapshot} SPK`,
      });
    }

    return {
      status: updated.status,
      credited: true,
      replayed: posting.replayed,
      order_id: order.id,
      spk_amount: order.spkAmountSnapshot,
      balance: posting.balanceAfter,
    };
  }

  private async ensureCreditedIfPaid(tx: DbTransaction, order: StarsOrderRow) {
    if (order.status !== 'paid') {
      return Boolean(await this.findCreditTransactionTx(tx, order.id));
    }
    const existing = await this.findCreditTransactionTx(tx, order.id);
    if (existing) return true;

    await this.ledger.credit(tx, {
      userId: order.userId,
      amount: order.spkAmountSnapshot,
      entryType: 'purchase_credit',
      businessRef: this.purchaseBusinessRef(order.id),
      referenceType: 'stars_order',
      referenceId: order.id,
      reason: `Покупка SPARK за ${order.starsPriceSnapshot} Stars`,
    });
    await this.recordEventTx(tx, order.id, null, 'reconcile_missing_credit', {});
    return true;
  }

  private async evaluateCheckout(order: StarsOrderRow | null, input: PreCheckoutInput) {
    if (!order) {
      return { ok: false as const, error_message: 'Заказ не найден. Создайте оплату заново в мини-приложении.' };
    }
    const owner = await this.usersService.getById(order.userId);
    if (!owner || owner.telegramId !== input.telegramUserId) {
      return { ok: false as const, error_message: 'Этот счёт выписан другому пользователю.' };
    }
    if (input.currency !== 'XTR') {
      return { ok: false as const, error_message: 'Оплата принимается только в Telegram Stars (XTR).' };
    }
    if (input.totalAmount !== order.starsPriceSnapshot) {
      return { ok: false as const, error_message: 'Сумма Stars не совпадает с заказом.' };
    }
    if (order.status === 'paid' || order.status === 'refunded') {
      return { ok: false as const, error_message: 'Этот заказ уже оплачен.' };
    }
    if (order.status === 'requires_review') {
      const credited = await this.findCreditTransaction(order.id);
      if (credited) {
        return { ok: false as const, error_message: 'Заказ на ручной проверке. Напишите /paysupport.' };
      }
    }
    if (
      !PAYABLE_STATUSES.includes(order.status as (typeof PAYABLE_STATUSES)[number]) &&
      order.status !== 'requires_review'
    ) {
      return { ok: false as const, error_message: 'Заказ больше нельзя оплатить. Создайте новый.' };
    }
    if (order.status !== 'requires_review' && order.expiresAt.getTime() <= Date.now()) {
      await this.db
        .update(starsOrders)
        .set({ status: 'expired', updatedAt: new Date() })
        .where(and(eq(starsOrders.id, order.id), inArray(starsOrders.status, [...PAYABLE_STATUSES])));
      return { ok: false as const, error_message: 'Срок оплаты истёк. Создайте новый заказ.' };
    }
    return { ok: true as const, error_message: null };
  }

  private async attachInvoice(
    order: StarsOrderRow,
    pack: typeof spkPackages.$inferSelect,
  ) {
    const invoiceUrl = await this.telegram.createInvoiceLink({
      title: pack.title,
      description: pack.description || `Пакет ${pack.spkAmount} SPARK за ${pack.starsPrice} Stars`,
      payload: order.invoicePayload,
      starsAmount: pack.starsPrice,
    });

    const [updated] = await this.db
      .update(starsOrders)
      .set({ invoiceUrl, updatedAt: new Date() })
      .where(eq(starsOrders.id, order.id))
      .returning();

    await this.recordEvent(order.id, null, 'invoice_created', { invoice_url: invoiceUrl });
    return updated ?? { ...order, invoiceUrl };
  }

  private async recoverInvoiceIfMissing(order: StarsOrderRow) {
    if (order.invoiceUrl || !PAYABLE_STATUSES.includes(order.status as (typeof PAYABLE_STATUSES)[number])) {
      return order;
    }
    const [pack] = await this.db.select().from(spkPackages).where(eq(spkPackages.id, order.packageId)).limit(1);
    if (!pack) return order;
    try {
      return await this.attachInvoice(order, pack);
    } catch {
      return order;
    }
  }

  private refundHoldRef(orderId: string, attempt: number) {
    return `stars_refund_hold:${orderId}:${attempt}`;
  }

  private refundReleaseRef(orderId: string, attempt: number) {
    return `stars_refund_release:${orderId}:${attempt}`;
  }

  private refundAttemptFromHold(holdRef: string) {
    const attempt = Number(holdRef.split(':').at(-1));
    return Number.isInteger(attempt) && attempt > 0 ? attempt : 1;
  }

  private async listRefundHolds(tx: DbTransaction, orderId: string) {
    return tx
      .select({ businessRef: ledgerTransactions.businessRef })
      .from(ledgerTransactions)
      .where(like(ledgerTransactions.businessRef, `stars_refund_hold:${orderId}:%`));
  }

  private async findOpenRefundHold(tx: DbTransaction, orderId: string) {
    const holds = await this.listRefundHolds(tx, orderId);
    const releases = await tx
      .select({ businessRef: ledgerTransactions.businessRef })
      .from(ledgerTransactions)
      .where(like(ledgerTransactions.businessRef, `stars_refund_release:${orderId}:%`));
    const released = new Set(releases.map((row) => row.businessRef.split(':').at(-1)));
    const open = holds.find((row) => !released.has(row.businessRef.split(':').at(-1)));
    return open?.businessRef ?? null;
  }

  private async expireIfNeeded(order: StarsOrderRow) {
    if (
      PAYABLE_STATUSES.includes(order.status as (typeof PAYABLE_STATUSES)[number]) &&
      order.expiresAt.getTime() <= Date.now()
    ) {
      const [updated] = await this.db
        .update(starsOrders)
        .set({ status: 'expired', updatedAt: new Date() })
        .where(and(eq(starsOrders.id, order.id), inArray(starsOrders.status, [...PAYABLE_STATUSES])))
        .returning();
      if (updated) {
        await this.recordEvent(order.id, null, 'order_expired', {});
        return updated;
      }
    }
    return order;
  }

  private async loadOwnedOrder(userId: string, orderId: string) {
    const [order] = await this.db
      .select()
      .from(starsOrders)
      .where(and(eq(starsOrders.id, orderId), eq(starsOrders.userId, userId)))
      .limit(1);
    if (!order) {
      throw new ApiException(404, 'HTTP_ERROR', 'Заказ не найден.');
    }
    return order;
  }

  private async lockOwnedOrder(tx: DbTransaction, userId: string, orderId: string) {
    const [order] = await tx
      .select()
      .from(starsOrders)
      .where(and(eq(starsOrders.id, orderId), eq(starsOrders.userId, userId)))
      .for('update')
      .limit(1);
    if (!order) {
      throw new ApiException(404, 'HTTP_ERROR', 'Заказ не найден.');
    }
    return order;
  }

  private async lockOrder(tx: DbTransaction, orderId: string) {
    const [order] = await tx
      .select()
      .from(starsOrders)
      .where(eq(starsOrders.id, orderId))
      .for('update')
      .limit(1);
    if (!order) {
      throw new ApiException(404, 'HTTP_ERROR', 'Заказ не найден.');
    }
    return order;
  }

  private async lockOrderByPayload(tx: DbTransaction, payload: string) {
    const [order] = await tx
      .select()
      .from(starsOrders)
      .where(eq(starsOrders.invoicePayload, payload))
      .for('update')
      .limit(1);
    return order ?? null;
  }

  private async findOrderByPayload(payload: string) {
    const [order] = await this.db
      .select()
      .from(starsOrders)
      .where(eq(starsOrders.invoicePayload, payload))
      .limit(1);
    return order ?? null;
  }

  private async loadUserTx(tx: DbTransaction, userId: string) {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).limit(1);
    return user ?? null;
  }

  private async findCreditTransaction(orderId: string) {
    const [row] = await this.db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.businessRef, this.purchaseBusinessRef(orderId)))
      .limit(1);
    return row ?? null;
  }

  private async findCreditTransactionTx(tx: DbTransaction, orderId: string) {
    const [row] = await tx
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.businessRef, this.purchaseBusinessRef(orderId)))
      .limit(1);
    return row ?? null;
  }

  private async markRequiresReview(
    tx: DbTransaction,
    order: StarsOrderRow,
    paymentId: string | null,
    reason: string,
    payload: Record<string, unknown>,
  ) {
    if (order.status !== 'refunded') {
      await tx
        .update(starsOrders)
        .set({ status: 'requires_review', updatedAt: new Date() })
        .where(eq(starsOrders.id, order.id));
    }
    await this.recordEventTx(tx, order.id, paymentId, 'requires_review', { reason, ...payload });
  }

  private async refundTelegramCharge(telegramUserId: number, chargeId: string) {
    try {
      await this.telegram.refundStarPayment(telegramUserId, chargeId);
    } catch (error) {
      if (isTelegramAlreadyRefunded(error)) return;
      throw new ApiException(502, 'HTTP_ERROR', 'Telegram не выполнил возврат Stars.', {
        charge_id: chargeId,
        message: error instanceof Error ? error.message : 'refund_failed',
      });
    }
  }

  private async loadRefundPolicy() {
    const [row] = await this.db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'spk.refund_policy'))
      .limit(1);
    const value = (row?.value ?? {}) as { allow_negative_balance?: unknown; on_spent?: unknown };
    return {
      allow_negative_balance: value.allow_negative_balance === true,
      on_spent: typeof value.on_spent === 'string' ? value.on_spent : 'requires_review',
    };
  }

  private async resolveTicketLinks(userId: string, orderRef?: string) {
    if (!orderRef) {
      const [latest] = await this.db
        .select()
        .from(starsOrders)
        .where(eq(starsOrders.userId, userId))
        .orderBy(desc(starsOrders.createdAt))
        .limit(1);
      if (!latest) return { orderId: null, paymentId: null };
      const [payment] = await this.db
        .select()
        .from(starPayments)
        .where(eq(starPayments.orderId, latest.id))
        .limit(1);
      return { orderId: latest.id, paymentId: payment?.id ?? null };
    }

    if (UUID_RE.test(orderRef)) {
      const [order] = await this.db
        .select()
        .from(starsOrders)
        .where(and(eq(starsOrders.id, orderRef), eq(starsOrders.userId, userId)))
        .limit(1);
      if (order) {
        const [payment] = await this.db
          .select()
          .from(starPayments)
          .where(eq(starPayments.orderId, order.id))
          .limit(1);
        return { orderId: order.id, paymentId: payment?.id ?? null };
      }
    }

    const [payment] = await this.db
      .select()
      .from(starPayments)
      .where(and(eq(starPayments.telegramPaymentChargeId, orderRef), eq(starPayments.userId, userId)))
      .limit(1);
    if (payment) {
      return { orderId: payment.orderId, paymentId: payment.id };
    }

    return { orderId: null, paymentId: null };
  }

  private toOrderDto(order: StarsOrderRow) {
    return {
      id: order.id,
      package_id: order.packageId,
      spk_amount: order.spkAmountSnapshot,
      stars_price: order.starsPriceSnapshot,
      currency: 'XTR' as const,
      status: order.status,
      invoice_payload: order.invoicePayload,
      invoice_url: order.invoiceUrl,
      expires_at: order.expiresAt.toISOString(),
      paid_at: order.paidAt ? order.paidAt.toISOString() : null,
      created_at: order.createdAt.toISOString(),
    };
  }

  private async recordEvent(
    orderId: string | null,
    paymentId: string | null,
    eventType: string,
    payload: Record<string, unknown>,
  ) {
    await this.db.insert(paymentEvents).values({
      orderId,
      paymentId,
      eventType,
      payload,
    });
  }

  private async recordEventTx(
    tx: DbTransaction,
    orderId: string | null,
    paymentId: string | null,
    eventType: string,
    payload: Record<string, unknown>,
  ) {
    await tx.insert(paymentEvents).values({
      orderId,
      paymentId,
      eventType,
      payload,
    });
  }

  private isUniqueViolation(error: unknown): boolean {
    let current: unknown = error;
    while (current && typeof current === 'object') {
      if ('code' in current && (current as { code?: string }).code === '23505') {
        return true;
      }
      current = 'cause' in current ? (current as { cause?: unknown }).cause : null;
    }
    return false;
  }
}
