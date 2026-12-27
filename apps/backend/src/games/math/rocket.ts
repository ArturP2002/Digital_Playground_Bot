/**
 * Математика Ракеты. Выплата — доля призового фонда по весу, не «ставка × множитель».
 */

import {
  assertNonNegativeNanotons,
  assertPositiveNanotons,
  computeGameFee,
  GAME_FEE_BPS,
} from './fee';

/** Множитель в тысячных: 1000 = ×1.00, 1500 = ×1.50. */
export type MultiplierMilli = bigint;

export interface RocketPoolBreakdown {
  bankNanotons: bigint;
  feeNanotons: bigint;
  prizeNanotons: bigint;
}

export interface RocketCashoutWeight {
  playerId: string;
  stakeNanotons: bigint;
  multiplierMilli: MultiplierMilli;
  weight: bigint;
}

export interface RocketPayoutShare {
  playerId: string;
  payoutNanotons: bigint;
  weight: bigint;
  multiplierMilli: MultiplierMilli;
}

export interface RocketStakeRefund {
  playerId: string;
  refundNanotons: bigint;
}

export type RocketSettlement =
  | {
      kind: 'refund';
      feeNanotons: 0n;
      prizeNanotons: 0n;
      refunds: RocketStakeRefund[];
      payouts: [];
    }
  | {
      kind: 'paid';
      feeNanotons: bigint;
      prizeNanotons: bigint;
      refunds: [];
      payouts: RocketPayoutShare[];
    };

/** P = B − floor(B · fee). */
export function computeRocketPool(
  bankNanotons: bigint,
  feeBps: bigint = GAME_FEE_BPS,
): RocketPoolBreakdown {
  assertNonNegativeNanotons(bankNanotons, 'bankNanotons');
  const feeNanotons = computeGameFee(bankNanotons, feeBps);
  return {
    bankNanotons,
    feeNanotons,
    prizeNanotons: bankNanotons - feeNanotons,
  };
}

/** w_i = s_i · m_i, m в тысячных. */
export function cashoutWeight(stakeNanotons: bigint, multiplierMilli: MultiplierMilli): bigint {
  assertPositiveNanotons(stakeNanotons, 'stakeNanotons');
  assertMultiplierMilli(multiplierMilli);
  return stakeNanotons * multiplierMilli;
}

/**
 * Оценка доли P (не окончательная выплата).
 * floor(prize · selfWeight / (selfWeight + otherWeightsSum)).
 */
export function estimatePayoutNanotons(
  prizeNanotons: bigint,
  selfWeight: bigint,
  otherWeightsSum: bigint,
): bigint {
  assertNonNegativeNanotons(prizeNanotons, 'prizeNanotons');
  if (selfWeight < 0n) {
    throw new Error('selfWeight must be a non-negative integer');
  }
  if (otherWeightsSum < 0n) {
    throw new Error('otherWeightsSum must be a non-negative integer');
  }
  if (selfWeight <= 0n) return 0n;
  const total = selfWeight + otherWeightsSum;
  if (total <= 0n) return 0n;
  return (prizeNanotons * selfWeight) / total;
}

/**
 * payout_i = floor(P · w_i / Σ w), остаток — largest remainder по playerId.
 */
export function distributeRocketPayouts(
  prizeNanotons: bigint,
  cashouts: RocketCashoutWeight[],
): RocketPayoutShare[] {
  assertNonNegativeNanotons(prizeNanotons, 'prizeNanotons');
  if (cashouts.length === 0) return [];

  let totalWeight = 0n;
  for (const cashout of cashouts) {
    if (cashout.weight < 0n) {
      throw new Error('weight must be a non-negative integer');
    }
    totalWeight += cashout.weight;
  }
  if (totalWeight <= 0n) {
    return cashouts.map((cashout) => ({
      playerId: cashout.playerId,
      payoutNanotons: 0n,
      weight: cashout.weight,
      multiplierMilli: cashout.multiplierMilli,
    }));
  }

  const shares = cashouts.map((cashout, index) => {
    const numerator = prizeNanotons * cashout.weight;
    return {
      playerId: cashout.playerId,
      payoutNanotons: numerator / totalWeight,
      weight: cashout.weight,
      multiplierMilli: cashout.multiplierMilli,
      remainder: numerator % totalWeight,
      index,
    };
  });

  const allocated = shares.reduce((sum, share) => sum + share.payoutNanotons, 0n);
  let leftover = prizeNanotons - allocated;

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

  return shares.map(({ playerId, payoutNanotons, weight, multiplierMilli }) => ({
    playerId,
    payoutNanotons,
    weight,
    multiplierMilli,
  }));
}

export interface RocketStake {
  playerId: string;
  stakeNanotons: bigint;
}

/**
 * Итог раунда: при 0 фиксаций — полный возврат без комиссии;
 * иначе комиссия только с банка новых ставок.
 */
export function settleRocketRound(
  stakes: RocketStake[],
  cashouts: Array<{ playerId: string; multiplierMilli: MultiplierMilli }>,
  feeBps: bigint = GAME_FEE_BPS,
): RocketSettlement {
  const stakeByPlayer = new Map<string, bigint>();
  let bankNanotons = 0n;
  for (const stake of stakes) {
    assertPositiveNanotons(stake.stakeNanotons, 'stakeNanotons');
    if (stakeByPlayer.has(stake.playerId)) {
      throw new Error('duplicate rocket stake');
    }
    stakeByPlayer.set(stake.playerId, stake.stakeNanotons);
    bankNanotons += stake.stakeNanotons;
  }

  if (cashouts.length === 0) {
    return {
      kind: 'refund',
      feeNanotons: 0n,
      prizeNanotons: 0n,
      refunds: stakes.map((stake) => ({
        playerId: stake.playerId,
        refundNanotons: stake.stakeNanotons,
      })),
      payouts: [],
    };
  }

  const seen = new Set<string>();
  const weights: RocketCashoutWeight[] = cashouts.map((cashout) => {
    if (seen.has(cashout.playerId)) {
      throw new Error('duplicate rocket cashout');
    }
    seen.add(cashout.playerId);
    const stakeNanotons = stakeByPlayer.get(cashout.playerId);
    if (stakeNanotons === undefined) {
      throw new Error('cashout without stake');
    }
    return {
      playerId: cashout.playerId,
      stakeNanotons,
      multiplierMilli: cashout.multiplierMilli,
      weight: cashoutWeight(stakeNanotons, cashout.multiplierMilli),
    };
  });

  const pool = computeRocketPool(bankNanotons, feeBps);
  return {
    kind: 'paid',
    feeNanotons: pool.feeNanotons,
    prizeNanotons: pool.prizeNanotons,
    refunds: [],
    payouts: distributeRocketPayouts(pool.prizeNanotons, weights),
  };
}

function assertMultiplierMilli(value: bigint): void {
  if (value < 1000n) {
    throw new Error('multiplierMilli must be an integer ≥ 1000');
  }
}
