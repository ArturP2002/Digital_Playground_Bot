import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import WebSocket from 'ws';
import { AppModule } from '../app.module';
import { signTelegramInitData } from '../auth/telegram-init-data';
import { ApiExceptionFilter } from '../common/http-exception.filter';
import { requestIdMiddleware } from '../common/request-id.middleware';
import { createDb, type Database } from '../db/client';
import { seedPlatform } from '../db/seed';
import { TonLedgerService } from '../ton/ton-ledger.service';
import { TON_PENDING_EXTERNAL_CODE } from '../ton/ton.constants';
import { DuelService } from './duel.service';
import { RealtimeService } from './realtime.service';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

process.env.STARS_RECONCILE_ENABLED = '0';
process.env.TON_WORKERS_ENABLED = '0';
process.env.DUEL_WORKERS_ENABLED = '0';
process.env.DUEL_RUNNING_MS = '0';

const BOT_TOKEN = process.env.BOT_TOKEN?.trim() || '';
const hasDb = Boolean(process.env.DATABASE_URL);
const canRun = hasDb && Boolean(BOT_TOKEN);
const TWO_TON = '2000000000';
const ONE_TON = '1000000000';
const FIVE_TON = '5000000000';

interface ApiOk<T> {
  data: T;
  meta: Record<string, unknown>;
}

