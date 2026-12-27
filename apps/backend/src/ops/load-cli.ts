/**
 * Нагрузочный прогон ставок и вывода на testnet-контуре.
 * Локально при TON_FAKE_CHAIN=1 пополняет тестовые аккаунты через ledger.
 * На живом testnet аккаунты должны быть заранее пополнены.
 */
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import { mnemonicNew, mnemonicToPrivateKey } from '@ton/crypto';
import { WalletContractV4 } from '@ton/ton';
import { signTelegramInitData } from '../auth/telegram-init-data';
import { applyResolvedConnectionEnv } from '../common/connections';
import { createDb } from '../db/client';
import { TonLedgerService } from '../ton/ton-ledger.service';
import { TON_PENDING_EXTERNAL_CODE } from '../ton/ton.constants';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();
applyResolvedConnectionEnv();

const BASE = (process.env.BACKEND_URL || 'http://localhost:3000').replace(/\/$/, '');
const BOT_TOKEN = process.env.BOT_TOKEN?.trim() || '';
const USERS = Number(process.env.LOAD_USERS || 8);
const ONE_TON = 1_000_000_000n;
const FIVE_TON = 5_000_000_000n;

interface ApiOk<T> {
  data: T;
}

async function main() {
  if (!BOT_TOKEN) {
    throw new Error('Нужен BOT_TOKEN');
  }
  const dest = await randomWalletAddress();
  const started = Date.now();
  const users = await Promise.all(Array.from({ length: USERS }, (_, index) => authUser(`Load${index}`)));
  await fundUsers(users);

  const results = await Promise.allSettled([
    ...users.map((user) =>
      post(user.token, '/v1/wallet/withdrawals', {
        amount_nanotons: ONE_TON.toString(),
        destination_address: dest,
      }),
    ),
    ...users
      .filter((_, index) => index % 2 === 0)
      .map((user) => post(user.token, '/v1/duels', { stake_nanotons: ONE_TON.toString(), visibility: 'public' })),
  ]);

  const failed = results.filter((row) => row.status === 'rejected').length;
  const summary = {
    users: users.length,
    requests: results.length,
    failed,
    duration_ms: Date.now() - started,
  };
  console.log(JSON.stringify(summary, null, 2));
  if (failed > 0) process.exitCode = 2;
}

async function fundUsers(users: Array<{ token: string; userId: string }>) {
  if (process.env.TON_FAKE_CHAIN === '1' && process.env.DATABASE_URL) {
    const created = createDb();
    try {
      const ledger = new TonLedgerService(created.db);
      for (const user of users) {
        await created.db.transaction(async (tx) => {
          const wallet = await ledger.ensureUserWallet(tx, user.userId);
          const pending = await ledger.getSystemAccount(tx, TON_PENDING_EXTERNAL_CODE);
          await ledger.post(tx, {
            businessRef: `ops:load:credit:${user.userId}:${randomUUID()}`,
            entryType: 'ops_load_credit',
            lines: [
              { accountId: pending.id, debit: FIVE_TON, credit: 0n },
              { accountId: wallet.availableAccountId, debit: 0n, credit: FIVE_TON },
            ],
          });
          await ledger.applyWalletDelta(tx, user.userId, FIVE_TON, 0n);
        });
      }
    } finally {
      await created.sql.end({ timeout: 5 });
    }
    return;
  }

  for (const user of users) {
    const available = await fetchAvailable(user.token);
    const needed = ONE_TON * 2n;
    if (available < needed) {
      throw new Error(
        `Аккаунт ${user.userId} не пополнен: нужно минимум ${needed} nanotons, доступно ${available}. Для local/fake chain задайте TON_FAKE_CHAIN=1.`,
      );
    }
  }
}

async function fetchAvailable(token: string): Promise<bigint> {
  const response = await fetch(`${BASE}/v1/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(`me ${response.status}`);
  }
  const body = (await response.json()) as ApiOk<{ wallet?: { ton_available_nanotons?: string } }>;
  return BigInt(body.data.wallet?.ton_available_nanotons ?? '0');
}

async function authUser(firstName: string) {
  const telegramId = 8_300_000_000 + randomInt(1, 1_000_000_000);
  const initData = signTelegramInitData(
    {
      auth_date: String(Math.floor(Date.now() / 1000)),
      user: JSON.stringify({ id: telegramId, first_name: firstName, username: `load_${telegramId}` }),
    },
    BOT_TOKEN,
  );
  const response = await fetch(`${BASE}/v1/auth/telegram`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ initData }),
  });
  if (!response.ok) {
    throw new Error(`auth ${response.status}`);
  }
  const body = (await response.json()) as ApiOk<{ token: string; user_id: string }>;
  return { token: body.data.token, userId: body.data.user_id };
}

async function post(token: string, pathName: string, payload: unknown) {
  const response = await fetch(`${BASE}${pathName}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`${pathName} ${response.status} ${body}`);
  }
}

async function randomWalletAddress(): Promise<string> {
  const mnemonic = await mnemonicNew();
  const keys = await mnemonicToPrivateKey(mnemonic);
  const wallet = WalletContractV4.create({ workchain: 0, publicKey: keys.publicKey });
  return wallet.address.toString({ bounceable: false, urlSafe: true });
}

main().catch((error) => {
  console.error('Ошибка load-прогона:', error);
  process.exit(1);
});
