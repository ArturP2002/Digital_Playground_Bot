import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { and, eq, inArray } from 'drizzle-orm';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { signTelegramInitData } from '../auth/telegram-init-data';
import { ApiExceptionFilter } from '../common/http-exception.filter';
import { requestIdMiddleware } from '../common/request-id.middleware';
import { createDb, type Database } from '../db/client';
import { gameRounds, jackpotAccounts } from '../db/schema';
import { seedPlatform } from '../db/seed';
import { TonLedgerService } from '../ton/ton-ledger.service';
import { TON_PENDING_EXTERNAL_CODE } from '../ton/ton.constants';
import { BallService } from './ball.service';
import { RocketService } from './rocket.service';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

process.env.STARS_RECONCILE_ENABLED = '0';
process.env.TON_WORKERS_ENABLED = '0';
process.env.DUEL_WORKERS_ENABLED = '0';
process.env.GAME_WORKERS_ENABLED = '0';
process.env.ROCKET_MIN_PLAYERS = '3';
process.env.ROCKET_LOCK_DELAY_MS = '0';
process.env.ROCKET_CRASH_MS = '450';
process.env.BALL_MIN_PLAYERS = '2';
process.env.BALL_LOCK_DELAY_MS = '0';
process.env.BALL_SPIN_MS = '80';

const BOT_TOKEN = process.env.BOT_TOKEN?.trim() || '';
const hasDb = Boolean(process.env.DATABASE_URL);
const canRun = hasDb && Boolean(BOT_TOKEN);
const ONE_TON = '1000000000';
const FIVE_TON = '5000000000';

interface ApiOk<T> {
  data: T;
  meta: Record<string, unknown>;
}

