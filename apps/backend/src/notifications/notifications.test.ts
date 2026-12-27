import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { signTelegramInitData } from '../auth/telegram-init-data';
import { ApiExceptionFilter } from '../common/http-exception.filter';
import { requestIdMiddleware } from '../common/request-id.middleware';
import { createDb, type Database } from '../db/client';
import { notificationOutbox, notifications, spkPackages } from '../db/schema';
import { seedPlatform } from '../db/seed';
import { HttpTelegramStarsClient } from '../stars/telegram-stars.client';
import type { TelegramInvoiceInput, TelegramStarTransaction } from '../stars/telegram-stars.client';
import { NotificationsService } from './notifications.service';
import { NotificationOutboxService } from './outbox.service';
import { classifyTelegramDmFailure, sharedFakeTelegramDmClient } from './telegram-dm.client';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

process.env.STARS_RECONCILE_ENABLED = '0';
process.env.TON_WORKERS_ENABLED = '0';
process.env.DUEL_WORKERS_ENABLED = '0';
process.env.GAME_WORKERS_ENABLED = '0';
process.env.GIFT_WORKERS_ENABLED = '0';
process.env.NOTIFICATION_WORKERS_ENABLED = '0';
process.env.NOTIFICATION_FAKE_DM = '1';

const BOT_TOKEN = process.env.BOT_TOKEN?.trim() || '';
const INTERNAL_TOKEN = process.env.INTERNAL_API_TOKEN?.trim() || '';
const hasDb = Boolean(process.env.DATABASE_URL);
const canRun = hasDb && Boolean(BOT_TOKEN) && Boolean(INTERNAL_TOKEN);

class FakeTelegramStarsClient {
  async createInvoiceLink(input: TelegramInvoiceInput) {
    return `https://t.me/invoice/notify/${input.payload}?amount=${input.starsAmount}`;
  }
  async refundStarPayment() {}
  async getStarTransactions(_offset = 0, _limit = 100): Promise<TelegramStarTransaction[]> {
    return [];
  }
}

interface ApiOk<T> {
  data: T;
  meta: Record<string, unknown>;
}

describe('telegram dm failure classification', () => {
  it('retries chat not found and blocks a real bot ban', () => {
    assert.equal(classifyTelegramDmFailure(400, 'Bad Request: chat not found'), 'retry');
    assert.equal(classifyTelegramDmFailure(403, "Forbidden: bot can't initiate conversation with a user"), 'retry');
    assert.equal(classifyTelegramDmFailure(403, 'Forbidden: bot was blocked by the user'), 'blocked');
    assert.equal(classifyTelegramDmFailure(403, 'Forbidden: user is deactivated'), 'blocked');
  });
});

