import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';
import { eq, like } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { ApiException } from '../common/api';
import { createDb, type Database } from '../db/client';
import { seedPlatform } from '../db/seed';
import {
  ledgerTransactions,
  platformSettings,
  spkPackages,
  spkWallets,
  starPayments,
  starsOrders,
  tickets,
  users as usersTable,
} from '../db/schema';
import { SpkLedgerService } from '../spk/ledger.service';
import { UsersService } from '../users/users.service';
import { StarsReconcileService } from './stars-reconcile.service';
import { StarsService } from './stars.service';
import type { TelegramStarsClient, TelegramStarTransaction } from './telegram-stars.client';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

const hasDb = Boolean(process.env.DATABASE_URL);

class FakeTelegramStarsClient implements TelegramStarsClient {
  refunds: Array<{ userId: number; chargeId: string }> = [];
  transactions: TelegramStarTransaction[] = [];
  failNextInvoice = false;
  failNextRefund = false;
  failRefundChargeId: string | null = null;

  async createInvoiceLink(input: { payload: string; starsAmount: number }) {
    if (this.failNextInvoice) {
      this.failNextInvoice = false;
      throw new Error('invoice failed');
    }
    return `https://t.me/invoice/test/${input.payload}?amount=${input.starsAmount}`;
  }

  async refundStarPayment(telegramUserId: number, telegramPaymentChargeId: string) {
    if (this.failNextRefund) {
      this.failNextRefund = false;
      throw new Error('telegram refund failed');
    }
    if (this.failRefundChargeId && this.failRefundChargeId === telegramPaymentChargeId) {
      this.failRefundChargeId = null;
      throw new Error('telegram refund failed');
    }
    this.refunds.push({ userId: telegramUserId, chargeId: telegramPaymentChargeId });
  }

  async getStarTransactions(offset = 0, limit = 100) {
    return this.transactions.slice(offset, offset + limit);
  }
}