describe('live rocket and ball engines', { skip: !canRun }, () => {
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
    await cancelActiveSharedRounds();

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

  async function cancelActiveSharedRounds() {
    await db
      .update(gameRounds)
      .set({ status: 'cancelled', cancelledAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          inArray(gameRounds.game, ['rocket', 'ball']),
          inArray(gameRounds.status, ['created', 'open', 'locked', 'running', 'settling']),
        ),
      );
  }

  it('settles a rocket round from server cashouts and hides crash until settle', async () => {
    await cancelActiveSharedRounds();
    const players = await Promise.all([authUser('R1'), authUser('R2'), authUser('R3')]);
    for (const player of players) await credit(player.userId, FIVE_TON);

    const opened = await jsonGet<{
      id: string;
      status: string;
      fairness: { crash_elapsed_ms: number | null; secret_seed: string | null };
    }>(players[0].token, '/v1/games/rocket/rounds/current');
    assert.equal(opened.status, 'open');
    assert.equal(opened.fairness.crash_elapsed_ms, null);
    assert.equal(opened.fairness.secret_seed, null);
    await db.update(gameRounds).set({ crashElapsedMs: 450, updatedAt: new Date() }).where(eq(gameRounds.id, opened.id));

    for (const player of players) {
      await jsonPost(player.token, `/v1/games/rocket/rounds/${opened.id}/stakes`, {
        stake_nanotons: ONE_TON,
      });
    }

    await app.get(RocketService).processTick();
    const running = await jsonGet<{ status: string; fairness: { crash_elapsed_ms: number | null } }>(
      players[0].token,
      `/v1/games/rocket/rounds/${opened.id}`,
    );
    assert.equal(running.status, 'running');
    assert.equal(running.fairness.crash_elapsed_ms, null);

    await sleep(80);
    const cashed = await jsonPost<{
      players: Array<{ is_self: boolean; cashout_multiplier_milli: string | null }>;
    }>(players[0].token, `/v1/games/rocket/rounds/${opened.id}/cashout`, {});
    assert.equal(
      cashed.players.find((row) => row.is_self)?.cashout_multiplier_milli != null,
      true,
    );

    await sleep(500);
    await app.get(RocketService).processTick();
    const settled = await jsonGet<{
      status: string;
      prize_nanotons: string;
      fee_nanotons: string;
      history_item: { outcome: string; payout_nanotons: string } | null;
      fairness: { secret_seed: string | null; crash_elapsed_ms: number | null };
    }>(players[0].token, `/v1/games/rocket/rounds/${opened.id}`);
    assert.equal(settled.status, 'settled');
    assert.equal(settled.fee_nanotons, '120000000');
    assert.equal(settled.prize_nanotons, '2880000000');
    assert.equal(settled.history_item?.outcome, 'win');
    assert.equal(settled.history_item?.payout_nanotons, '2880000000');
    assert.ok(settled.fairness.secret_seed);
    assert.equal(settled.fairness.crash_elapsed_ms, 450);

    const fairness = await jsonGet<{ verified: boolean; crash_elapsed_ms: number | null }>(
      players[0].token,
      `/v1/rounds/${opened.id}/fairness`,
    );
    assert.equal(fairness.verified, true);
    assert.equal(fairness.crash_elapsed_ms, 450);
  });

  it('refunds a rocket round when nobody cashes out', async () => {
    await cancelActiveSharedRounds();
    const players = await Promise.all([authUser('RF1'), authUser('RF2'), authUser('RF3')]);
    for (const player of players) await credit(player.userId, FIVE_TON);
    const opened = await jsonGet<{ id: string }>(players[0].token, '/v1/games/rocket/rounds/current');
    await db.update(gameRounds).set({ crashElapsedMs: 450, updatedAt: new Date() }).where(eq(gameRounds.id, opened.id));
    for (const player of players) {
      await jsonPost(player.token, `/v1/games/rocket/rounds/${opened.id}/stakes`, {
        stake_nanotons: ONE_TON,
      });
    }
    await app.get(RocketService).processTick();
    await sleep(500);
    await app.get(RocketService).processTick();
    const settled = await jsonGet<{
      status: string;
      fee_nanotons: string;
      history_item: { outcome: string; payout_nanotons: string } | null;
    }>(players[0].token, `/v1/games/rocket/rounds/${opened.id}`);
    assert.equal(settled.status, 'settled');
    assert.equal(settled.fee_nanotons, '0');
    assert.equal(settled.history_item?.outcome, 'refund');
    const balances = await jsonGet<{ ton: { available_nanotons: string; locked_nanotons: string } }>(
      players[0].token,
      '/v1/wallet/balances',
    );
    assert.equal(balances.ton.available_nanotons, FIVE_TON);
    assert.equal(balances.ton.locked_nanotons, '0');
  });

  it('plays a ball round, keeps jackpot math on the server, and persists jackpot', async () => {
    await cancelActiveSharedRounds();
    const players = await Promise.all([authUser('B1'), authUser('B2')]);
    for (const player of players) await credit(player.userId, '20000000000');

    const before = await jsonGet<{
      jackpot_nanotons: string;
      round: { id: string; status: string; winning_sector: number | null };
    }>(players[0].token, '/v1/games/ball/rounds/current');
    assert.equal(before.round.status, 'open');
    assert.equal(before.round.winning_sector, null);

    for (const player of players) {
      await jsonPost(player.token, `/v1/games/ball/rounds/${before.round.id}/stakes`, {
        sectors: [1, 2, 3, 4, 5, 6],
        stake_per_sector_nanotons: ONE_TON,
      });
    }
    await app.get(BallService).processTick();
    const spinning = await jsonGet<{ status: string; winning_sector: number | null }>(
      players[0].token,
      `/v1/games/ball/rounds/${before.round.id}`,
    );
    assert.equal(spinning.status, 'running');
    assert.ok(spinning.winning_sector && spinning.winning_sector >= 1 && spinning.winning_sector <= 6);

    await sleep(120);
    await app.get(BallService).processTick();
    const settled = await jsonGet<{
      status: string;
      fee_nanotons: string;
      prize_nanotons: string;
      jackpot_out_nanotons: string | null;
      history_item: { outcome: string; payout_nanotons: string } | null;
    }>(players[0].token, `/v1/games/ball/rounds/${before.round.id}`);
    assert.equal(settled.status, 'settled');
    assert.equal(settled.fee_nanotons, '480000000');
    assert.equal(settled.history_item?.outcome, 'win');
    assert.equal(settled.jackpot_out_nanotons, '0');

    const [jackpot] = await db.select().from(jackpotAccounts).where(eq(jackpotAccounts.game, 'ball')).limit(1);
    assert.equal(jackpot?.balanceNanotons, 0n);

    const next = await jsonGet<{ jackpot_nanotons: string; round: { id: string } }>(
      players[0].token,
      '/v1/games/ball/rounds/current',
    );
    assert.notEqual(next.round.id, before.round.id);
    assert.equal(next.jackpot_nanotons, '0');
  });

  it('does not cancel a rocket round that reached min players after wait timeout', async () => {
    await cancelActiveSharedRounds();
    const players = await Promise.all([authUser('T1'), authUser('T2'), authUser('T3')]);
    for (const player of players) await credit(player.userId, FIVE_TON);
    const opened = await jsonGet<{ id: string }>(players[0].token, '/v1/games/rocket/rounds/current');
    await jsonPost(players[0].token, `/v1/games/rocket/rounds/${opened.id}/stakes`, {
      stake_nanotons: ONE_TON,
    });
    await jsonPost(players[1].token, `/v1/games/rocket/rounds/${opened.id}/stakes`, {
      stake_nanotons: ONE_TON,
    });
    await db
      .update(gameRounds)
      .set({ waitExpiresAt: new Date(Date.now() - 1000), updatedAt: new Date() })
      .where(eq(gameRounds.id, opened.id));
    await jsonPost(players[2].token, `/v1/games/rocket/rounds/${opened.id}/stakes`, {
      stake_nanotons: ONE_TON,
    });
    await app.get(RocketService).processTick();
    const after = await jsonGet<{ status: string }>(
      players[0].token,
      `/v1/games/rocket/rounds/${opened.id}`,
    );
    assert.notEqual(after.status, 'cancelled');
    assert.equal(after.status === 'locked' || after.status === 'running', true);
  });

  it('cancels a rocket round on wait timeout when the roster is still short', async () => {
    await cancelActiveSharedRounds();
    const players = await Promise.all([authUser('W1'), authUser('W2')]);
    for (const player of players) await credit(player.userId, FIVE_TON);
    const opened = await jsonGet<{ id: string }>(players[0].token, '/v1/games/rocket/rounds/current');
    for (const player of players) {
      await jsonPost(player.token, `/v1/games/rocket/rounds/${opened.id}/stakes`, {
        stake_nanotons: ONE_TON,
      });
    }
    await db
      .update(gameRounds)
      .set({ waitExpiresAt: new Date(Date.now() - 1000), updatedAt: new Date() })
      .where(eq(gameRounds.id, opened.id));
    await app.get(RocketService).processTick();
    const after = await jsonGet<{ status: string }>(
      players[0].token,
      `/v1/games/rocket/rounds/${opened.id}`,
    );
    assert.equal(after.status, 'cancelled');
    const history = await jsonGet<Array<{ round_id: string; outcome: string; players_count: number }>>(
      players[0].token,
      '/v1/games/rocket/history',
    );
    const item = history.find((row) => row.round_id === opened.id);
    assert.equal(item?.outcome, 'refund');
    assert.equal(item?.players_count, 2);
  });

  it('carries jackpot when nobody hit the winning sector', async () => {
    await cancelActiveSharedRounds();
    const players = await Promise.all([authUser('C1'), authUser('C2')]);
    for (const player of players) await credit(player.userId, FIVE_TON);
    const current = await jsonGet<{ round: { id: string } }>(
      players[0].token,
      '/v1/games/ball/rounds/current',
    );
    for (const player of players) {
      await jsonPost(player.token, `/v1/games/ball/rounds/${current.round.id}/stakes`, {
        sectors: [1],
        stake_per_sector_nanotons: ONE_TON,
      });
    }
    await app.get(BallService).processTick();
    const spinning = await jsonGet<{ winning_sector: number | null }>(
      players[0].token,
      `/v1/games/ball/rounds/${current.round.id}`,
    );
    await sleep(120);
    await app.get(BallService).processTick();

    if (spinning.winning_sector === 1) {
      const settled = await jsonGet<{ jackpot_out_nanotons: string | null }>(
        players[0].token,
        `/v1/games/ball/rounds/${current.round.id}`,
      );
      assert.equal(settled.jackpot_out_nanotons, '0');
      return;
    }

    const settled = await jsonGet<{
      status: string;
      prize_nanotons: string;
      jackpot_out_nanotons: string | null;
      history_item: { outcome: string } | null;
    }>(players[0].token, `/v1/games/ball/rounds/${current.round.id}`);
    assert.equal(settled.status, 'settled');
    assert.equal(settled.history_item?.outcome, 'carry');
    assert.equal(settled.jackpot_out_nanotons, settled.prize_nanotons);
    const [jackpot] = await db.select().from(jackpotAccounts).where(eq(jackpotAccounts.game, 'ball')).limit(1);
    assert.equal(jackpot?.balanceNanotons.toString(), settled.prize_nanotons);
  });

  function sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function credit(userId: string, amount: string) {
    const ledger = app.get(TonLedgerService);
    await db.transaction(async (tx) => {
      const wallet = await ledger.ensureUserWallet(tx, userId);
      const pending = await ledger.getSystemAccount(tx, TON_PENDING_EXTERNAL_CODE);
      const value = BigInt(amount);
      await ledger.post(tx, {
        businessRef: `test:rocketball:credit:${userId}:${randomUUID()}`,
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
          username: `rb_${telegramId}`,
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
