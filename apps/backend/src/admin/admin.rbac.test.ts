import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { ApiExceptionFilter } from '../common/http-exception.filter';
import { requestIdMiddleware } from '../common/request-id.middleware';
import { hashPassword, generateTotp } from './admin-crypto';
import { createDb, type Database } from '../db/client';
import { seedPlatform } from '../db/seed';
import { adminRoles, adminUserRoles, adminUsers } from '../db/schema';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

process.env.ADMIN_TOTP_KEY = process.env.ADMIN_TOTP_KEY || 'test-admin-totp-key';
process.env.ADMIN_CHALLENGE_SECRET = process.env.ADMIN_CHALLENGE_SECRET || 'test-admin-challenge';
process.env.STARS_RECONCILE_ENABLED = '0';

const hasDb = Boolean(process.env.DATABASE_URL);
const PASSWORD = 'PlaygroundAdmin!2026';

describe('Admin RBAC', { skip: !hasDb }, () => {
  let db: Database;
  let sql: ReturnType<typeof createDb>['sql'];
  let app: INestApplication;
  let baseUrl: string;

  before(async () => {
    const created = createDb();
    db = created.db;
    sql = created.sql;
    await migrate(db, { migrationsFolder: path.resolve(__dirname, '../../drizzle') });
    await seedPlatform(db);
    await ensureAdmin('rbac-support@test.local', 'support');
    await ensureAdmin('rbac-moderator@test.local', 'moderator');
    await ensureAdmin('rbac-finance@test.local', 'finance_admin');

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

  it('returns 401 without admin session', async () => {
    const response = await fetch(`${baseUrl}/v1/admin/dashboard`);
    assert.equal(response.status, 401);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'UNAUTHORIZED');
  });

  it('lets support read dashboard and forbids refunds', async () => {
    const token = await loginFully('rbac-support@test.local');
    const dashboard = await fetch(`${baseUrl}/v1/admin/dashboard`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(dashboard.status, 200);

    const refund = await fetch(`${baseUrl}/v1/admin/stars/orders/11111111-1111-4111-8111-111111111111/refund`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'rbac-refund-support',
      },
      body: JSON.stringify({ reason: 'тестовый возврат', confirm: true }),
    });
    assert.equal(refund.status, 403);
    const body = (await refund.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'FORBIDDEN');
  });

  it('forbids moderator from SPK adjustments and TON finance', async () => {
    const token = await loginFully('rbac-moderator@test.local');
    const adjust = await fetch(`${baseUrl}/v1/admin/spk/adjustments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'rbac-adjust-mod',
      },
      body: JSON.stringify({
        user_id: '11111111-1111-4111-8111-111111111111',
        direction: 'credit',
        amount: 10,
        reason: 'компенсация',
        confirm: true,
      }),
    });
    assert.equal(adjust.status, 403);

    const finance = await fetch(`${baseUrl}/v1/admin/finance/ton`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(finance.status, 403);

    const unmatchedCredit = await fetch(
      `${baseUrl}/v1/admin/finance/ton/unmatched/11111111-1111-4111-8111-111111111111/credit`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': 'rbac-unmatched-mod',
        },
        body: JSON.stringify({
          user_id: '11111111-1111-4111-8111-111111111111',
          reason: 'ручная сверка',
          confirm: true,
        }),
      },
    );
    assert.equal(unmatchedCredit.status, 403);
  });

  it('requires TOTP for finance admin before issuing a session', async () => {
    const login = await fetch(`${baseUrl}/v1/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'rbac-finance@test.local', password: PASSWORD }),
    });
    assert.equal(login.status, 200);
    const body = (await login.json()) as {
      data: { status: string; challenge_token?: string; token?: string; secret?: string };
    };
    assert.equal(body.data.status, 'totp_setup_required');
    assert.equal(body.data.token, undefined);
    assert.ok(body.data.challenge_token);
    assert.ok(body.data.secret);

    const verified = await fetch(`${baseUrl}/v1/admin/auth/totp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challenge_token: body.data.challenge_token,
        code: generateTotp(body.data.secret!, Math.floor(Date.now() / 1000)),
      }),
    });
    assert.equal(verified.status, 200);
    const session = (await verified.json()) as { data: { status: string; token: string } };
    assert.equal(session.data.status, 'authenticated');
    assert.ok(session.data.token);
  });

  async function loginFully(email: string): Promise<string> {
    const login = await fetch(`${baseUrl}/v1/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    const body = (await login.json()) as { data: { status: string; token?: string } };
    assert.equal(body.data.status, 'authenticated');
    assert.ok(body.data.token);
    return body.data.token!;
  }

  async function ensureAdmin(email: string, roleCode: 'support' | 'moderator' | 'finance_admin') {
    const passwordHash = await hashPassword(PASSWORD);
    const [existing] = await db.select().from(adminUsers).where(eq(adminUsers.email, email)).limit(1);
    const admin =
      existing ??
      (
        await db
          .insert(adminUsers)
          .values({ email, passwordHash })
          .onConflictDoNothing()
          .returning()
      )[0] ??
      (await db.select().from(adminUsers).where(eq(adminUsers.email, email)).limit(1))[0];
    if (existing) {
      await db.update(adminUsers).set({ passwordHash, totpEnabled: false, totpSecretEncrypted: null }).where(eq(adminUsers.id, existing.id));
    }
    const [role] = await db.select().from(adminRoles).where(eq(adminRoles.code, roleCode)).limit(1);
    await db.insert(adminUserRoles).values({ adminUserId: admin.id, roleId: role.id }).onConflictDoNothing();
  }
});
