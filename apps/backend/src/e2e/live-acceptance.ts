/**
 * Живая проверка стенда: backend + Telegram createInvoiceLink.
 * Подтверждение оплаты идёт через тот же внутренний контракт, что использует бот.
 * Нажатие Pay в клиенте Telegram остаётся ручным шагом приёмки.
 */
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import { eq } from 'drizzle-orm';
import { decryptSecret, generateTotp } from '../admin/admin-crypto';
import { signTelegramInitData } from '../auth/telegram-init-data';
import { createDb } from '../db/client';
import { adminUsers } from '../db/schema';
import { HttpTelegramStarsClient } from '../stars/telegram-stars.client';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

const BASE = (process.env.BACKEND_URL || 'http://localhost:3000').replace(/\/$/, '');
const BOT_TOKEN = process.env.BOT_TOKEN?.trim() || '';
const INTERNAL_TOKEN = process.env.INTERNAL_API_TOKEN?.trim() || '';
const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'superadmin@digital-playground.local';
const ADMIN_PASSWORD = process.env.ADMIN_SEED_PASSWORD?.trim() || '';

interface Check {
  id: string;
  ok: boolean;
  detail: string;
}

async function main() {
  const checks: Check[] = [];
  const note = (id: string, ok: boolean, detail: string) => {
    checks.push({ id, ok, detail });
    console.log(`${ok ? 'OK' : 'FAIL'}  ${id}: ${detail}`);
  };

  if (!BOT_TOKEN || !INTERNAL_TOKEN) {
    throw new Error('Нужны BOT_TOKEN и INTERNAL_API_TOKEN');
  }

  const health = await getJson<{ status: string }>('/v1/health');
  note('health', health.status === 'ok', `backend ${BASE}`);

  const telegramId = 6_000_000_000 + randomInt(1, 1_000_000_000);
  const session = await postJson<{ token: string; user_id: string }>('/v1/auth/telegram', {
    initData: signTelegramInitData(
      {
        auth_date: String(Math.floor(Date.now() / 1000)),
        user: JSON.stringify({ id: telegramId, first_name: 'LiveE2E' }),
      },
      BOT_TOKEN,
    ),
  });
  note('auth', Boolean(session.token), `user ${session.user_id}`);

  const packages = await getJson<Array<{ id: string; sku: string; stars_price: number; spk_amount: number }>>(
    '/v1/spk/packages',
    session.token,
  );
  const starter = packages.find((row) => row.sku === 'starter');
  if (!starter) throw new Error('Пакет starter не найден');

  let order: {
    id: string;
    status: string;
    invoice_url: string | null;
    invoice_payload: string;
    stars_price: number;
    spk_amount: number;
  };
  try {
    order = await postJson(
      '/v1/stars/orders',
      { package_id: starter.id },
      session.token,
      `live-order-${randomUUID()}`,
    );
    const liveInvoice = Boolean(order.invoice_url && /t\.me|telegram\.me/.test(order.invoice_url));
    note('invoice', liveInvoice, order.invoice_url || 'invoice_url пустой');
  } catch (error) {
    note('invoice', false, error instanceof Error ? error.message : String(error));
    printSummary(checks);
    process.exitCode = 1;
    return;
  }

  const walletBefore = await getJson<{ balance: number }>('/v1/spk/wallet', session.token);
  note('invoice_no_credit', walletBefore.balance === 0, `баланс после invoice: ${walletBefore.balance}`);
  const notesBefore = await getJson<Array<{ title: string }>>('/v1/notifications', session.token);
  note(
    'invoice_no_notification',
    !notesBefore.some((row) => row.title === 'SPARK начислены'),
    `уведомлений после invoice: ${notesBefore.length}`,
  );

  await postJson(
    '/v1/internal/stars/pre-checkout',
    {
      telegram_user_id: telegramId,
      currency: 'XTR',
      total_amount: order.stars_price,
      invoice_payload: order.invoice_payload,
    },
    undefined,
    undefined,
    INTERNAL_TOKEN,
  );
  const afterCheckout = await getJson<{ balance: number }>('/v1/spk/wallet', session.token);
  note('pre_checkout_no_credit', afterCheckout.balance === 0, `баланс после pre_checkout: ${afterCheckout.balance}`);

  const chargeId = `live-e2e-${randomUUID()}`;
  const paid = await postJson<{ credited: boolean; replayed: boolean }>(
    '/v1/internal/stars/successful-payment',
    {
      telegram_user_id: telegramId,
      currency: 'XTR',
      total_amount: order.stars_price,
      invoice_payload: order.invoice_payload,
      telegram_payment_charge_id: chargeId,
    },
    undefined,
    undefined,
    INTERNAL_TOKEN,
  );
  const replay = await postJson<{ credited: boolean; replayed: boolean }>(
    '/v1/internal/stars/successful-payment',
    {
      telegram_user_id: telegramId,
      currency: 'XTR',
      total_amount: order.stars_price,
      invoice_payload: order.invoice_payload,
      telegram_payment_charge_id: chargeId,
    },
    undefined,
    undefined,
    INTERNAL_TOKEN,
  );
  const walletPaid = await getJson<{ balance: number }>('/v1/spk/wallet', session.token);
  note('credit_once', paid.credited && replay.replayed && walletPaid.balance === starter.spk_amount, `баланс ${walletPaid.balance}`);
  const notesPaid = await getJson<Array<{ title: string }>>('/v1/notifications', session.token);
  const sparkNotes = notesPaid.filter((row) => row.title === 'SPARK начислены');
  note('spark_notification', sparkNotes.length === 1, `SPARK notifications: ${sparkNotes.length}`);

  try {
    const telegram = new HttpTelegramStarsClient();
    const transactions = await telegram.getStarTransactions(0, 5);
    note('star_transactions', Array.isArray(transactions), `getStarTransactions: ${transactions.length}`);
  } catch (error) {
    note('star_transactions', false, error instanceof Error ? error.message : String(error));
  }

  if (ADMIN_PASSWORD) {
    try {
      const adminToken = await loginAdmin();
      const adminOrder = await getJson<{ status: string }>(`/v1/admin/stars/orders/${order.id}`, adminToken);
      note('admin_order', adminOrder.status === 'paid', `admin status ${adminOrder.status}`);
      const opsErrors = await getJson<{ outbox: unknown[] }>('/v1/admin/ops/errors', adminToken);
      note('admin_ops_errors', Array.isArray(opsErrors.outbox), `outbox errors: ${opsErrors.outbox.length}`);
      const rounds = await getJson<Array<{ id: string }>>('/v1/admin/games/rounds?limit=1', adminToken);
      if (rounds[0]) {
        const round = await getJson<{ can_assign_winner: boolean }>(
          `/v1/admin/games/rounds/${rounds[0].id}`,
          adminToken,
        );
        note('admin_round_investigation', round.can_assign_winner === false, `round ${rounds[0].id}`);
      } else {
        note('admin_round_investigation', true, 'живых раундов пока нет');
      }
      const tonOps = await getJson<Array<{ id: string }>>('/v1/admin/finance/ton/operations?limit=1', adminToken);
      if (tonOps[0]) {
        const ton = await getJson<{ can_mark_paid: boolean }>(
          `/v1/admin/finance/ton/operations/${tonOps[0].id}`,
          adminToken,
        );
        note('admin_ton_investigation', ton.can_mark_paid === false, `operation ${tonOps[0].id}`);
      } else {
        note('admin_ton_investigation', true, 'живых TON-операций пока нет');
      }
      const gifts = await getJson<Array<{ id: string }>>('/v1/admin/gifts?limit=1', adminToken);
      if (gifts[0]) {
        const gift = await getJson<{ can_simulate_transfer: boolean }>(`/v1/admin/gifts/${gifts[0].id}`, adminToken);
        note('admin_gift_investigation', gift.can_simulate_transfer === false, `gift ${gifts[0].id}`);
      } else {
        note('admin_gift_investigation', true, 'живых подарков пока нет');
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      note('admin_order', false, detail);
      note('admin_ops_errors', false, detail);
    }
  } else {
    note('admin_order', false, 'ADMIN_SEED_PASSWORD не задан');
  }

  note(
    'manual_telegram_pay',
    true,
    'Нажатие Pay в клиенте Telegram остаётся ручным шагом: бот и HTTPS Mini App должны быть открыты в Telegram.',
  );

  printSummary(checks);
  if (checks.some((row) => !row.ok && row.id !== 'manual_telegram_pay')) {
    process.exitCode = 1;
  }
}

async function loginAdmin(): Promise<string> {
  const login = await postJson<{
    status: string;
    token?: string;
    challenge_token?: string;
    secret?: string;
  }>('/v1/admin/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });

  if (login.status === 'authenticated' && login.token) return login.token;
  if (!login.challenge_token) throw new Error('Админ-логин не вернул challenge');

  let secret = login.secret;
  if (!secret) {
    const { db, sql } = createDb();
    try {
      const [admin] = await db.select().from(adminUsers).where(eq(adminUsers.email, ADMIN_EMAIL)).limit(1);
      if (!admin?.totpSecretEncrypted) throw new Error('TOTP ещё не привязан. Войдите в админку и завершите setup.');
      secret = decryptSecret(admin.totpSecretEncrypted);
    } finally {
      await sql.end({ timeout: 5 });
    }
  }

  const verified = await postJson<{ status: string; token: string }>('/v1/admin/auth/totp', {
    challenge_token: login.challenge_token,
    code: generateTotp(secret, Math.floor(Date.now() / 1000)),
  });
  if (!verified.token) throw new Error('TOTP не выдал сессию');
  return verified.token;
}

async function getJson<T>(pathName: string, token?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${BASE}${pathName}`, { headers });
  const body = (await response.json()) as { data?: T; error?: { message?: string } };
  if (!response.ok || body.data === undefined) {
    throw new Error(body.error?.message || `${pathName} ${response.status}`);
  }
  return body.data;
}

async function postJson<T>(
  pathName: string,
  payload: unknown,
  token?: string,
  idempotencyKey?: string,
  internalToken?: string,
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  if (internalToken) headers['X-Internal-Token'] = internalToken;
  const response = await fetch(`${BASE}${pathName}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const body = (await response.json()) as { data?: T; error?: { message?: string } };
  if (!response.ok || body.data === undefined) {
    throw new Error(body.error?.message || `${pathName} ${response.status}`);
  }
  return body.data;
}

function printSummary(checks: Check[]) {
  const failed = checks.filter((row) => !row.ok);
  console.log(`\nИтог: ${checks.length - failed.length}/${checks.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
