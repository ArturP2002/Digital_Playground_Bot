import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { mnemonicNew, mnemonicToPrivateKey } from '@ton/crypto';
import { WalletContractV4 } from '@ton/ton';
import { AppModule } from '../app.module';
import { ApiExceptionFilter } from '../common/http-exception.filter';
import { requestIdMiddleware } from '../common/request-id.middleware';
import { createDb, type Database } from '../db/client';
import { seedPlatform } from '../db/seed';
import { signTelegramInitData } from '../auth/telegram-init-data';
import { HttpTonChainClient, sharedFakeChain } from './ton-chain.client';
import { TonDepositScanService } from './ton-deposit-scan.service';
import { TonLedgerService } from './ton-ledger.service';
import { TonWithdrawService } from './ton-withdraw.service';
import { encodeTextComment, decodeTextComment } from './ton-comment';
import { deposits, tonLedgerTransactions } from '../db/schema';
import { eq } from 'drizzle-orm';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

process.env.STARS_RECONCILE_ENABLED = '0';
process.env.TON_WORKERS_ENABLED = '0';
process.env.TON_FAKE_CHAIN = '1';
process.env.TON_NETWORK = 'testnet';
process.env.TON_DEPOSIT_ADDRESS =
  process.env.TON_DEPOSIT_ADDRESS || 'UQD2JCRqbBZA_GUNeIEeZDGh4u25hN9a4M4RU12GUkJjUbCm';

const BOT_TOKEN = process.env.BOT_TOKEN?.trim() || '';
const hasDb = Boolean(process.env.DATABASE_URL);
const canRun = hasDb && Boolean(BOT_TOKEN);
const ONE_TON = '1000000000';
const FIVE_TON = '5000000000';

interface ApiOk<T> {
  data: T;
  meta: Record<string, unknown>;
}

describe('TON comment payload', () => {
  it('roundtrips a deposit memo', () => {
    const encoded = encodeTextComment('DPABC123');
    assert.equal(decodeTextComment(encoded), 'DPABC123');
  });
});

describe('TON chain client', () => {
  it('does not treat the deposit address as a hot wallet without a mnemonic', async () => {
    const client = new HttpTonChainClient(
      'https://testnet.toncenter.com/api/v2',
      undefined,
      'UQD2JCRqbBZA_GUNeIEeZDGh4u25hN9a4M4RU12GUkJjUbCm',
      undefined,
    );
    assert.equal(await client.getHotWalletAddress(), null);
  });
});

