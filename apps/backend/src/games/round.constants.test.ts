import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { gameTestOverridesAllowed, readEnvInt, readOptionalEnvInt } from './round.constants';

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_CRASH = process.env.ROCKET_CRASH_MS;

afterEach(() => {
  if (ORIGINAL_NODE_ENV === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  if (ORIGINAL_CRASH === undefined) delete process.env.ROCKET_CRASH_MS;
  else process.env.ROCKET_CRASH_MS = ORIGINAL_CRASH;
});

describe('game test env overrides', () => {
  it('are ignored in production and staging', () => {
    process.env.ROCKET_CRASH_MS = '450';
    process.env.NODE_ENV = 'production';
    assert.equal(gameTestOverridesAllowed(), false);
    assert.equal(readEnvInt('ROCKET_CRASH_MS', 1800), 1800);
    assert.equal(readOptionalEnvInt('ROCKET_CRASH_MS'), null);

    process.env.NODE_ENV = 'staging';
    assert.equal(readEnvInt('ROCKET_CRASH_MS', 1800), 1800);
  });

  it('still apply outside production-like environments', () => {
    process.env.NODE_ENV = 'test';
    process.env.ROCKET_CRASH_MS = '450';
    assert.equal(readEnvInt('ROCKET_CRASH_MS', 1800), 450);
    assert.equal(readOptionalEnvInt('ROCKET_CRASH_MS'), 450);
  });
});