describe('live duel engine', { skip: !canRun }, () => {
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

  it('plays a public duel between two users and settles from the server', async () => {
    const creator = await authUser('Creator');
    const opponent = await authUser('Opponent');
    await credit(creator.userId, FIVE_TON);
    await credit(opponent.userId, FIVE_TON);

    const room = await jsonPost<{
      id: string;
      round_id: string;
      status: string;
      fairness: { commit_hash: string; secret_seed: string | null };
    }>(creator.token, '/v1/duels', { stake_nanotons: TWO_TON, visibility: 'public' });
    assert.equal(room.status, 'open');
    assert.equal(room.fairness.secret_seed, null);

    const lobby = await jsonGet<Array<{ id: string; fairness: { commit_hash: string } }>>(
      opponent.token,
      '/v1/duels',
    );
    assert.equal(lobby.some((item) => item.id === room.id && Boolean(item.fairness?.commit_hash)), true);

    const lockedCreator = await jsonGet<{ ton: { available_nanotons: string; locked_nanotons: string } }>(
      creator.token,
      '/v1/wallet/balances',
    );
    assert.equal(lockedCreator.ton.available_nanotons, '3000000000');
    assert.equal(lockedCreator.ton.locked_nanotons, TWO_TON);

    const selfJoin = await fetch(`${baseUrl}/v1/duels/${room.id}/join`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creator.token}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(),
      },
      body: JSON.stringify({ stake_nanotons: ONE_TON }),
    });
    assert.equal(selfJoin.status, 409);

    const joined = await jsonPost<{ status: string; pool: { prize_nanotons: string; creator_chance_hundredths: number } }>(
      opponent.token,
      `/v1/duels/${room.id}/join`,
      { stake_nanotons: ONE_TON },
    );
    assert.equal(joined.status, 'confirm');
    assert.equal(joined.pool.prize_nanotons, '2880000000');
    assert.equal(joined.pool.creator_chance_hundredths, 6667);

    const opponentView = await jsonGet<{
      creator: { is_self: boolean };
      opponent: { is_self: boolean } | null;
    }>(opponent.token, `/v1/duels/${room.id}`);
    assert.equal(opponentView.creator.is_self, false);
    assert.equal(opponentView.opponent?.is_self, true);

    await jsonPost(creator.token, `/v1/duels/${room.id}/confirm`, {});
    const afterFirst = await jsonGet<{ status: string }>(creator.token, `/v1/duels/${room.id}`);
    assert.equal(afterFirst.status, 'confirm');

    await jsonPost(opponent.token, `/v1/duels/${room.id}/confirm`, {});
    await app.get(DuelService).settleDuel(room.id);

    const settled = await jsonGet<{
      status: string;
      winner_side: string | null;
      fairness: { secret_seed: string | null; roll: string | null };
      history_item: { outcome: string; payout_nanotons: string } | null;
    }>(creator.token, `/v1/duels/${room.id}`);
    assert.equal(settled.status, 'settled');
    assert.ok(settled.winner_side === 'A' || settled.winner_side === 'B');
    assert.ok(settled.fairness.secret_seed);
    assert.ok(settled.fairness.roll);

    const fairness = await jsonGet<{ verified: boolean; secret_seed: string | null }>(
      creator.token,
      `/v1/rounds/${room.round_id}/fairness`,
    );
    assert.equal(fairness.verified, true);
    assert.ok(fairness.secret_seed);

    const creatorBal = await jsonGet<{ ton: { available_nanotons: string; locked_nanotons: string } }>(
      creator.token,
      '/v1/wallet/balances',
    );
    const opponentBal = await jsonGet<{ ton: { available_nanotons: string; locked_nanotons: string } }>(
      opponent.token,
      '/v1/wallet/balances',
    );
    assert.equal(creatorBal.ton.locked_nanotons, '0');
    assert.equal(opponentBal.ton.locked_nanotons, '0');
    const total =
      BigInt(creatorBal.ton.available_nanotons) + BigInt(opponentBal.ton.available_nanotons);
    assert.equal(total, 9_880_000_000n);

    const history = await jsonGet<Array<{ room_id: string }>>(creator.token, '/v1/duels/history');
    assert.equal(history.some((item) => item.room_id === room.id), true);
  });

  it('joins a private duel by invitation token and refunds on cancel', async () => {
    const creator = await authUser('PrivateHost');
    const guest = await authUser('PrivateGuest');
    await credit(creator.userId, FIVE_TON);
    await credit(guest.userId, FIVE_TON);

    const room = await jsonPost<{
      id: string;
      invitation_token: string | null;
      start_param: string | null;
      status: string;
    }>(creator.token, '/v1/duels', { stake_nanotons: ONE_TON, visibility: 'private' });
    assert.equal(room.status, 'waiting');
    assert.ok(room.invitation_token);
    assert.equal(room.start_param, `duel_${room.invitation_token}`);

    const preview = await jsonGet<{ id: string }>(guest.token, `/v1/duels/invite/${room.start_param}`);
    assert.equal(preview.id, room.id);

    const joined = await jsonPost<{ status: string }>(guest.token, `/v1/duels/${room.id}/join`, {
      stake_nanotons: ONE_TON,
      invitation_token: room.invitation_token,
    });
    assert.equal(joined.status, 'confirm');

    const cancelled = await jsonPost<{ status: string }>(creator.token, `/v1/duels/${room.id}/cancel`, {});
    assert.equal(cancelled.status, 'cancelled');

    const creatorBal = await jsonGet<{ ton: { available_nanotons: string; locked_nanotons: string } }>(
      creator.token,
      '/v1/wallet/balances',
    );
    const guestBal = await jsonGet<{ ton: { available_nanotons: string; locked_nanotons: string } }>(
      guest.token,
      '/v1/wallet/balances',
    );
    assert.equal(creatorBal.ton.available_nanotons, FIVE_TON);
    assert.equal(guestBal.ton.available_nanotons, FIVE_TON);
    assert.equal(creatorBal.ton.locked_nanotons, '0');
    assert.equal(guestBal.ton.locked_nanotons, '0');
  });

  it('requires websocket auth before subscribe and delivers duel events', async () => {
    const creator = await authUser('WsCreator');
    await credit(creator.userId, FIVE_TON);

    const socket = new WebSocket(`${baseUrl.replace('http', 'ws')}/v1/realtime`);
    const inbox: Array<Record<string, unknown>> = [];
    socket.on('message', (raw) => {
      inbox.push(JSON.parse(String(raw)) as Record<string, unknown>);
    });
    await onceOpen(socket);

    socket.send(JSON.stringify({ type: 'subscribe', channel: `user:${creator.userId}` }));
    await waitFor(() => inbox.some((item) => item.type === 'error'));
    assert.equal(
      inbox.some((item) => item.type === 'error' && (item.error as { code?: string } | undefined)?.code === 'UNAUTHORIZED'),
      true,
    );

    socket.send(JSON.stringify({ type: 'auth', token: creator.token }));
    await waitFor(() => inbox.some((item) => item.type === 'authed'));
    socket.send(JSON.stringify({ type: 'subscribe', channel: `user:${creator.userId}` }));
    await waitFor(() => inbox.some((item) => item.type === 'subscribed'));

    const room = await jsonPost<{ id: string }>(creator.token, '/v1/duels', {
      stake_nanotons: ONE_TON,
      visibility: 'public',
    });
    await waitFor(() =>
      inbox.some((item) => {
        const payload = item.payload as { duel_id?: string; event?: string } | undefined;
        return payload?.duel_id === room.id && payload.event === 'ROUND_OPENED';
      }),
    );
    socket.close();
    await jsonPost(creator.token, `/v1/duels/${room.id}/cancel`, {});
  });

  it('closes the websocket when auth token is invalid', async () => {
    const socket = new WebSocket(`${baseUrl.replace('http', 'ws')}/v1/realtime`);
    const inbox: Array<Record<string, unknown>> = [];
    socket.on('message', (raw) => {
      inbox.push(JSON.parse(String(raw)) as Record<string, unknown>);
    });
    await onceOpen(socket);
    const closed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
    socket.send(JSON.stringify({ type: 'auth', token: 'invalid-session' }));
    await waitFor(() =>
      inbox.some((item) => item.type === 'error' && (item.error as { code?: string } | undefined)?.code === 'UNAUTHORIZED'),
    );
    await closed;
  });

  it('rejects a second concurrent create while a duel is already active', async () => {
    const creator = await authUser('RaceCreator');
    await credit(creator.userId, FIVE_TON);
    const headers = (key: string) => ({
      Authorization: `Bearer ${creator.token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
    });
    const [first, second] = await Promise.all([
      fetch(`${baseUrl}/v1/duels`, {
        method: 'POST',
        headers: headers(randomUUID()),
        body: JSON.stringify({ stake_nanotons: TWO_TON, visibility: 'public' }),
      }),
      fetch(`${baseUrl}/v1/duels`, {
        method: 'POST',
        headers: headers(randomUUID()),
        body: JSON.stringify({ stake_nanotons: TWO_TON, visibility: 'public' }),
      }),
    ]);
    const statuses = [first.status, second.status].sort();
    assert.deepEqual(statuses, [200, 409]);
    const balances = await jsonGet<{ ton: { available_nanotons: string; locked_nanotons: string } }>(
      creator.token,
      '/v1/wallet/balances',
    );
    assert.equal(balances.ton.available_nanotons, '3000000000');
    assert.equal(balances.ton.locked_nanotons, TWO_TON);
    const mine = await jsonGet<Array<{ id: string }>>(creator.token, '/v1/duels/mine');
    assert.equal(mine.length, 1);
    await jsonPost(creator.token, `/v1/duels/${mine[0].id}/cancel`, {});
  });

  it('allocates unique realtime seq under concurrent publishes', async () => {
    const realtime = app.get(RealtimeService);
    const channel = `user:${randomUUID()}`;
    const envelopes = await Promise.all(
      Array.from({ length: 12 }, (_, index) => realtime.publish(channel, 'PING', { index })),
    );
    const seqs = envelopes.map((item) => item.seq).sort((a, b) => a - b);
    assert.deepEqual(seqs, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  function onceOpen(socket: WebSocket) {
    return new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
    });
  }

  async function waitFor(predicate: () => boolean, timeoutMs = 2000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('timeout waiting for websocket event');
  }

  async function credit(userId: string, amount: string) {
    await app.get(TonLedgerService); // ensure provider exists
    const ledger = app.get(TonLedgerService);
    await db.transaction(async (tx) => {
      const wallet = await ledger.ensureUserWallet(tx, userId);
      const pending = await ledger.getSystemAccount(tx, TON_PENDING_EXTERNAL_CODE);
      const value = BigInt(amount);
      await ledger.post(tx, {
        businessRef: `test:duel:credit:${userId}:${randomUUID()}`,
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
    const telegramId = 8_100_000_000 + randomInt(1, 1_000_000_000);
    const initData = signTelegramInitData(
      {
        auth_date: String(Math.floor(Date.now() / 1000)),
        user: JSON.stringify({
          id: telegramId,
          first_name: firstName,
          username: `duel_${telegramId}`,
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
