import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../app.module';
import { createDb, type Database } from '../db/client';
import { seedPlatform } from '../db/seed';
import { RealtimeService, type RealtimeEnvelope } from './realtime.service';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

process.env.STARS_RECONCILE_ENABLED = '0';
process.env.TON_WORKERS_ENABLED = '0';
process.env.GAME_WORKERS_ENABLED = '0';
process.env.GIFT_WORKERS_ENABLED = '0';
process.env.NOTIFICATION_WORKERS_ENABLED = '0';
process.env.LEDGER_RECONCILE_ENABLED = '0';

const hasDb = Boolean(process.env.DATABASE_URL);

describe('Realtime publish after commit', { skip: !hasDb }, () => {
  let db: Database;
  let sql: ReturnType<typeof createDb>['sql'];
  let app: INestApplication;
  let realtime: RealtimeService;

  before(async () => {
    const created = createDb();
    db = created.db;
    sql = created.sql;
    await migrate(db, { migrationsFolder: path.resolve(__dirname, '../../drizzle') });
    await seedPlatform(db);
    app = await NestFactory.create(AppModule, { logger: false });
    realtime = app.get(RealtimeService);
  });

  after(async () => {
    await app.close();
    await sql.end({ timeout: 5 });
  });

  it('does not emit when the surrounding transaction rolls back', async () => {
    const channel = `user:rollback-${Date.now()}`;
    const received: RealtimeEnvelope[] = [];
    const unsubscribe = realtime.subscribe(channel, (event) => received.push(event));
    await assert.rejects(() =>
      db.transaction(async (tx) => {
        await realtime.publish(channel, 'GIFT_TRANSFERRED', { reason: 'rollback' }, tx);
        assert.equal(received.length, 0);
        throw new Error('force-rollback');
      }),
    );
    assert.equal(received.length, 0);
    unsubscribe();
  });

  it('emits only after commit and flush', async () => {
    const channel = `user:commit-${Date.now()}`;
    const received: RealtimeEnvelope[] = [];
    const unsubscribe = realtime.subscribe(channel, (event) => received.push(event));
    let pendingTx: Parameters<Parameters<Database['transaction']>[0]>[0] | undefined;
    await db.transaction(async (tx) => {
      pendingTx = tx;
      await realtime.publish(channel, 'GIFT_TRANSFERRED', { reason: 'commit' }, tx);
      assert.equal(received.length, 0);
    });
    assert.equal(received.length, 0);
    if (pendingTx) realtime.flush(pendingTx);
    assert.equal(received.length, 1);
    unsubscribe();
  });
});