describe('TON wallet ledger', { skip: !canRun }, () => {
  let db: Database;
  let sql: ReturnType<typeof createDb>['sql'];
  let app: INestApplication;
  let baseUrl: string;
  let destAddress: string;

  before(async () => {
    destAddress = await randomWalletAddress();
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

  it('creates a zero TON wallet and does not credit from the client', async () => {
    const user = await authUser();
    const balances = await jsonGet<{
      ton: { available_nanotons: string; locked_nanotons: string };
    }>(user.token, '/v1/wallet/balances');
    assert.equal(balances.ton.available_nanotons, '0');
    assert.equal(balances.ton.locked_nanotons, '0');

    const me = await jsonGet<{ wallet: { ton_available_nanotons: string; spk_balance: number } }>(
      user.token,
      '/v1/me',
    );
    assert.equal(me.wallet.ton_available_nanotons, '0');

    const confirm = await fetch(`${baseUrl}/v1/wallet/deposits/${randomUUID()}/confirm`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user.token}`, 'Idempotency-Key': randomUUID() },
    });
    assert.equal(confirm.status, 404);
  });

  it('requires Idempotency-Key and rejects deposits below 1 TON', async () => {
    const user = await authUser();
    const missingKey = await fetch(`${baseUrl}/v1/wallet/deposits`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount_nanotons: FIVE_TON }),
    });
    assert.equal(missingKey.status, 400);

    const tooSmall = await fetch(`${baseUrl}/v1/wallet/deposits`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${user.token}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(),
      },
      body: JSON.stringify({ amount_nanotons: '1' }),
    });
    assert.equal(tooSmall.status, 422);
  });

  it('credits a deposit only after the indexer sees the chain transfer', async () => {
    const user = await authUser();
    const intent = await jsonPost<{
      id: string;
      memo: string;
      status: string;
      deposit_address: string;
    }>(user.token, '/v1/wallet/deposits', { amount_nanotons: FIVE_TON });
    assert.equal(intent.status, 'pending');

    const before = await jsonGet<{ ton: { available_nanotons: string } }>(user.token, '/v1/wallet/balances');
    assert.equal(before.ton.available_nanotons, '0');

    const fake = sharedFakeChain(process.env.TON_DEPOSIT_ADDRESS);
    fake.addIncoming({
      txHash: `tx-${randomUUID()}`,
      fromAddress: destAddress,
      toAddress: intent.deposit_address,
      amountNanotons: 5_000_000_000n,
      comment: intent.memo,
      utime: Math.floor(Date.now() / 1000),
    });

    const scan = app.get(TonDepositScanService);
    const first = await scan.run();
    assert.equal(first.credited >= 1, true);
    const second = await scan.run();
    assert.equal(second.credited, 0);

    const after = await jsonGet<{ ton: { available_nanotons: string } }>(user.token, '/v1/wallet/balances');
    assert.equal(after.ton.available_nanotons, FIVE_TON);

    const confirmed = await jsonGet<{ status: string }>(user.token, `/v1/wallet/deposits/${intent.id}`);
    assert.equal(confirmed.status, 'confirmed');

    const [tx] = await db
      .select()
      .from(tonLedgerTransactions)
      .where(eq(tonLedgerTransactions.businessRef, `ton:deposit:${fake.incoming[0]!.txHash}`))
      .limit(1);
    assert.ok(tx);
    await app.get(TonLedgerService).assertBalanced(db, tx.id);

    const ops = await jsonGet<Array<{ kind: string; status: string }>>(user.token, '/v1/wallet/operations');
    assert.equal(ops.some((row) => row.kind === 'deposit' && row.status === 'success'), true);
  });

  it('reserves, broadcasts and settles a withdrawal without unlocking on uncertain send', async () => {
    const user = await authUser();
    await creditUser(user.token, FIVE_TON);

    const missingFunds = await fetch(`${baseUrl}/v1/wallet/withdrawals`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${user.token}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(),
      },
      body: JSON.stringify({ amount_nanotons: '9000000000', destination_address: destAddress }),
    });
    assert.equal(missingFunds.status, 422);

    const reserved = await jsonPost<{ id: string; status: string }>(user.token, '/v1/wallet/withdrawals', {
      amount_nanotons: ONE_TON,
      destination_address: destAddress,
    });
    assert.equal(reserved.status, 'reserved');

    const locked = await jsonGet<{ ton: { available_nanotons: string; locked_nanotons: string } }>(
      user.token,
      '/v1/wallet/balances',
    );
    assert.equal(locked.ton.available_nanotons, '4000000000');
    assert.equal(locked.ton.locked_nanotons, ONE_TON);

    const fake = sharedFakeChain();
    fake.uncertainNextSend = true;
    await app.get(TonWithdrawService).run();
    const uncertain = await jsonGet<{ status: string }>(user.token, `/v1/wallet/withdrawals/${reserved.id}`);
    assert.equal(uncertain.status, 'requires_review');
    const stillLocked = await jsonGet<{ ton: { locked_nanotons: string; available_nanotons: string } }>(
      user.token,
      '/v1/wallet/balances',
    );
    assert.equal(stillLocked.ton.locked_nanotons, ONE_TON);
    assert.equal(stillLocked.ton.available_nanotons, '4000000000');

    fake.outgoing.unshift({
      txHash: `wd-${reserved.id}`,
      toAddress: destAddress,
      amountNanotons: 1_000_000_000n,
      comment: `DPW-${reserved.id}`,
    });
    await app.get(TonWithdrawService).run();
    const done = await jsonGet<{ status: string }>(user.token, `/v1/wallet/withdrawals/${reserved.id}`);
    assert.equal(done.status, 'confirmed');
    const settled = await jsonGet<{ ton: { locked_nanotons: string; available_nanotons: string } }>(
      user.token,
      '/v1/wallet/balances',
    );
    assert.equal(settled.ton.locked_nanotons, '0');
    assert.equal(settled.ton.available_nanotons, '4000000000');
  });

  it('unlocks a withdrawal when the signer fails before broadcast', async () => {
    const user = await authUser();
    await creditUser(user.token, FIVE_TON);
    const reserved = await jsonPost<{ id: string }>(user.token, '/v1/wallet/withdrawals', {
      amount_nanotons: ONE_TON,
      destination_address: destAddress,
    });
    sharedFakeChain().failNextSend = true;
    await app.get(TonWithdrawService).run();
    const failed = await jsonGet<{ status: string }>(user.token, `/v1/wallet/withdrawals/${reserved.id}`);
    assert.equal(failed.status, 'failed');
    const balances = await jsonGet<{ ton: { available_nanotons: string; locked_nanotons: string } }>(
      user.token,
      '/v1/wallet/balances',
    );
    assert.equal(balances.ton.available_nanotons, FIVE_TON);
    assert.equal(balances.ton.locked_nanotons, '0');

    const ops = await jsonGet<Array<{ kind: string; status: string; delta_available_nanotons: string }>>(
      user.token,
      '/v1/wallet/operations',
    );
    const failedOp = ops.find((row) => row.kind === 'withdrawal' && row.status === 'failed');
    assert.ok(failedOp);
    assert.equal(failedOp.delta_available_nanotons, '0');
  });

  it('credits a late payment after the deposit intent expired', async () => {
    const user = await authUser();
    const intent = await jsonPost<{ id: string; memo: string; deposit_address: string }>(
      user.token,
      '/v1/wallet/deposits',
      { amount_nanotons: FIVE_TON },
    );
    await db
      .update(deposits)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(deposits.id, intent.id));
    await app.get(TonDepositScanService).run();
    const expired = await jsonGet<{ status: string }>(user.token, `/v1/wallet/deposits/${intent.id}`);
    assert.equal(expired.status, 'expired');

    sharedFakeChain().addIncoming({
      txHash: `tx-${randomUUID()}`,
      fromAddress: destAddress,
      toAddress: intent.deposit_address,
      amountNanotons: 5_000_000_000n,
      comment: intent.memo,
      utime: Math.floor(Date.now() / 1000),
    });
    await app.get(TonDepositScanService).run();
    const confirmed = await jsonGet<{ status: string }>(user.token, `/v1/wallet/deposits/${intent.id}`);
    assert.equal(confirmed.status, 'confirmed');
    const balances = await jsonGet<{ ton: { available_nanotons: string } }>(user.token, '/v1/wallet/balances');
    assert.equal(balances.ton.available_nanotons, FIVE_TON);
  });

  it('ignores bounced incoming transfers', async () => {
    const user = await authUser();
    const intent = await jsonPost<{ id: string; memo: string; deposit_address: string }>(
      user.token,
      '/v1/wallet/deposits',
      { amount_nanotons: FIVE_TON },
    );
    sharedFakeChain().addIncoming({
      txHash: `tx-${randomUUID()}`,
      fromAddress: destAddress,
      toAddress: intent.deposit_address,
      amountNanotons: 5_000_000_000n,
      comment: intent.memo,
      utime: Math.floor(Date.now() / 1000),
      bounced: true,
    });
    await app.get(TonDepositScanService).run();
    const pending = await jsonGet<{ status: string }>(user.token, `/v1/wallet/deposits/${intent.id}`);
    assert.equal(pending.status, 'pending');
    const balances = await jsonGet<{ ton: { available_nanotons: string } }>(user.token, '/v1/wallet/balances');
    assert.equal(balances.ton.available_nanotons, '0');
  });

  it('broadcasts a reserved withdrawal only once under concurrent workers', async () => {
    const user = await authUser();
    await creditUser(user.token, FIVE_TON);
    const reserved = await jsonPost<{ id: string }>(user.token, '/v1/wallet/withdrawals', {
      amount_nanotons: ONE_TON,
      destination_address: destAddress,
    });
    const fake = sharedFakeChain();
    const before = fake.outgoing.filter((item) => item.comment === `DPW-${reserved.id}`).length;
    await Promise.all([app.get(TonWithdrawService).run(), app.get(TonWithdrawService).run()]);
    const sent = fake.outgoing.filter((item) => item.comment === `DPW-${reserved.id}`);
    assert.equal(sent.length, before + 1);
    const done = await jsonGet<{ status: string }>(user.token, `/v1/wallet/withdrawals/${reserved.id}`);
    assert.equal(done.status, 'confirmed');
  });

  it('does not confirm a withdrawal from a comment with the wrong amount', async () => {
    const user = await authUser();
    await creditUser(user.token, FIVE_TON);
    const reserved = await jsonPost<{ id: string }>(user.token, '/v1/wallet/withdrawals', {
      amount_nanotons: ONE_TON,
      destination_address: destAddress,
    });
    const fake = sharedFakeChain();
    fake.uncertainNextSend = true;
    await app.get(TonWithdrawService).run();
    fake.outgoing.unshift({
      txHash: `wd-wrong-${reserved.id}`,
      toAddress: destAddress,
      amountNanotons: 2_000_000_000n,
      comment: `DPW-${reserved.id}`,
    });
    await app.get(TonWithdrawService).run();
    const stillOpen = await jsonGet<{ status: string }>(user.token, `/v1/wallet/withdrawals/${reserved.id}`);
    assert.equal(stillOpen.status, 'requires_review');
    fake.outgoing.unshift({
      txHash: `wd-ok-${reserved.id}`,
      toAddress: destAddress,
      amountNanotons: 1_000_000_000n,
      comment: `DPW-${reserved.id}`,
    });
    await app.get(TonWithdrawService).run();
    const done = await jsonGet<{ status: string }>(user.token, `/v1/wallet/withdrawals/${reserved.id}`);
    assert.equal(done.status, 'confirmed');
  });

  async function creditUser(token: string, amount: string) {
    const intent = await jsonPost<{ memo: string; deposit_address: string }>(token, '/v1/wallet/deposits', {
      amount_nanotons: amount,
    });
    sharedFakeChain().addIncoming({
      txHash: `tx-${randomUUID()}`,
      fromAddress: destAddress,
      toAddress: intent.deposit_address,
      amountNanotons: BigInt(amount),
      comment: intent.memo,
      utime: Math.floor(Date.now() / 1000),
    });
    await app.get(TonDepositScanService).run();
  }

  async function authUser() {
    const telegramId = 8_000_000_000 + randomInt(1, 1_000_000_000);
    const initData = signTelegramInitData(
      {
        auth_date: String(Math.floor(Date.now() / 1000)),
        user: JSON.stringify({ id: telegramId, first_name: 'TON Tester', username: `ton_${telegramId}` }),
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
    assert.equal(response.status, 200, body.error?.message || pathName);
    return body.data;
  }
});

async function randomWalletAddress(): Promise<string> {
  const mnemonic = await mnemonicNew();
  const keys = await mnemonicToPrivateKey(mnemonic);
  const wallet = WalletContractV4.create({ workchain: 0, publicKey: keys.publicKey });
  return wallet.address.toString({ bounceable: false, urlSafe: true });
}
