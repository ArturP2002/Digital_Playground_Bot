import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveDatabaseUrl, resolveRedisUrl } from './connections';
import {
  assertMainnetGate,
  assertRuntimeConfig,
  resolveTonNetwork,
  resolveTrustProxyHops,
} from './runtime-config';

const base = {
  CORS_ORIGIN: 'https://app.example.test',
  DATABASE_URL: 'postgres://playground:playground@localhost:5437/digital_playground',
};

const productionSecrets = {
  ...base,
  NODE_ENV: 'production',
  REDIS_URL: 'redis://:prod-redis-password@localhost:6381',
  REDIS_PASSWORD: 'prod-redis-password',
  MINI_APP_URL: 'https://app.example.test',
  BOT_TOKEN: 'prod-bot-token-value',
  INTERNAL_API_TOKEN: 'prod-internal-token',
  STARS_REFUND_TOKEN: 'prod-refund-token',
  ADMIN_TOTP_KEY: 'prod-totp-key',
  ADMIN_CHALLENGE_SECRET: 'prod-challenge-secret',
  ADMIN_SEED_PASSWORD: 'prod-admin-password',
  METRICS_TOKEN: 'prod-metrics-token',
  POSTGRES_PASSWORD: 'prod-db-password',
  TON_WORKERS_ENABLED: '0',
};

describe('runtime config', () => {
  it('defaults TON network to testnet', () => {
    assert.equal(resolveTonNetwork({}), 'testnet');
  });

  it('keeps mainnet closed without the legal and custody gate', () => {
    assert.throws(() => assertMainnetGate({ TON_NETWORK: 'mainnet' }), /mainnet закрыт/);
    assert.throws(
      () =>
        assertMainnetGate({
          TON_NETWORK: 'mainnet',
          MAINNET_GATE: 'open',
          MAINNET_LEGAL_APPROVED: '1',
        }),
      /mainnet закрыт/,
    );
  });

  it('opens mainnet only when all gate flags are set', () => {
    assert.doesNotThrow(() =>
      assertMainnetGate({
        TON_NETWORK: 'mainnet',
        MAINNET_GATE: 'open',
        MAINNET_LEGAL_APPROVED: '1',
        MAINNET_CUSTODY_VERIFIED: '1',
      }),
    );
  });

  it('allows local testnet without production secrets', () => {
    assert.doesNotThrow(() => assertRuntimeConfig({ ...base, TON_NETWORK: 'testnet' }));
  });

  it('rejects fake chain and demo seed in production', () => {
    assert.throws(
      () =>
        assertRuntimeConfig({
          ...productionSecrets,
          TON_FAKE_CHAIN: '1',
        }),
      /TON_FAKE_CHAIN/,
    );
    assert.throws(
      () =>
        assertRuntimeConfig({
          ...productionSecrets,
          SEED_DEMO: '1',
        }),
      /SEED_DEMO/,
    );
  });

  it('rejects placeholder Mini App URL and Redis without a password in production', () => {
    assert.throws(
      () =>
        assertRuntimeConfig({
          ...productionSecrets,
          MINI_APP_URL: 'https://app.example.com',
        }),
      /MINI_APP_URL/,
    );
    assert.throws(
      () =>
        assertRuntimeConfig({
          ...productionSecrets,
          REDIS_URL: 'redis://localhost:6381',
          REDIS_PASSWORD: '',
        }),
      /паролем/,
    );
  });

  it('encodes database and redis passwords and trusts two proxy hops in production', () => {
    assert.equal(
      resolveDatabaseUrl({
        POSTGRES_HOST: 'postgres',
        POSTGRES_USER: 'play user',
        POSTGRES_PASSWORD: 'p@ss:word',
        POSTGRES_DB: 'digital_playground',
      }),
      'postgres://play%20user:p%40ss%3Aword@postgres:5432/digital_playground',
    );
    assert.equal(
      resolveRedisUrl({
        REDIS_HOST: 'redis',
        REDIS_PASSWORD: 'r@dis',
      }),
      'redis://:r%40dis@redis:6379',
    );
    assert.equal(resolveTrustProxyHops({ NODE_ENV: 'production' }), 2);
    assert.equal(resolveTrustProxyHops({ NODE_ENV: 'production', TRUST_PROXY: '1' }), 2);
    assert.equal(resolveTrustProxyHops({ NODE_ENV: 'production', TRUST_PROXY: '2' }), 2);
    assert.equal(resolveTrustProxyHops({ TRUST_PROXY: '0' }), 0);
  });
});
