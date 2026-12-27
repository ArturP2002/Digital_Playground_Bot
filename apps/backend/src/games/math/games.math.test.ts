import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  cancelBallRound,
  computeBallPool,
  computeDuelPool,
  computeGameFee,
  computeRocketPool,
  pickDuelWinner,
  refundDuelOnCancel,
  settleBallRound,
  settleRocketRound,
  winChanceHundredths,
} from './index';

const TON = 1_000_000_000n;

describe('game math', () => {
  it('computes duel pool, chances and a single winner from the TZ example', () => {
    const pool = computeDuelPool(2n * TON, 1n * TON);
    assert.equal(pool.bankNanotons, 3n * TON);
    assert.equal(pool.feeNanotons, 120_000_000n);
    assert.equal(pool.prizeNanotons, 2_880_000_000n);
    assert.equal(winChanceHundredths(2n * TON, 3n * TON), 6667);
    assert.equal(winChanceHundredths(1n * TON, 3n * TON), 3333);
    assert.equal(pickDuelWinner(2n * TON, 1n * TON, 0n), 'A');
    assert.equal(pickDuelWinner(2n * TON, 1n * TON, 2n * TON - 1n), 'A');
    assert.equal(pickDuelWinner(2n * TON, 1n * TON, 2n * TON), 'B');
  });

  it('refunds both duel stakes without a fee on cancel', () => {
    const refund = refundDuelOnCancel(2n * TON, 1n * TON);
    assert.equal(refund.feeNanotons, 0n);
    assert.equal(refund.refundANanotons, 2n * TON);
    assert.equal(refund.refundBNanotons, 1n * TON);
  });

  it('pays rocket cashouts by weight from the prize pool, not stake times multiplier', () => {
    const stakes = [
      { playerId: 'p1', stakeNanotons: TON },
      { playerId: 'p2', stakeNanotons: TON },
      { playerId: 'p3', stakeNanotons: TON },
      { playerId: 'p4', stakeNanotons: TON },
    ];
    const settled = settleRocketRound(stakes, [
      { playerId: 'p1', multiplierMilli: 1500n },
      { playerId: 'p2', multiplierMilli: 2000n },
      { playerId: 'p3', multiplierMilli: 3000n },
    ]);
    assert.equal(settled.kind, 'paid');
    if (settled.kind !== 'paid') return;
    assert.equal(settled.feeNanotons, 160_000_000n);
    assert.equal(settled.prizeNanotons, 3_840_000_000n);
    const payouts = Object.fromEntries(settled.payouts.map((item) => [item.playerId, item.payoutNanotons]));
    assert.equal(payouts.p1, 886_153_846n);
    assert.equal(payouts.p2, 1_181_538_462n);
    assert.equal(payouts.p3, 1_772_307_692n);
    assert.equal(payouts.p4, undefined);
    const paid = settled.payouts.reduce((sum, item) => sum + item.payoutNanotons, 0n);
    assert.equal(paid, settled.prizeNanotons);
    assert.notEqual(payouts.p1, 1_500_000_000n);
  });

  it('refunds rocket stakes in full when nobody cashed out', () => {
    const settled = settleRocketRound(
      [
        { playerId: 'a', stakeNanotons: TON },
        { playerId: 'b', stakeNanotons: 2n * TON },
      ],
      [],
    );
    assert.equal(settled.kind, 'refund');
    if (settled.kind !== 'refund') return;
    assert.equal(settled.feeNanotons, 0n);
    assert.deepEqual(
      settled.refunds.map((item) => item.refundNanotons),
      [TON, 2n * TON],
    );
  });

  it('takes the ball fee only from new bets and carries jackpot without a second fee', () => {
    const round1 = settleBallRound(0n, 10n * TON, []);
    assert.equal(round1.pool.feeNanotons, 400_000_000n);
    assert.equal(round1.pool.prizeNanotons, 9_600_000_000n);
    assert.equal(round1.jackpotOutNanotons, 9_600_000_000n);
    assert.equal(round1.payouts.length, 0);

    const round2 = settleBallRound(round1.jackpotOutNanotons, 5n * TON, []);
    assert.equal(round2.pool.feeNanotons, 200_000_000n);
    assert.equal(round2.pool.prizeNanotons, 14_400_000_000n);
    assert.equal(round2.jackpotOutNanotons, 14_400_000_000n);

    const round3 = settleBallRound(round2.jackpotOutNanotons, 8n * TON, [
      { playerId: 'w1', stakeOnWinningSectorNanotons: 3n * TON },
      { playerId: 'w2', stakeOnWinningSectorNanotons: 5n * TON },
    ]);
    assert.equal(round3.pool.feeNanotons, 320_000_000n);
    assert.equal(round3.pool.prizeNanotons, 22_080_000_000n);
    assert.equal(round3.jackpotOutNanotons, 0n);
    const paid = round3.payouts.reduce((sum, item) => sum + item.payoutNanotons, 0n);
    assert.equal(paid, 22_080_000_000n);
    assert.equal(round3.payouts.find((item) => item.playerId === 'w1')?.payoutNanotons, 8_280_000_000n);
    assert.equal(round3.payouts.find((item) => item.playerId === 'w2')?.payoutNanotons, 13_800_000_000n);
  });

  it('does not charge a ball fee on carried jackpot when new bets are zero', () => {
    const pool = computeBallPool(9_600_000_000n, 0n);
    assert.equal(pool.feeNanotons, 0n);
    assert.equal(pool.prizeNanotons, 9_600_000_000n);
  });

  it('cancels a ball round by refunding only new bets and keeping jackpot', () => {
    const cancelled = cancelBallRound(9_600_000_000n, 5n * TON);
    assert.equal(cancelled.refundNanotons, 5n * TON);
    assert.equal(cancelled.jackpotOutNanotons, 9_600_000_000n);
    assert.equal(cancelled.feeNanotons, 0n);
  });

  it('keeps rocket prize math independent of cashout multipliers', () => {
    const pool = computeRocketPool(4n * TON);
    assert.equal(pool.prizeNanotons, 3_840_000_000n);
  });

  it('rejects a fee rate above 100% and a duel chance above the bank', () => {
    assert.throws(() => computeGameFee(2n, 20_000n), /feeBps/);
    assert.throws(() => computeDuelPool(1n, 1n, 20_000n), /feeBps/);
    assert.equal(computeGameFee(2n, 10_000n), 2n);
    assert.throws(() => winChanceHundredths(5n, 3n), /stakeNanotons/);
    assert.equal(winChanceHundredths(3n, 3n), 10_000);
  });
});
