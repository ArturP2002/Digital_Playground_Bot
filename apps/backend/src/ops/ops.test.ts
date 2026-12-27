import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { mnemonicNew, mnemonicToPrivateKey } from '@ton/crypto';
import { WalletContractV4 } from '@ton/ton';
import { AppModule } from '../app.module';
import { signTelegramInitData } from '../auth/telegram-init-data';
import { ApiExceptionFilter } from '../common/http-exception.filter';
import { requestIdMiddleware } from '../common/request-id.middleware';
import { createDb, type Database } from '../db/client';
import { resolveMigrationsFolder } from '../db/migrations-folder';
import { seedPlatform } from '../db/seed';
import { jackpotAccounts } from '../db/schema';
import { TonLedgerService } from '../ton/ton-ledger.service';
import { TON_PENDING_EXTERNAL_CODE } from '../ton/ton.constants';
import { LedgerReconcileService } from './ledger-reconcile.service';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

process.env.STARS_RECONCILE_ENABLED = '0';
process.env.TON_WORKERS_ENABLED = '0';
process.env.DUEL_WORKERS_ENABLED = '0';
process.env.GAME_WORKERS_ENABLED = '0';
process.env.GIFT_WORKERS_ENABLED = '0';
process.env.NOTIFICATION_WORKERS_ENABLED = '0';
process.env.LEDGER_RECONCILE_ENABLED = '0';
process.env.TON_FAKE_CHAIN = '1';
process.env.TON_NETWORK = 'testnet';
process.env.THROTTLE_LIMIT = '10000';
process.env.TON_DEPOSIT_ADDRESS =
  process.env.TON_DEPOSIT_ADDRESS || 'UQD2JCRqbBZA_GUNeIEeZDGh4u25hN9a4M4RU12GUkJjUbCm';

const BOT_TOKEN = process.env.BOT_TOKEN?.trim() || '';
const hasDb = Boolean(process.env.DATABASE_URL);
const canRun = hasDb && Boolean(BOT_TOKEN);
const FIVE_TON = '5000000000';
const ONE_TON = '1000000000';

interface ApiOk<T> {
  data: T;
  meta: Record<string, unknown>;
}

