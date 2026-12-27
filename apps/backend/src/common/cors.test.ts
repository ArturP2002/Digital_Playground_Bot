import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveCorsOrigins } from './cors';

describe('resolveCorsOrigins', () => {
  it('returns the explicit allowlist', () => {
    assert.deepEqual(resolveCorsOrigins({ CORS_ORIGIN: 'https://app.example, https://admin.example' }), [
      'https://app.example',
      'https://admin.example',
    ]);
  });

  it('requires CORS_ORIGIN even when NODE_ENV is unset', () => {
    assert.throws(() => resolveCorsOrigins({}), /CORS_ORIGIN/);
  });

  it('requires CORS_ORIGIN in production', () => {
    assert.throws(() => resolveCorsOrigins({ NODE_ENV: 'production' }), /CORS_ORIGIN/);
  });

  it('rejects a wildcard origin', () => {
    assert.throws(() => resolveCorsOrigins({ CORS_ORIGIN: '*' }), /CORS_ORIGIN/);
  });
});
