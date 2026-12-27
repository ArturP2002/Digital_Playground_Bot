import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readSettingNanotons } from './nanotons';

describe('readSettingNanotons', () => {
  it('reads integer strings and safe integers', () => {
    assert.equal(readSettingNanotons('1000000000', 1n), 1_000_000_000n);
    assert.equal(readSettingNanotons(42, 1n), 42n);
  });

  it('rejects unsafe JS numbers instead of losing precision', () => {
    assert.equal(readSettingNanotons(Number.MAX_SAFE_INTEGER + 1, 7n), 7n);
  });
});
