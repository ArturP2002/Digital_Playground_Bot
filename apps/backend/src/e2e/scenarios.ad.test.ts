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
import { generateTotp, hashPassword } from '../admin/admin-crypto';
import { ApiExceptionFilter } from '../common/http-exception.filter';
import { requestIdMiddleware } from '../common/request-id.middleware';
import { createDb, type Database } from '../db/client';
import { seedPlatform } from '../db/seed';
import { adminRoles, adminUserRoles, adminUsers, cosmetics, spkPackages } from '../db/schema';
import { signTelegramInitData } from '../auth/telegram-init-data';
import { HttpTelegramStarsClient } from '../stars/telegram-stars.client';
import type { TelegramInvoiceInput, TelegramStarTransaction } from '../stars/telegram-stars.client';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

process.env.ADMIN_TOTP_KEY = process.env.ADMIN_TOTP_KEY || 'test-admin-totp-key';
process.env.ADMIN_CHALLENGE_SECRET = process.env.ADMIN_CHALLENGE_SECRET || 'test-admin-challenge';
process.env.STARS_RECONCILE_ENABLED = '0';

const BOT_TOKEN = process.env.BOT_TOKEN?.trim() || '';
const INTERNAL_TOKEN = process.env.INTERNAL_API_TOKEN?.trim() || '';
const hasDb = Boolean(process.env.DATABASE_URL);
const canRun = hasDb && Boolean(BOT_TOKEN) && Boolean(INTERNAL_TOKEN);
const ADMIN_PASSWORD = 'PlaygroundAdmin!2026';
const ADMIN_EMAIL = 'e2e-super@test.local';

class FakeTelegramStarsClient {
  refunds: Array<{ userId: number; chargeId: string }> = [];

  async createInvoiceLink(input: TelegramInvoiceInput) {
    return `https://t.me/invoice/e2e/${input.payload}?amount=${input.starsAmount}`;
  }

  async refundStarPayment(telegramUserId: number, telegramPaymentChargeId: string) {
    this.refunds.push({ userId: telegramUserId, chargeId: telegramPaymentChargeId });
  }

  async getStarTransactions(_offset = 0, _limit = 100): Promise<TelegramStarTransaction[]> {
    return [];
  }
}

interface ApiOk<T> {
  data: T;
  meta: Record<string, unknown>;
  request_id: string;
}

interface ApiErr {
  error: { code: string; message: string };
  request_id: string;
}