describe('production ops: reconcile, load, recovery', { skip: !canRun }, () => {
  const dbName = `dp_phase6_ops_${Date.now()}`;
  const originalDatabaseUrl = process.env.DATABASE_URL!;
  let adminSql: ReturnType<typeof postgres> | undefined;
  let db: Database;
  let sqlClient: ReturnType<typeof createDb>['sql'];
  let app: INestApplication;
  let baseUrl: string;
  let destAddress: string;

  before(async () => {
    destAddress = await randomWalletAddress();
    adminSql = postgres(replaceDatabase(originalDatabaseUrl, 'postgres'), { max: 1 });
    await adminSql.unsafe(`DROP DATABASE IF EXISTS ${quoteIdent(dbName)}`);
    await adminSql.unsafe(`CREATE DATABASE ${quoteIdent(dbName)}`);
    process.env.DATABASE_URL = replaceDatabase(originalDatabaseUrl, dbName);

    const created = createDb();
    db = created.db;
    sqlClient = created.sql;
    await migrate(db, { migrationsFolder: resolveMigrationsFolder() });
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
    await sqlClient.end({ timeout: 5 });
    process.env.DATABASE_URL = originalDatabaseUrl;
    if (adminSql) {
      await adminSql.unsafe(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${dbName}' AND pid <> pg_backend_pid()`,
      );
      await adminSql.unsafe(`DROP DATABASE IF EXISTS ${quoteIdent(dbName)}`);
      await adminSql.end({ timeout: 5 });
    }
  });

  it('exposes live/ready health and keeps mainnet off the default contour', async () => {
    const live = await fetch(`${baseUrl}/v1/health/live`);
    assert.equal(live.status, 200);
    const health = (await (await fetch(`${baseUrl}/v1/health`)).json()) as ApiOk<{
      status: string;
      network: string;
    }>;
    assert.equal(health.data.status, 'ok');
    assert.equal(health.data.network, 'testnet');

    const metricsToken = process.env.METRICS_TOKEN?.trim();
    if (metricsToken) {
      const denied = await fetch(`${baseUrl}/v1/metrics`);
      assert.equal(denied.status, 401);
    }
    const metrics = await fetch(`${baseUrl}/v1/metrics`, {
      headers: metricsToken ? { 'X-Metrics-Token': metricsToken } : undefined,
    });
    assert.equal(metrics.status, 200);
    const body = await metrics.text();
    assert.match(body, /dp_up 1/);
  });

  it('reconciles ledger after concurrent stakes and withdrawals', async () => {
    const players = await Promise.all(
      Array.from({ length: 8 }, (_, index) => authUser(`Load${index}`)),
    );
    for (const player of players) {
      await credit(player.userId, FIVE_TON);
    }

    const duelJobs = [0, 2, 4, 6].map(async (index) => {
      const creator = players[index]!;
      const opponent = players[index + 1]!;
      const room = await jsonPost<{ id: string }>(creator.token, '/v1/duels', {
        stake_nanotons: ONE_TON,
        visibility: 'public',
      });
      await jsonPost(opponent.token, `/v1/duels/${room.id}/join`, { stake_nanotons: ONE_TON });
    });

    const withdrawJobs = players.map((player) =>
      jsonPost(player.token, '/v1/wallet/withdrawals', {
        amount_nanotons: ONE_TON,
        destination_address: destAddress,
      }),
    );

    await Promise.all([...duelJobs, ...withdrawJobs]);

    const report = await app.get(LedgerReconcileService).run();
    assert.equal(report.status, 'ok', JSON.stringify(report.mismatches));
    assert.equal(report.mismatch_count, 0);

    const emptyTxId = randomUUID();
    await sqlClient`
      INSERT INTO ton_ledger_transactions (id, business_ref, entry_type)
      VALUES (${emptyTxId}::uuid, ${`test:ops:empty:${emptyTxId}`}, 'test_empty')
    `;
    const emptyReport = await app.get(LedgerReconcileService).run(false);
    assert.equal(emptyReport.status, 'mismatch');
    assert.equal(
      emptyReport.mismatches.some((row) => row.code === 'TON_TX_UNBALANCED' && row.detail.includes(emptyTxId)),
      true,
    );
    await sqlClient`DELETE FROM ton_ledger_transactions WHERE id = ${emptyTxId}::uuid`;
  });

  it('survives a simulated process restart and keeps jackpot plus ledger intact', async () => {
    const before = await snapshotMoney(db);
    const first = await app.get(LedgerReconcileService).run(false);
    assert.equal(first.status, 'ok', JSON.stringify(first.mismatches));

    const restarted = createDb();
    try {
      const after = await snapshotMoney(restarted.db);
      assert.equal(after.available, before.available);
      assert.equal(after.locked, before.locked);
      assert.equal(after.jackpot, before.jackpot);
      const report = await new LedgerReconcileService(restarted.db).run(false);
      assert.equal(report.status, 'ok', JSON.stringify(report.mismatches));
    } finally {
      await restarted.sql.end({ timeout: 5 });
    }
  });

  async function credit(userId: string, amount: string) {
    const ledger = app.get(TonLedgerService);
    await db.transaction(async (tx) => {
      const wallet = await ledger.ensureUserWallet(tx, userId);
      const pending = await ledger.getSystemAccount(tx, TON_PENDING_EXTERNAL_CODE);
      const value = BigInt(amount);
      await ledger.post(tx, {
        businessRef: `test:ops:credit:${userId}:${randomUUID()}`,
        entryType: 'test_credit',
        lines: [
          { accountId: pending.id, debit: value, credit: 0n },
          { accountId: wallet.availableAccountId, debit: 0n, credit: value },
        ],
      });
      await ledger.applyWalletDelta(tx, userId, value, 0n);
    });
  }

  async function authUser(firstName: string) {
    const telegramId = 8_200_000_000 + randomInt(1, 1_000_000_000);
    const initData = signTelegramInitData(
      {
        auth_date: String(Math.floor(Date.now() / 1000)),
        user: JSON.stringify({
          id: telegramId,
          first_name: firstName,
          username: `ops_${telegramId}`,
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
    return { token: body.data.token, userId: body.data.user_id };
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

async function snapshotMoney(database: Database) {
  const [wallets] = rowsOf<{ available: string; locked: string }>(
    await database.execute(sql`
      SELECT COALESCE(SUM(available_nanotons), 0)::text AS available,
             COALESCE(SUM(locked_nanotons), 0)::text AS locked
      FROM wallet_accounts
    `),
  );
  const [jackpot] = await database.select().from(jackpotAccounts).limit(1);
  return {
    available: wallets?.available ?? '0',
    locked: wallets?.locked ?? '0',
    jackpot: jackpot?.balanceNanotons.toString() ?? '0',
  };
}

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  return ((result as { rows?: T[] }).rows ?? []) as T[];
}

function replaceDatabase(url: string, name: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

function quoteIdent(name: string): string {
  if (!/^[a-z0-9_]+$/.test(name)) {
    throw new Error('invalid database name');
  }
  return `"${name}"`;
}

async function randomWalletAddress(): Promise<string> {
  const mnemonic = await mnemonicNew();
  const keys = await mnemonicToPrivateKey(mnemonic);
  const wallet = WalletContractV4.create({ workchain: 0, publicKey: keys.publicKey });
  return wallet.address.toString({ bounceable: false, urlSafe: true });
}
