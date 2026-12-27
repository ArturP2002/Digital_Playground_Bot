import {
  redisUrlHasPassword,
  resolveDatabaseUrl,
  resolveRedisUrl,
} from './connections';
import { resolveCorsOrigins } from './cors';

const PLACEHOLDER_RE = /replace_with|your_telegram|your-mini-app|example\.com/i;

const FAKE_FLAGS = [
  'TON_FAKE_CHAIN',
  'GIFT_FAKE_CUSTODY',
  'NOTIFICATION_FAKE_DM',
] as const;

export function nodeEnvName(env: NodeJS.ProcessEnv = process.env): string {
  return env.NODE_ENV?.trim().toLowerCase() ?? '';
}

export function isProductionLike(env: NodeJS.ProcessEnv = process.env): boolean {
  const nodeEnv = nodeEnvName(env);
  return nodeEnv === 'production' || nodeEnv === 'staging';
}

export function resolveTonNetwork(env: NodeJS.ProcessEnv = process.env): 'testnet' | 'mainnet' {
  const network = (env.TON_NETWORK || 'testnet').trim().toLowerCase();
  if (network === 'mainnet') return 'mainnet';
  if (network === 'testnet' || network === '') return 'testnet';
  throw new Error('TON_NETWORK должен быть testnet или mainnet');
}

/** Mainnet открывается только после проверки хранения активов и правового режима. */
export function assertMainnetGate(env: NodeJS.ProcessEnv = process.env): void {
  if (resolveTonNetwork(env) !== 'mainnet') {
    return;
  }
  const gate = env.MAINNET_GATE?.trim().toLowerCase();
  const legal = env.MAINNET_LEGAL_APPROVED?.trim();
  const custody = env.MAINNET_CUSTODY_VERIFIED?.trim();
  if (gate !== 'open' || legal !== '1' || custody !== '1') {
    throw new Error(
      'TON mainnet закрыт до правового gate и проверки хранения активов. Оставьте TON_NETWORK=testnet.',
    );
  }
}

export function assertRuntimeConfig(env: NodeJS.ProcessEnv = process.env): void {
  resolveCorsOrigins(env);
  assertMainnetGate(env);
  resolveDatabaseUrl(env);

  if (!isProductionLike(env)) {
    return;
  }

  const redisUrl = resolveRedisUrl(env);
  if (!redisUrl) {
    throw new Error('В staging/production нужен REDIS_URL');
  }
  if (!env.REDIS_PASSWORD?.trim() && !redisUrlHasPassword(redisUrl)) {
    throw new Error('В staging/production Redis должен быть с паролем');
  }

  const seedDemo = env.SEED_DEMO?.trim().toLowerCase();
  if (seedDemo === '1' || seedDemo === 'true' || seedDemo === 'yes') {
    throw new Error('SEED_DEMO запрещён в staging/production');
  }

  for (const flag of FAKE_FLAGS) {
    if (env[flag]?.trim() === '1') {
      throw new Error(`${flag} запрещён в staging/production`);
    }
  }

  const miniAppUrl = env.MINI_APP_URL?.trim() ?? '';
  if (!miniAppUrl.startsWith('https://') || PLACEHOLDER_RE.test(miniAppUrl)) {
    throw new Error('MINI_APP_URL в staging/production должен быть боевым HTTPS URL');
  }

  const corsOrigin = env.CORS_ORIGIN?.trim() ?? '';
  if (PLACEHOLDER_RE.test(corsOrigin)) {
    throw new Error('Задайте боевой CORS_ORIGIN');
  }

  if (env.TON_WORKERS_ENABLED?.trim() !== '0') {
    for (const key of ['TON_DEPOSIT_ADDRESS', 'TON_HOT_WALLET_MNEMONIC']) {
      const value = env[key]?.trim() ?? '';
      if (!value || PLACEHOLDER_RE.test(value)) {
        throw new Error(`Задайте ${key} для TON workers`);
      }
    }
  }

  for (const key of [
    'BOT_TOKEN',
    'INTERNAL_API_TOKEN',
    'STARS_REFUND_TOKEN',
    'ADMIN_TOTP_KEY',
    'ADMIN_CHALLENGE_SECRET',
    'ADMIN_SEED_PASSWORD',
    'METRICS_TOKEN',
  ]) {
    const value = env[key]?.trim() ?? '';
    if (!value || PLACEHOLDER_RE.test(value)) {
      throw new Error(`Задайте боевой секрет ${key}`);
    }
  }

  const dbPassword = resolveDatabasePassword(env);
  if (!dbPassword || PLACEHOLDER_RE.test(dbPassword)) {
    throw new Error('Задайте боевой секрет POSTGRES_PASSWORD');
  }
}

function resolveDatabasePassword(env: NodeJS.ProcessEnv): string {
  const direct = env.POSTGRES_PASSWORD?.trim() ?? '';
  if (direct) {
    return direct;
  }
  try {
    return decodeURIComponent(new URL(resolveDatabaseUrl(env)).password);
  } catch {
    return '';
  }
}

export function resolveThrottleLimit(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number(env.THROTTLE_LIMIT || 120);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 120;
}

export function resolveTrustProxyHops(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.TRUST_PROXY?.trim();
  if (!raw || raw === '0' || raw.toLowerCase() === 'false') {
    return isProductionLike(env) ? 2 : 0;
  }
  if (raw === '1' || raw.toLowerCase() === 'true') {
    return isProductionLike(env) ? 2 : 1;
  }
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return 0;
}
