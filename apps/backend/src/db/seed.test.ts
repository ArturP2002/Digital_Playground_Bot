import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { eq } from 'drizzle-orm';
import postgres from 'postgres';
import { createDb } from './client';
import { adminGameRounds, adminGiftItems, adminTonOperations, ledgerAccounts, platformSettings, users } from './schema';
import { seedDemo, seedPlatform, shouldSeedDemo } from './seed';
import { SPK_LIABILITY_ACCOUNT_CODE } from './seed';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

describe('shouldSeedDemo', () => {
  it('stays off by default and outside local/dev', () => {
    assert.equal(shouldSeedDemo({}), false);
    assert.equal(shouldSeedDemo({ SEED_DEMO: '1' }), true);
    assert.equal(shouldSeedDemo({ SEED_DEMO: '1', NODE_ENV: 'development' }), true);
    assert.equal(shouldSeedDemo({ SEED_DEMO: '1', NODE_ENV: 'test' }), true);
    assert.equal(shouldSeedDemo({ SEED_DEMO: '1', NODE_ENV: 'production' }), false);
    assert.equal(shouldSeedDemo({ SEED_DEMO: '1', NODE_ENV: 'staging' }), false);
  });
});

const databaseUrl = process.env.DATABASE_URL;
const hasDb = Boolean(databaseUrl);

describe('system seed isolation', { skip: !hasDb }, () => {
  const dbName = `dp_phase0_seed_${Date.now()}`;
  let adminSql: ReturnType<typeof postgres> | undefined;
  let sql: ReturnType<typeof createDb>['sql'] | undefined;

  before(async () => {
    adminSql = postgres(replaceDatabase(databaseUrl!, 'postgres'), { max: 1 });
    await adminSql.unsafe(`DROP DATABASE IF EXISTS ${quoteIdent(dbName)}`);
    await adminSql.unsafe(`CREATE DATABASE ${quoteIdent(dbName)}`);

    const created = createDb(replaceDatabase(databaseUrl!, dbName));
    sql = created.sql;
    await migrate(created.db, { migrationsFolder: path.resolve(__dirname, '../../drizzle') });
    await seedPlatform(created.db);

    const tonOps = await created.db.select({ reference: adminTonOperations.reference }).from(adminTonOperations);
    const rounds = await created.db.select({ code: adminGameRounds.publicCode }).from(adminGameRounds);
    const gifts = await created.db.select({ id: adminGiftItems.telegramUniqueId }).from(adminGiftItems);
    const demoUsers = await created.db.select({ telegramId: users.telegramId }).from(users).where(eq(users.telegramId, 900001));
    const [liability] = await created.db
      .select({ code: ledgerAccounts.code })
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.code, SPK_LIABILITY_ACCOUNT_CODE))
      .limit(1);
    const [fee] = await created.db
      .select({ key: platformSettings.key })
      .from(platformSettings)
      .where(eq(platformSettings.key, 'game_fee_bps'))
      .limit(1);

    assert.equal(tonOps.length, 0);
    assert.equal(rounds.length, 0);
    assert.equal(gifts.length, 0);
    assert.equal(demoUsers.length, 0);
    assert.equal(liability?.code, SPK_LIABILITY_ACCOUNT_CODE);
    assert.equal(fee?.key, 'game_fee_bps');
  });

  after(async () => {
    if (sql) {
      await sql.end({ timeout: 5 });
    }
    if (adminSql) {
      await adminSql.unsafe(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${dbName}' AND pid <> pg_backend_pid()`,
      );
      await adminSql.unsafe(`DROP DATABASE IF EXISTS ${quoteIdent(dbName)}`);
      await adminSql.end({ timeout: 5 });
    }
  });

  it('creates fake admin read-models only through the explicit demo seed', async () => {
    const created = createDb(replaceDatabase(databaseUrl!, dbName));
    try {
      await seedDemo(created.db, { NODE_ENV: 'development' });
      const tonOps = await created.db.select({ reference: adminTonOperations.reference }).from(adminTonOperations);
      const demoUsers = await created.db.select({ telegramId: users.telegramId }).from(users).where(eq(users.telegramId, 900001));
      assert.ok(tonOps.some((item) => item.reference === 'ton-dep-1001'));
      assert.equal(demoUsers.length, 1);
    } finally {
      await created.sql.end({ timeout: 5 });
    }
  });
});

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