describe('E2E scenarios A-D', { skip: !canRun }, () => {
  let db: Database;
  let sql: ReturnType<typeof createDb>['sql'];
  let app: INestApplication;
  let baseUrl: string;
  let telegram: FakeTelegramStarsClient;
  let adminToken: string;
  const createdPackageIds: string[] = [];
  const createdCosmeticIds: string[] = [];

  before(async () => {
    telegram = new FakeTelegramStarsClient();
    HttpTelegramStarsClient.prototype.createInvoiceLink = telegram.createInvoiceLink.bind(telegram);
    HttpTelegramStarsClient.prototype.refundStarPayment = telegram.refundStarPayment.bind(telegram);
    HttpTelegramStarsClient.prototype.getStarTransactions = telegram.getStarTransactions.bind(telegram);

    const created = createDb();
    db = created.db;
    sql = created.sql;
    await migrate(db, { migrationsFolder: path.resolve(__dirname, '../../drizzle') });
    await seedPlatform(db);
    await ensureSuperAdmin();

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
    adminToken = await loginSuperAdmin();
  });

  after(async () => {
    for (const id of createdPackageIds) {
      await db.update(spkPackages).set({ status: 'archived', updatedAt: new Date() }).where(eq(spkPackages.id, id));
    }
    for (const id of createdCosmeticIds) {
      await db.update(cosmetics).set({ status: 'archived', updatedAt: new Date() }).where(eq(cosmetics.id, id));
    }
    await app.close();
    await sql.end({ timeout: 5 });
  });

  it('A: Stars package purchase credits wallet and appears in admin', async () => {
    const user = await authUser();
    const pack = await starterPackage(user.token);
    const before = await wallet(user.token);
    assert.equal(before, 0);

    const order = await createOrder(user.token, pack.id);
    assert.equal(order.status, 'created');
    assert.equal(order.spk_amount, pack.spk_amount);
    assert.equal(order.stars_price, pack.stars_price);
    assert.equal(order.currency, 'XTR');
    assert.ok(order.invoice_url);
    assert.equal(await wallet(user.token), 0);

    const checkout = await internalPost<{ ok: boolean }>('/v1/internal/stars/pre-checkout', {
      telegram_user_id: user.telegramId,
      currency: 'XTR',
      total_amount: order.stars_price,
      invoice_payload: order.invoice_payload,
    });
    assert.equal(checkout.ok, true);
    assert.equal((await getOrder(user.token, order.id)).status, 'pending');
    assert.equal(await wallet(user.token), 0);

    const chargeId = `e2e-a-${randomUUID()}`;
    const paid = await pay(user.telegramId, order, chargeId);
    assert.equal(paid.credited, true);
    assert.equal(paid.replayed, false);

    assert.equal(await wallet(user.token), pack.spk_amount);
    const me = await jsonGet<{ wallet: { spk_balance: number } }>(user.token, '/v1/me');
    assert.equal(me.wallet.spk_balance, pack.spk_amount);
    assert.equal((await getOrder(user.token, order.id)).status, 'paid');

    const adminOrder = await adminGet<{ id: string; status: string; user_id: string }>(`/v1/admin/stars/orders/${order.id}`);
    assert.equal(adminOrder.status, 'paid');
    assert.equal(adminOrder.user_id, user.userId);

    const history = await jsonGet<Array<{ operation_type: string; amount: number }>>(
      user.token,
      '/v1/spk/transactions?type=purchase_credit',
    );
    assert.equal(history.some((row) => row.operation_type === 'purchase_credit' && row.amount === pack.spk_amount), true);
  });

  it('B: cosmetic purchase, inventory, equipment and isolation', async () => {
    const user = await authUser();
    const other = await authUser();
    await buyStarter(user);

    const catalog = await jsonGet<Array<{ id: string; slug: string; price_spk: number }>>(user.token, '/v1/cosmetics');
    const frame = catalog.find((item) => item.slug === 'cyan-frame');
    assert.ok(frame);

    const before = await wallet(user.token);
    assert.equal(before >= frame.price_spk, false);

    const denied = await raw(user.token, 'POST', `/v1/cosmetics/${frame.id}/purchase`, {}, `idem-low-${user.userId}`);
    assert.equal(denied.status, 422);
    assert.equal((denied.body as ApiErr).error.code, 'INSUFFICIENT_SPK');

    await adminCredit(user.userId, 300);
    const purchased = await jsonPost<{ balance: number; item: { slug: string } }>(
      user.token,
      `/v1/cosmetics/${frame.id}/purchase`,
      {},
      `idem-buy-${user.userId}`,
    );
    assert.equal(purchased.item.slug, 'cyan-frame');
    assert.equal(purchased.balance, (await wallet(user.token)));
    assert.equal(purchased.balance, before + 300 - frame.price_spk);

    const replay = await jsonPost<{ balance: number }>(
      user.token,
      `/v1/cosmetics/${frame.id}/purchase`,
      {},
      `idem-buy-${user.userId}`,
    );
    assert.equal(replay.balance, purchased.balance);

    const equipped = await jsonPut<{ item_id: string | null }>(user.token, '/v1/cosmetics/equipment/avatar_frame', {
      item_id: frame.id,
    });
    assert.equal(equipped.item_id, frame.id);

    const inventory = await jsonGet<{
      items: Array<{ slug: string; equipped: boolean }>;
      equipment: { avatar_frame: string | null };
    }>(user.token, '/v1/cosmetics/my');
    assert.equal(inventory.items.some((item) => item.slug === 'cyan-frame' && item.equipped), true);
    assert.equal(inventory.equipment.avatar_frame, frame.id);

    const foreign = await jsonGet<{ items: unknown[] }>(other.token, '/v1/cosmetics/my');
    assert.equal(foreign.items.length, 0);

    const relogin = await authUser(user.telegramId);
    assert.equal(await wallet(relogin.token), purchased.balance);
    const restored = await jsonGet<{ items: Array<{ slug: string }> }>(relogin.token, '/v1/cosmetics/my');
    assert.equal(restored.items.some((item) => item.slug === 'cyan-frame'), true);
  });

  it('C: admin publishes package and cosmetic, user buys them, reports update', async () => {
    const sku = `e2e-${randomUUID().slice(0, 8)}`;
    const slug = `e2e-frame-${randomUUID().slice(0, 8)}`;

    const pack = await adminPost<{ id: string; status: string }>(
      '/v1/admin/spk/packages',
      {
        sku,
        title: 'E2E пакет',
        description: 'Пакет сквозного сценария В',
        spk_amount: 180,
        stars_price: 70,
        sort_order: 900,
      },
      `idem-pack-${sku}`,
    );
    createdPackageIds.push(pack.id);
    assert.equal(pack.status, 'draft');
    await adminPost(`/v1/admin/spk/packages/${pack.id}/status`, { status: 'published' }, `idem-pack-pub-${sku}`);

    const item = await adminPost<{ id: string; status: string }>(
      '/v1/admin/cosmetics',
      {
        slug,
        title: 'E2E рамка',
        description: 'Рамка сквозного сценария В',
        slot: 'avatar_frame',
        price_spk: 80,
        sort_order: 900,
      },
      `idem-item-${slug}`,
    );
    createdCosmeticIds.push(item.id);
    assert.equal(item.status, 'draft');
    await adminPost(`/v1/admin/cosmetics/${item.id}/status`, { status: 'published' }, `idem-item-pub-${slug}`);

    const user = await authUser();
    const packages = await jsonGet<Array<{ id: string; sku: string; stars_price: number }>>(user.token, '/v1/spk/packages');
    assert.equal(packages.some((row) => row.id === pack.id && row.stars_price === 70), true);
    const catalog = await jsonGet<Array<{ id: string; slug: string }>>(user.token, '/v1/cosmetics');
    assert.equal(catalog.some((row) => row.id === item.id), true);

    const order = await createOrder(user.token, pack.id);
    await pay(user.telegramId, order, `e2e-c-${randomUUID()}`);
    assert.equal(await wallet(user.token), 180);

    await adminPut(`/v1/admin/spk/packages/${pack.id}`, {
      sku,
      title: 'E2E пакет',
      description: 'Пакет сквозного сценария В',
      spk_amount: 1,
      stars_price: 999,
      sort_order: 900,
    });
    const snapshot = await getOrder(user.token, order.id);
    assert.equal(snapshot.spk_amount, 180);
    assert.equal(snapshot.stars_price, 70);

    const bought = await jsonPost<{ balance: number }>(
      user.token,
      `/v1/cosmetics/${item.id}/purchase`,
      {},
      `idem-c-buy-${user.userId}`,
    );
    assert.equal(bought.balance, 100);

    const adminOrder = await adminGet<{ status: string }>(`/v1/admin/stars/orders/${order.id}`);
    assert.equal(adminOrder.status, 'paid');
    const history = await adminGet<Array<{ operation_type: string; amount: number }>>(
      `/v1/admin/spk/users/${user.userId}/transactions`,
    );
    assert.equal(history.some((row) => row.operation_type === 'purchase_credit' && row.amount === 180), true);
    assert.equal(history.some((row) => row.operation_type === 'cosmetic_purchase' && row.amount === -80), true);

    const audit = await adminGet<Array<{ action: string }>>('/v1/admin/audit?limit=50');
    assert.equal(audit.some((row) => row.action === 'spk.package.create'), true);
    assert.equal(audit.some((row) => row.action === 'spk.cosmetic.create'), true);
  });

  it('D: duplicate successful_payment webhook does not credit twice', async () => {
    const user = await authUser();
    const pack = await starterPackage(user.token);
    const order = await createOrder(user.token, pack.id);
    const chargeId = `e2e-d-${randomUUID()}`;

    const first = await pay(user.telegramId, order, chargeId);
    const second = await pay(user.telegramId, order, chargeId);
    assert.equal(first.credited, true);
    assert.equal(second.replayed, true);
    assert.equal(await wallet(user.token), pack.spk_amount);

    const other = await authUser();
    const stolen = await raw(other.token, 'GET', `/v1/stars/orders/${order.id}`);
    assert.equal(stolen.status, 404);
  });

  it('Д: Stars refund writes compensating SPK history and never goes negative', async () => {
    const user = await authUser();
    const pack = await starterPackage(user.token);
    const order = await createOrder(user.token, pack.id);
    const chargeId = `e2e-e-${randomUUID()}`;
    await pay(user.telegramId, order, chargeId);
    assert.equal(await wallet(user.token), pack.spk_amount);

    const refundsBefore = telegram.refunds.length;
    const first = await adminPost<{ order: { status: string }; replayed: boolean; requires_review: boolean }>(
      `/v1/admin/stars/orders/${order.id}/refund`,
      { reason: 'сквозной возврат', confirm: true },
      `idem-refund-${order.id}`,
    );
    const second = await adminPost<{ order: { status: string }; replayed: boolean }>(
      `/v1/admin/stars/orders/${order.id}/refund`,
      { reason: 'сквозной возврат', confirm: true },
      `idem-refund-again-${order.id}`,
    );
    assert.equal(first.order.status, 'refunded');
    assert.equal(first.requires_review, false);
    assert.equal(second.replayed, true);
    assert.equal(await wallet(user.token), 0);
    assert.equal(telegram.refunds.length, refundsBefore + 1);

    const history = await jsonGet<Array<{ operation_type: string; amount: number; balance_after: number }>>(
      user.token,
      '/v1/spk/transactions',
    );
    assert.equal(
      history.some((row) => row.operation_type === 'refund_reversal' && row.amount === -pack.spk_amount),
      true,
    );
    assert.equal(history.every((row) => (row.balance_after ?? 0) >= 0), true);

    const spentUser = await authUser();
    await buyStarter(spentUser);
    await adminCredit(spentUser.userId, 200);
    const catalog = await jsonGet<Array<{ id: string; slug: string }>>(spentUser.token, '/v1/cosmetics');
    const frame = catalog.find((row) => row.slug === 'neon-frame');
    assert.ok(frame);
    await jsonPost(spentUser.token, `/v1/cosmetics/${frame.id}/purchase`, {}, `idem-spent-${spentUser.userId}`);
    assert.equal(await wallet(spentUser.token), 0);
    const spentOrder = (await jsonGet<Array<{ id: string; status: string }>>(spentUser.token, '/v1/stars/orders')).find(
      (row) => row.status === 'paid',
    );
    assert.ok(spentOrder);
    const review = await adminPost<{ order: { status: string }; requires_review: boolean }>(
      `/v1/admin/stars/orders/${spentOrder.id}/refund`,
      { reason: 'spk already spent', confirm: true },
      `idem-refund-spent-${spentOrder.id}`,
    );
    assert.equal(review.requires_review, true);
    assert.equal(review.order.status, 'requires_review');
    assert.equal((await wallet(spentUser.token)) >= 0, true);
  });

  it('cancel and closed invoice leave SPARK unchanged', async () => {
    const user = await authUser();
    const pack = await starterPackage(user.token);
    const order = await createOrder(user.token, pack.id);
    const cancelled = await jsonPost<{ status: string }>(
      user.token,
      `/v1/stars/orders/${order.id}/cancel`,
      {},
      `idem-cancel-${order.id}`,
    );
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(await wallet(user.token), 0);
    assert.equal((await getOrder(user.token, order.id)).status, 'cancelled');
  });

  async function authUser(telegramId = 7_000_000_000 + randomInt(1, 1_000_000_000)) {
    const initData = signTelegramInitData(
      {
        auth_date: String(Math.floor(Date.now() / 1000)),
        user: JSON.stringify({ id: telegramId, first_name: 'E2E', username: `e2e_${telegramId}` }),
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

  async function starterPackage(token: string) {
    const packages = await jsonGet<Array<{ id: string; sku: string; spk_amount: number; stars_price: number }>>(
      token,
      '/v1/spk/packages',
    );
    const pack = packages.find((row) => row.sku === 'starter');
    assert.ok(pack);
    return pack;
  }

  async function buyStarter(user: { token: string; telegramId: number }) {
    const pack = await starterPackage(user.token);
    const order = await createOrder(user.token, pack.id);
    await pay(user.telegramId, order, `e2e-seed-${randomUUID()}`);
    return order;
  }

  async function createOrder(token: string, packageId: string) {
    return jsonPost<{
      id: string;
      status: string;
      spk_amount: number;
      stars_price: number;
      currency: string;
      invoice_url: string | null;
      invoice_payload: string;
    }>(token, '/v1/stars/orders', { package_id: packageId }, `idem-order-${randomUUID()}`);
  }

  async function getOrder(token: string, orderId: string) {
    return jsonGet<{
      id: string;
      status: string;
      spk_amount: number;
      stars_price: number;
      invoice_payload: string;
    }>(token, `/v1/stars/orders/${orderId}`);
  }

  async function pay(
    telegramId: number,
    order: { stars_price: number; invoice_payload: string },
    chargeId: string,
  ) {
    return internalPost<{ credited: boolean; replayed: boolean; status: string }>('/v1/internal/stars/successful-payment', {
      telegram_user_id: telegramId,
      currency: 'XTR',
      total_amount: order.stars_price,
      invoice_payload: order.invoice_payload,
      telegram_payment_charge_id: chargeId,
    });
  }

  async function wallet(token: string) {
    const data = await jsonGet<{ balance: number }>(token, '/v1/spk/wallet');
    return data.balance;
  }

  async function adminCredit(userId: string, amount: number) {
    await adminPost(
      '/v1/admin/spk/adjustments',
      {
        user_id: userId,
        direction: 'credit',
        amount,
        reason: 'e2e пополнение для покупки рамки',
        confirm: true,
      },
      `idem-credit-${userId}-${amount}-${randomUUID()}`,
    );
  }

  async function loginSuperAdmin() {
    const login = await fetch(`${baseUrl}/v1/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    assert.equal(login.status, 200);
    const body = (await login.json()) as ApiOk<{
      status: string;
      challenge_token?: string;
      secret?: string;
      token?: string;
    }>;
    if (body.data.status === 'authenticated' && body.data.token) {
      return body.data.token;
    }
    assert.ok(body.data.challenge_token);
    const secret = body.data.secret ?? (await storedTotpSecret());
    const verified = await fetch(`${baseUrl}/v1/admin/auth/totp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challenge_token: body.data.challenge_token,
        code: generateTotp(secret, Math.floor(Date.now() / 1000)),
      }),
    });
    assert.equal(verified.status, 200);
    const session = (await verified.json()) as ApiOk<{ status: string; token: string }>;
    assert.equal(session.data.status, 'authenticated');
    return session.data.token;
  }

  async function storedTotpSecret() {
    const { decryptSecret } = await import('../admin/admin-crypto');
    const [admin] = await db.select().from(adminUsers).where(eq(adminUsers.email, ADMIN_EMAIL)).limit(1);
    assert.ok(admin?.totpSecretEncrypted);
    return decryptSecret(admin.totpSecretEncrypted);
  }

  async function ensureSuperAdmin() {
    const passwordHash = await hashPassword(ADMIN_PASSWORD);
    const [existing] = await db.select().from(adminUsers).where(eq(adminUsers.email, ADMIN_EMAIL)).limit(1);
    const admin =
      existing ??
      (
        await db
          .insert(adminUsers)
          .values({ email: ADMIN_EMAIL, passwordHash })
          .returning()
      )[0];
    if (existing) {
      await db
        .update(adminUsers)
        .set({ passwordHash, totpEnabled: false, totpSecretEncrypted: null })
        .where(eq(adminUsers.id, existing.id));
    }
    const [role] = await db.select().from(adminRoles).where(eq(adminRoles.code, 'super_admin')).limit(1);
    await db.insert(adminUserRoles).values({ adminUserId: admin.id, roleId: role.id }).onConflictDoNothing();
  }

  async function jsonGet<T>(token: string, pathName: string): Promise<T> {
    const response = await raw(token, 'GET', pathName);
    assert.equal(response.status >= 200 && response.status < 300, true, `${pathName} -> ${response.status}`);
    return (response.body as ApiOk<T>).data;
  }

  async function jsonPost<T>(token: string, pathName: string, body: unknown, idempotencyKey?: string): Promise<T> {
    const response = await raw(token, 'POST', pathName, body, idempotencyKey);
    assert.equal(
      response.status >= 200 && response.status < 300,
      true,
      `${pathName} -> ${response.status} ${JSON.stringify(response.body)}`,
    );
    return (response.body as ApiOk<T>).data;
  }

  async function jsonPut<T>(token: string, pathName: string, body: unknown): Promise<T> {
    const response = await raw(token, 'PUT', pathName, body);
    assert.equal(
      response.status >= 200 && response.status < 300,
      true,
      `${pathName} -> ${response.status} ${JSON.stringify(response.body)}`,
    );
    return (response.body as ApiOk<T>).data;
  }

  async function adminGet<T>(pathName: string): Promise<T> {
    return jsonGet<T>(adminToken, pathName);
  }

  async function adminPost<T>(pathName: string, body: unknown, idempotencyKey: string): Promise<T> {
    return jsonPost<T>(adminToken, pathName, body, idempotencyKey);
  }

  async function adminPut<T>(pathName: string, body: unknown): Promise<T> {
    const response = await raw(adminToken, 'PUT', pathName, body);
    assert.equal(
      response.status >= 200 && response.status < 300,
      true,
      `${pathName} -> ${response.status} ${JSON.stringify(response.body)}`,
    );
    return (response.body as ApiOk<T>).data;
  }

  async function internalPost<T>(pathName: string, body: unknown): Promise<T> {
    const response = await fetch(`${baseUrl}${pathName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Token': INTERNAL_TOKEN,
      },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as ApiOk<T> | ApiErr;
    assert.equal(
      response.status >= 200 && response.status < 300,
      true,
      `${pathName} -> ${response.status} ${JSON.stringify(payload)}`,
    );
    return (payload as ApiOk<T>).data;
  }

  async function raw(
    token: string,
    method: string,
    pathName: string,
    body?: unknown,
    idempotencyKey?: string,
  ) {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    const response = await fetch(`${baseUrl}${pathName}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: (await response.json()) as unknown };
  }
});