describe('notifications and outbox', { skip: !canRun }, () => {
  let db: Database;
  let sql: ReturnType<typeof createDb>['sql'];
  let app: INestApplication;
  let baseUrl: string;

  before(async () => {
    const telegram = new FakeTelegramStarsClient();
    HttpTelegramStarsClient.prototype.createInvoiceLink = telegram.createInvoiceLink.bind(telegram);
    HttpTelegramStarsClient.prototype.refundStarPayment = telegram.refundStarPayment.bind(telegram);
    HttpTelegramStarsClient.prototype.getStarTransactions = telegram.getStarTransactions.bind(telegram);

    const created = createDb();
    db = created.db;
    sql = created.sql;
    await migrate(db, { migrationsFolder: path.resolve(__dirname, '../../drizzle') });
    await seedPlatform(db);

    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('v1');
    app.use(requestIdMiddleware);
    app.useGlobalFilters(new ApiExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.listen(0);
    const address = app.getHttpServer().address();
    const port = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await app.close();
    await sql.end({ timeout: 5 });
  });

  it('lists server notifications and marks them read', async () => {
    const user = await authUser('Notify');
    const service = app.get(NotificationsService);
    await db.transaction(async (tx) => {
      await service.enqueue(tx, {
        userId: user.userId,
        kind: 'wallet',
        title: 'Пополнение TON зачислено',
        preview: '1.00 TON доступны на балансе',
        body: 'Индексатор подтвердил депозит.',
        businessRef: `notify:test:${randomUUID()}`,
        deepLink: { type: 'wallet' },
      });
    });

    const listed = await jsonGet<Array<{ id: string; read: boolean; title: string }>>(
      user.token,
      '/v1/notifications',
    );
    assert.equal(listed.length >= 1, true);
    assert.equal(listed[0]?.read, false);

    const read = await jsonPost<{ id: string; read: boolean }>(user.token, `/v1/notifications/${listed[0]!.id}/read`, {});
    assert.equal(read.read, true);
  });

  it('sends outbox DMs, retries temporary errors and stops on bot block', async () => {
    const user = await authUser('Outbox');
    const blocked = await authUser('Blocked');
    const service = app.get(NotificationsService);
    const outbox = app.get(NotificationOutboxService);

    await db.transaction(async (tx) => {
      await service.enqueue(tx, {
        userId: user.userId,
        kind: 'system',
        title: 'SPARK начислены',
        preview: '100 SPARK',
        body: 'Оплата Stars подтверждена сервером.',
        businessRef: `notify:outbox:${randomUUID()}`,
        deepLink: { type: 'spark' },
      });
    });

    sharedFakeTelegramDmClient.failNext = 1;
    const retry = await outbox.drain();
    assert.equal(retry.retried >= 1, true);

    await db
      .update(notificationOutbox)
      .set({ nextAttemptAt: new Date(Date.now() - 1000), status: 'pending' })
      .where(eq(notificationOutbox.userId, user.userId));

    const sentBefore = sharedFakeTelegramDmClient.sent.length;
    const delivered = await outbox.drain();
    assert.equal(delivered.sent >= 1, true);
    assert.equal(sharedFakeTelegramDmClient.sent.length > sentBefore, true);
    assert.equal(
      sharedFakeTelegramDmClient.sent.some((row) => row.text.includes('SPARK начислены')),
      true,
    );

    const blockedAuth = blocked;
    await db.transaction(async (tx) => {
      await service.enqueue(tx, {
        userId: blockedAuth.userId,
        kind: 'game',
        title: 'Дуэль: выплата',
        preview: '2.88 TON',
        body: 'Сервер рассчитал исход.',
        businessRef: `notify:blocked:${randomUUID()}`,
        deepLink: { type: 'game', game: 'duel' },
      });
    });
    const [blockedUser] = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.userId, blockedAuth.userId));
    assert.ok(blockedUser);
    sharedFakeTelegramDmClient.blockedIds.add(blockedUser.telegramId);
    const blockedResult = await outbox.drain();
    assert.equal(blockedResult.blocked >= 1, true);
    const [blockedRow] = await db
      .select()
      .from(notificationOutbox)
      .where(eq(notificationOutbox.id, blockedUser.id));
    assert.equal(blockedRow?.status, 'blocked');
  });

  it('retries chat not found and reclaims previously blocked missing chats', async () => {
    const user = await authUser('MissingChat');
    const service = app.get(NotificationsService);
    const outbox = app.get(NotificationOutboxService);

    await db.transaction(async (tx) => {
      await service.enqueue(tx, {
        userId: user.userId,
        kind: 'wallet',
        title: 'Пополнение TON зачислено',
        preview: '1.00 TON',
        body: 'Индексатор подтвердил депозит.',
        businessRef: `notify:missing:${randomUUID()}`,
        deepLink: { type: 'wallet' },
      });
    });
    const [row] = await db.select().from(notificationOutbox).where(eq(notificationOutbox.userId, user.userId));
    assert.ok(row);
    sharedFakeTelegramDmClient.missingChatIds.add(row.telegramId);

    const retry = await outbox.drain();
    assert.equal(retry.retried >= 1, true);
    const [afterRetry] = await db.select().from(notificationOutbox).where(eq(notificationOutbox.id, row.id));
    assert.equal(afterRetry?.status, 'pending');

    await db
      .update(notificationOutbox)
      .set({
        status: 'blocked',
        lastError: 'Bad Request: chat not found',
        nextAttemptAt: new Date(Date.now() - 1000),
      })
      .where(eq(notificationOutbox.id, row.id));
    sharedFakeTelegramDmClient.missingChatIds.delete(row.telegramId);

    let sent = false;
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await outbox.drain(100);
      const [afterSend] = await db.select().from(notificationOutbox).where(eq(notificationOutbox.id, row.id));
      if (afterSend?.status === 'sent') {
        sent = true;
        break;
      }
    }
    assert.equal(sent, true);
  });

  it('writes a SPARK notification only after successful Stars payment', async () => {
    const user = await authUser('StarsPay');
    const [pack] = await db.select().from(spkPackages).where(eq(spkPackages.sku, 'starter')).limit(1);
    assert.ok(pack);
    const order = await jsonPost<{
      id: string;
      invoice_payload: string;
      stars_price: number;
      spk_amount: number;
    }>(user.token, '/v1/stars/orders', { package_id: pack.id });

    const before = await jsonGet<Array<{ title: string }>>(user.token, '/v1/notifications');
    assert.equal(
      before.some((row) => row.title === 'SPARK начислены'),
      false,
    );

    const paid = await fetch(`${baseUrl}/v1/internal/stars/successful-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_TOKEN,
      },
      body: JSON.stringify({
        telegram_user_id: user.telegramId,
        currency: 'XTR',
        total_amount: order.stars_price,
        invoice_payload: order.invoice_payload,
        telegram_payment_charge_id: `notify-${randomUUID()}`,
      }),
    });
    assert.equal(paid.status, 200);

    const afterPay = await jsonGet<Array<{ title: string }>>(user.token, '/v1/notifications');
    assert.equal(
      afterPay.some((row) => row.title === 'SPARK начислены'),
      true,
    );

    const replay = await fetch(`${baseUrl}/v1/internal/stars/successful-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_TOKEN,
      },
      body: JSON.stringify({
        telegram_user_id: user.telegramId,
        currency: 'XTR',
        total_amount: order.stars_price,
        invoice_payload: order.invoice_payload,
        telegram_payment_charge_id: `notify-${randomUUID()}`,
      }),
    });
    const replayBody = (await replay.json()) as ApiOk<{ replayed?: boolean; credited?: boolean }>;
    const afterReplay = await db.select().from(notifications).where(eq(notifications.userId, user.userId));
    const sparkNotes = afterReplay.filter((row) => row.businessRef === `notify:stars:paid:${order.id}`);
    assert.equal(sparkNotes.length, 1);
    assert.equal(replay.ok || replayBody.data?.credited === false || replayBody.data?.replayed === true, true);
  });

  async function authUser(firstName: string) {
    const telegramId = 8_300_000_000 + randomInt(1, 1_000_000_000);
    const initData = signTelegramInitData(
      {
        auth_date: String(Math.floor(Date.now() / 1000)),
        user: JSON.stringify({
          id: telegramId,
          first_name: firstName,
          username: `notify_${telegramId}`,
        }),
      },
      BOT_TOKEN,
    );
    const response = await fetch(`${baseUrl}/v1/auth/telegram`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData }),
    });
    assert.equal(response.ok, true, `auth -> ${response.status}`);
    const body = (await response.json()) as ApiOk<{ token: string; user_id: string }>;
    return { token: body.data.token, userId: body.data.user_id, telegramId };
  }

  async function jsonGet<T>(token: string, pathName: string): Promise<T> {
    const response = await fetch(`${baseUrl}${pathName}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = (await response.json()) as ApiOk<T> & { error?: { message: string } };
    assert.equal(response.status, 200, body.error?.message || pathName);
    return body.data;
  }

  async function jsonPost<T>(token: string, pathName: string, payload: unknown): Promise<T> {
    const response = await fetch(`${baseUrl}${pathName}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(),
      },
      body: JSON.stringify(payload),
    });
    const body = (await response.json()) as ApiOk<T> & { error?: { message: string } };
    assert.equal(response.status, 200, body.error?.message || `${pathName} ${JSON.stringify(body)}`);
    return body.data;
  }
});
