import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commitHash, unbiasedRoll, verifyCommit } from './fairness';
import { pickDuelWinner } from './math/duel';

describe('commit-reveal fairness', () => {
  it('commits and verifies the secret after reveal', () => {
    const secret = 'aa'.repeat(32);
    const nonce = 'bb'.repeat(16);
    const hash = commitHash(secret, nonce, 'duel-v1');
    assert.equal(verifyCommit(secret, nonce, 'duel-v1', hash), true);
    assert.equal(verifyCommit('cc'.repeat(32), nonce, 'duel-v1', hash), false);
  });

  it('draws an unbiased roll inside [0, A+B) and picks a single winner', () => {
    const stakeA = 2_000_000_000n;
    const stakeB = 1_000_000_000n;
    const total = stakeA + stakeB;
    const roll = unbiasedRoll('secret', 'nonce', 'duel-v1', `${stakeA}:${stakeB}`, total);
    assert.equal(roll >= 0n && roll < total, true);
    const winner = pickDuelWinner(stakeA, stakeB, roll);
    assert.equal(winner === 'A' || winner === 'B', true);
    const again = unbiasedRoll('secret', 'nonce', 'duel-v1', `${stakeA}:${stakeB}`, total);
    assert.equal(again, roll);
  });
});