describe('Telegram Stars payments', { skip: !hasDb }, () => {
  let db: Database;
  let sql: ReturnType<typeof createDb>['sql'];
  let users: UsersService;
  let ledger: SpkLedgerService;
  let telegram: FakeTelegramStarsClient;
  let stars: StarsService;
  let reconcile: StarsReconcileService;

  before(async () => {
    const created = createDb();
    db = created.db;
    sql = created.sql;
    await migrate(db, { migrationsFolder: path.resolve(__dirname, '../../drizzle') });
    await seedPlatform(db);
    await db
      .insert(platformSettings)
      .values({ key: 'stars.reconcile_tx_offset', value: 0 })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: 0, updatedAt: new Date() },
      });
    users = new UsersService(db);
    ledger = new SpkLedgerService(db);
    telegram = new FakeTelegramStarsClient();
    stars = new StarsService(db, ledger, users, telegram);
    reconcile = new StarsReconcileService(db, stars, telegram);
  });

  after(async () => {
    await db
      .update(spkPackages)
      .set({ status: 'archived', updatedAt: new Date() })
      .where(like(spkPackages.sku, 'snap-%'));
    await sql.end({ timeout: 5 });
  });

  async function createUser() {
    return users.upsertFromTelegram({
      id: 8_000_000_000 + randomInt(1, 1_000_000_000),
      first_name: 'Тестер Stars',
    });
  }

  async function starterPackage() {
    const [pack] = await db.select().from(spkPackages).where(eq(spkPackages.sku, 'starter')).limit(1);
    assert.ok(pack);
    return pack;
  }

  async function wallet(userId: string) {
    const [row] = await db.select().from(spkWallets).where(eq(spkWallets.userId, userId)).limit(1);
    return row?.balance ?? 0;
  }

  it('snapshots package prices and does not credit SPK when the invoice is created', async () => {
    const user = await createUser();
    const sku = `snap-${randomUUID()}`;
    const [pack] = await db
      .insert(spkPackages)
      .values({
        sku,
        title: 'Снимок',
        description: 'Тестовый пакет снимка цены',
        spkAmount: 100,
        starsPrice: 50,
        status: 'published',
        sortOrder: 999,
      })
      .returning();
    assert.ok(pack);

    const order = await stars.createOrder(user.id, pack.id);

    assert.equal(order.status, 'created');
    assert.equal(order.spk_amount, 100);
    assert.equal(order.stars_price, 50);
    assert.equal(order.currency, 'XTR');
    assert.ok(order.invoice_url);
    assert.equal(await wallet(user.id), 0);

    await db.update(spkPackages).set({ starsPrice: 999, spkAmount: 1 }).where(eq(spkPackages.id, pack.id));
    const stored = await stars.getOrder(user.id, order.id);
    assert.equal(stored.stars_price, 50);
    assert.equal(stored.spk_amount, 100);

    await db
      .update(spkPackages)
      .set({ status: 'archived', updatedAt: new Date() })
      .where(eq(spkPackages.id, pack.id));
  });

  it('accepts pre_checkout without crediting SPK', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);

    const decision = await stars.handlePreCheckout({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
    });
    assert.equal(decision.ok, true);
    assert.equal((await stars.getOrder(user.id, order.id)).status, 'pending');
    assert.equal(await wallet(user.id), 0);
  });

  it('credits SPK once on successful_payment and ignores duplicate webhooks', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    const chargeId = `charge-${randomUUID()}`;

    const first = await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: chargeId,
    });
    const second = await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: chargeId,
    });

    assert.equal(first.credited, true);
    assert.equal(second.replayed, true);
    assert.equal(await wallet(user.id), pack.spkAmount);
    assert.equal((await stars.getOrder(user.id, order.id)).status, 'paid');

    const payments = await db.select().from(starPayments).where(eq(starPayments.orderId, order.id));
    assert.equal(payments.length, 1);
  });

  it('cancels an unpaid order without crediting SPARK', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);

    const cancelled = await stars.cancelOrder(user.id, order.id);
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(await wallet(user.id), 0);

    const replay = await stars.cancelOrder(user.id, order.id);
    assert.equal(replay.status, 'cancelled');
    assert.equal(await wallet(user.id), 0);
  });

  it('credits a late payment after the order was cancelled', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    await stars.cancelOrder(user.id, order.id);

    const result = await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: `charge-${randomUUID()}`,
    });

    assert.equal(result.credited, true);
    assert.equal((await stars.getOrder(user.id, order.id)).status, 'paid');
    assert.equal(await wallet(user.id), pack.spkAmount);
  });

  it('rejects a wrong Stars amount and does not credit', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);

    const result = await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price + 1,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: `charge-${randomUUID()}`,
    });

    assert.equal(result.status, 'requires_review');
    assert.equal(result.credited, false);
    assert.equal(await wallet(user.id), 0);
  });

  it('records an unknown order without crediting anyone', async () => {
    const user = await createUser();
    const result = await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: 50,
      invoicePayload: randomUUID(),
      telegramPaymentChargeId: `charge-${randomUUID()}`,
    });
    assert.equal(result.status, 'unknown_order');
    assert.equal(await wallet(user.id), 0);
  });

  it('does not credit twice when two charges arrive for one order', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);

    await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: `charge-${randomUUID()}`,
    });
    const second = await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: `charge-${randomUUID()}`,
    });

    assert.equal(second.status, 'requires_review');
    assert.equal(await wallet(user.id), pack.spkAmount);
    const payments = await db.select().from(starPayments).where(eq(starPayments.orderId, order.id));
    assert.equal(payments.length, 2);
  });

  it('credits a late payment after the order expired', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    await db
      .update(starsOrders)
      .set({ status: 'expired', expiresAt: new Date(Date.now() - 1000) })
      .where(eq(starsOrders.id, order.id));

    const result = await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: `charge-${randomUUID()}`,
    });

    assert.equal(result.credited, true);
    assert.equal((await stars.getOrder(user.id, order.id)).status, 'paid');
    assert.equal(await wallet(user.id), pack.spkAmount);
  });

  it('refunds a paid order once and restores the Telegram charge', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    const chargeId = `charge-${randomUUID()}`;
    await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: chargeId,
    });

    const first = await stars.refundOrder(order.id, { reason: 'тестовый возврат', actor: 'finance_admin' });
    const second = await stars.refundOrder(order.id, { reason: 'тестовый возврат', actor: 'finance_admin' });

    assert.equal(first.order.status, 'refunded');
    assert.equal(second.replayed, true);
    assert.equal(await wallet(user.id), 0);
    assert.equal(telegram.refunds.filter((row) => row.chargeId === chargeId).length, 1);
  });

  it('does not silently refund when SPARK were already spent', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: `charge-${randomUUID()}`,
    });

    await db.transaction((tx) =>
      ledger.debit(tx, {
        userId: user.id,
        amount: pack.spkAmount,
        entryType: 'cosmetic_purchase',
        businessRef: `test-spend:${user.id}`,
        referenceType: 'test',
      }),
    );

    const refundsBefore = telegram.refunds.length;
    const result = await stars.refundOrder(order.id, { reason: 'потрачено', actor: 'super_admin' });
    assert.equal(result.requires_review, true);
    assert.equal(result.order.status, 'requires_review');
    assert.equal(await wallet(user.id), 0);
    assert.equal(telegram.refunds.length, refundsBefore);
  });

  it('retries credit after a DB error following payment', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    const chargeId = `charge-${randomUUID()}`;

    let failOnce = true;
    const flakyLedger = {
      credit: async (...args: Parameters<SpkLedgerService['credit']>) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('simulated db error after payment');
        }
        return ledger.credit(...args);
      },
      debit: ledger.debit.bind(ledger),
      lockWallet: ledger.lockWallet.bind(ledger),
    } as SpkLedgerService;

    const flakyStars = new StarsService(db, flakyLedger, users, telegram);
    await assert.rejects(() =>
      flakyStars.applySuccessfulPayment({
        telegramUserId: user.telegramId,
        currency: 'XTR',
        totalAmount: order.stars_price,
        invoicePayload: order.invoice_payload,
        telegramPaymentChargeId: chargeId,
      }),
    );
    assert.equal(await wallet(user.id), 0);

    const recovered = await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: chargeId,
    });
    assert.equal(recovered.credited, true);
    assert.equal(await wallet(user.id), pack.spkAmount);
  });

  it('creates a paysupport ticket linked to the latest order', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    const ticket = await stars.createPaysupportTicket({
      telegramUserId: user.telegramId,
      firstName: user.firstName,
      message: '/paysupport',
      orderRef: order.id,
    });

    assert.equal(ticket.order_id, order.id);
    const [row] = await db.select().from(tickets).where(eq(tickets.id, ticket.ticket_id)).limit(1);
    assert.equal(row?.userId, user.id);
    assert.equal(row?.orderId, order.id);
  });

  it('reconcile expires unpaid orders and recovers missing Telegram charges', async () => {
    await db
      .insert(platformSettings)
      .values({ key: 'stars.reconcile_tx_offset', value: 0 })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: 0, updatedAt: new Date() },
      });
    const user = await createUser();
    const pack = await starterPackage();
    const stale = await stars.createOrder(user.id, pack.id);
    await db
      .update(starsOrders)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(starsOrders.id, stale.id));

    const recoverable = await stars.createOrder(user.id, pack.id);
    const chargeId = `charge-${randomUUID()}`;
    telegram.transactions = [
      {
        id: chargeId,
        amount: recoverable.stars_price,
        date: Math.floor(Date.now() / 1000),
        invoicePayload: recoverable.invoice_payload,
        telegramUserId: user.telegramId,
        incoming: true,
        refund: false,
      },
    ];

    const summary = await reconcile.run();
    assert.equal(summary.expired >= 1, true);
    assert.equal((await stars.getOrder(user.id, stale.id)).status, 'expired');
    assert.equal((await stars.getOrder(user.id, recoverable.id)).status, 'paid');
    assert.equal(await wallet(user.id), pack.spkAmount);

    const [credit] = await db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.businessRef, stars.purchaseBusinessRef(recoverable.id)))
      .limit(1);
    assert.ok(credit);
  });

  it('rejects checkout for another Telegram user', async () => {
    const user = await createUser();
    const other = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    const decision = await stars.handlePreCheckout({
      telegramUserId: other.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
    });
    assert.equal(decision.ok, false);
    assert.equal(await wallet(user.id), 0);
  });

  it('credits a valid payment after an earlier mismatched charge', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);

    const mismatch = await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price + 7,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: `charge-${randomUUID()}`,
    });
    assert.equal(mismatch.status, 'requires_review');
    assert.equal(await wallet(user.id), 0);

    const valid = await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: `charge-${randomUUID()}`,
    });
    assert.equal(valid.credited, true);
    assert.equal((await stars.getOrder(user.id, order.id)).status, 'paid');
    assert.equal(await wallet(user.id), pack.spkAmount);
  });

  it('holds SPK before Telegram refund and restores them if Telegram fails', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: `charge-${randomUUID()}`,
    });

    telegram.failNextRefund = true;
    await assert.rejects(() => stars.refundOrder(order.id, { reason: 'сбой Telegram', actor: 'finance_admin' }));
    assert.equal(await wallet(user.id), pack.spkAmount);
    assert.equal((await stars.getOrder(user.id, order.id)).status, 'requires_review');

    const retried = await stars.refundOrder(order.id, { reason: 'повтор Telegram', actor: 'finance_admin' });
    assert.equal(retried.order.status, 'refunded');
    assert.equal(await wallet(user.id), 0);
  });

  it('keeps the SPK hold if Telegram refunded only part of the charges', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    const firstCharge = `charge-${randomUUID()}`;
    const secondCharge = `charge-${randomUUID()}`;

    await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price + 3,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: firstCharge,
    });
    await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: secondCharge,
    });

    telegram.failRefundChargeId = secondCharge;
    await assert.rejects(() => stars.refundOrder(order.id, { reason: 'частичный Telegram', actor: 'finance_admin' }));
    assert.equal(await wallet(user.id), 0);
    assert.equal((await stars.getOrder(user.id, order.id)).status, 'requires_review');

    const retried = await stars.refundOrder(order.id, { reason: 'частичный повтор', actor: 'finance_admin' });
    assert.equal(retried.order.status, 'refunded');
    assert.equal(await wallet(user.id), 0);
    assert.equal(telegram.refunds.filter((row) => row.chargeId === firstCharge).length, 1);
    assert.equal(telegram.refunds.filter((row) => row.chargeId === secondCharge).length, 1);
  });

  it('finishes refund status if SPK were already reversed', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    await stars.applySuccessfulPayment({
      telegramUserId: user.telegramId,
      currency: 'XTR',
      totalAmount: order.stars_price,
      invoicePayload: order.invoice_payload,
      telegramPaymentChargeId: `charge-${randomUUID()}`,
    });
    await stars.refundOrder(order.id, { reason: 'первый', actor: 'super_admin' });
    await db.update(starsOrders).set({ status: 'paid' }).where(eq(starsOrders.id, order.id));

    const replay = await stars.refundOrder(order.id, { reason: 'повтор', actor: 'super_admin' });
    assert.equal(replay.order.status, 'refunded');
    assert.equal(await wallet(user.id), 0);
  });

  it('does not wipe profile fields when paysupport omits them', async () => {
    const user = await users.upsertFromTelegram({
      id: 8_100_000_000 + randomInt(1, 1_000_000),
      first_name: 'Фото',
      last_name: 'Сохранённый',
      username: 'keep_photo',
      photo_url: 'https://example.com/a.png',
      is_premium: true,
    });

    await stars.createPaysupportTicket({
      telegramUserId: user.telegramId,
      firstName: 'Фото',
      message: '/paysupport',
    });

    const [row] = await db.select().from(usersTable).where(eq(usersTable.id, user.id)).limit(1);
    assert.equal(row?.photoUrl, 'https://example.com/a.png');
    assert.equal(row?.lastName, 'Сохранённый');
    assert.equal(row?.isPremium, true);
    assert.equal(row?.username, 'keep_photo');
  });

  it('recovers a missing invoice url on order read', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    await db.update(starsOrders).set({ invoiceUrl: null }).where(eq(starsOrders.id, order.id));

    const restored = await stars.getOrder(user.id, order.id);
    assert.ok(restored.invoice_url);
  });

  it('reconcile paginates beyond the first 100 Telegram transactions', async () => {
    await db
      .insert(platformSettings)
      .values({ key: 'stars.reconcile_tx_offset', value: 0 })
      .onConflictDoUpdate({
        target: platformSettings.key,
        set: { value: 0, updatedAt: new Date() },
      });
    const user = await createUser();
    const pack = await starterPackage();
    const order = await stars.createOrder(user.id, pack.id);
    telegram.transactions = Array.from({ length: 100 }, (_, index) => ({
      id: `old-${index}-${randomUUID()}`,
      amount: 1,
      date: index,
      invoicePayload: randomUUID(),
      telegramUserId: user.telegramId,
      incoming: true,
      refund: false,
    }));
    telegram.transactions.push({
      id: `charge-${randomUUID()}`,
      amount: order.stars_price,
      date: 101,
      invoicePayload: order.invoice_payload,
      telegramUserId: user.telegramId,
      incoming: true,
      refund: false,
    });

    await reconcile.run();
    assert.equal((await stars.getOrder(user.id, order.id)).status, 'paid');
    assert.equal(await wallet(user.id), pack.spkAmount);
  });

  it('marks invoice creation failure without crediting', async () => {
    const user = await createUser();
    const pack = await starterPackage();
    telegram.failNextInvoice = true;
    await assert.rejects(
      () => stars.createOrder(user.id, pack.id),
      (error: unknown) => error instanceof ApiException && error.status === 502,
    );
    assert.equal(await wallet(user.id), 0);
  });
});
