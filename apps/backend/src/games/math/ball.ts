/**
 * Математика «Игры с шаром»: 6 секторов, комиссия только с новых ставок,
 * переносимый Jackpot.escrow без повторной комиссии.
 */

import { assertNonNegativeNanotons, computeGameFee, GAME_FEE_BPS } from './fee';

export type BallSector = 1 | 2 | 3 | 4 | 5 | 6;

export const BALL_SECTORS: readonly BallSector[] = [1, 2, 3, 4, 5, 6];

export interface BallPoolBreakdown {
  jackpotInNanotons: bigint;
  newBetsNanotons: bigint;
  feeNanotons: bigint;
  prizeNanotons: bigint;
}

export interface BallSectorStakeShare {
  playerId: string;
  stakeOnWinningSectorNanotons: bigint;
}

export interface BallPayoutShare {
  playerId: string;
  payoutNanotons: bigint;
  stakeOnWinningSectorNanotons: bigint;
}

export interface BallSettlement {
  pool: BallPoolBreakdown;
  winningSectorStakeNanotons: bigint;
  payouts: BallPayoutShare[];
  jackpotOutNanotons: bigint;
}

/** F_t = floor(0.04 · B_t), P_t = J_{t-1} + B_t − F_t. */
export function computeBallPool(
  jackpotInNanotons: bigint,
  newBetsNanotons: bigint,
  feeBps: bigint = GAME_FEE_BPS,
): BallPoolBreakdown {
  assertNonNegativeNanotons(jackpotInNanotons, 'jackpotInNanotons');
  assertNonNegativeNanotons(newBetsNanotons, 'newBetsNanotons');
  const feeNanotons = computeGameFee(newBetsNanotons, feeBps);
  return {
    jackpotInNanotons,
    newBetsNanotons,
    feeNanotons,
    prizeNanotons: jackpotInNanotons + newBetsNanotons - feeNanotons,
  };
}

/**
 * payout_i = floor(P · stake_i / W), остаток — largest remainder.
 * Если W = 0 — пустой список.
 */
export function distributeBallPayouts(
  prizeNanotons: bigint,
  winners: BallSectorStakeShare[],
): BallPayoutShare[] {
  assertNonNegativeNanotons(prizeNanotons, 'prizeNanotons');
  if (winners.length === 0) return [];

  let totalW = 0n;
  for (const winner of winners) {
    assertNonNegativeNanotons(winner.stakeOnWinningSectorNanotons, 'stakeOnWinningSectorNanotons');
    totalW += winner.stakeOnWinningSectorNanotons;
  }
  if (totalW <= 0n) return [];

  const shares = winners.map((winner, index) => {
    const numerator = prizeNanotons * winner.stakeOnWinningSectorNanotons;
    return {
      playerId: winner.playerId,
      payoutNanotons: numerator / totalW,
      stakeOnWinningSectorNanotons: winner.stakeOnWinningSectorNanotons,
      remainder: numerator % totalW,
      index,
    };
  });

  let leftover = prizeNanotons - shares.reduce((sum, share) => sum + share.payoutNanotons, 0n);

  const order = [...shares].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder > a.remainder ? 1 : -1;
    if (a.playerId < b.playerId) return -1;
    if (a.playerId > b.playerId) return 1;
    return a.index - b.index;
  });

  for (let i = 0; leftover > 0n; i += 1) {
    order[i % order.length].payoutNanotons += 1n;
    leftover -= 1n;
  }

  return shares.map(({ playerId, payoutNanotons, stakeOnWinningSectorNanotons }) => ({
    playerId,
    payoutNanotons,
    stakeOnWinningSectorNanotons,
  }));
}

/** Если на сектор никто не ставил — J_t = P_t; иначе банк обнуляется. */
export function nextBallJackpot(prizeNanotons: bigint, winningSectorStakeNanotons: bigint): bigint {
  assertNonNegativeNanotons(prizeNanotons, 'prizeNanotons');
  assertNonNegativeNanotons(winningSectorStakeNanotons, 'winningSectorStakeNanotons');
  return winningSectorStakeNanotons > 0n ? 0n : prizeNanotons;
}

export function settleBallRound(
  jackpotInNanotons: bigint,
  newBetsNanotons: bigint,
  winners: BallSectorStakeShare[],
  feeBps: bigint = GAME_FEE_BPS,
): BallSettlement {
  const pool = computeBallPool(jackpotInNanotons, newBetsNanotons, feeBps);
  const winningSectorStakeNanotons = winners.reduce(
    (sum, winner) => sum + winner.stakeOnWinningSectorNanotons,
    0n,
  );
  const payouts = distributeBallPayouts(pool.prizeNanotons, winners);
  return {
    pool,
    winningSectorStakeNanotons,
    payouts,
    jackpotOutNanotons: nextBallJackpot(pool.prizeNanotons, winningSectorStakeNanotons),
  };
}

/** Отмена раунда возвращает только новые ставки; jackpot сохраняется. */
export function cancelBallRound(
  jackpotInNanotons: bigint,
  newBetsNanotons: bigint,
): { refundNanotons: bigint; jackpotOutNanotons: bigint; feeNanotons: 0n } {
  assertNonNegativeNanotons(jackpotInNanotons, 'jackpotInNanotons');
  assertNonNegativeNanotons(newBetsNanotons, 'newBetsNanotons');
  return {
    refundNanotons: newBetsNanotons,
    jackpotOutNanotons: jackpotInNanotons,
    feeNanotons: 0n,
  };
}

export function assertBallSector(value: number): BallSector {
  if (value === 1 || value === 2 || value === 3 || value === 4 || value === 5 || value === 6) {
    return value;
  }
  throw new Error('sector must be an integer in 1..6');
}
