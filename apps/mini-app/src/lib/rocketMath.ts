/**
 * Клиентская оценка Ракеты для demo и UI. Канонический расчёт — `apps/backend/src/games/math`.
 * Целочисленные nanotons, комиссия 4%, веса по коэффициенту фиксации.
 * Выплата = доля призового фонда по весу, не «ставка × множитель».
 */

import { GAME_FEE_BPS } from './duelMath';

/** Множитель в тысячных: 1000 = ×1.00, 1500 = ×1.50. */
export type MultiplierMilli = number;

export interface RocketPoolBreakdown {
  /** B = Σ s_i */
  bankNanotons: number;
  /** floor(B · fee_bps / 10_000) */
  feeNanotons: number;
  /** P = B − fee */
  prizeNanotons: number;
}

export interface RocketCashoutWeight {
  playerId: string;
  stakeNanotons: number;
  /** Коэффициент веса на момент фиксации (milli). */
  multiplierMilli: MultiplierMilli;
  /** w = stake · milli (масштаб совпадает у всех — для пропорций). */
  weight: number;
}

export interface RocketPayoutShare {
  playerId: string;
  payoutNanotons: number;
  weight: number;
  multiplierMilli: MultiplierMilli;
}

/** Призовой фонд: P = B − floor(B · 0.04). */
export function computeRocketPool(bankNanotons: number): RocketPoolBreakdown {
  assertNonNegativeInteger(bankNanotons, 'bankNanotons');
  const feeNanotons = Math.floor((bankNanotons * GAME_FEE_BPS) / 10_000);
  return {
    bankNanotons,
    feeNanotons,
    prizeNanotons: bankNanotons - feeNanotons,
  };
}

/** Вес фиксации: w_i = s_i · m_i (m в тысячных, без деления — отменяется в пропорции). */
export function cashoutWeight(
  stakeNanotons: number,
  multiplierMilli: MultiplierMilli,
): number {
  assertPositiveStake(stakeNanotons);
  assertMultiplierMilli(multiplierMilli);
  return stakeNanotons * multiplierMilli;
}

/**
 * Оценка выплаты (не окончательная): доля P при текущем наборе весов,
 * если добавить (или заменить) свой вес.
 * BigInt: prize · weight может выходить за Number.MAX_SAFE_INTEGER.
 */
export function estimatePayoutNanotons(
  prizeNanotons: number,
  selfWeight: number,
  otherWeightsSum: number,
): number {
  assertNonNegativeInteger(prizeNanotons, 'prizeNanotons');
  if (!Number.isInteger(selfWeight) || selfWeight < 0) {
    throw new Error('selfWeight must be a non-negative integer');
  }
  if (!Number.isInteger(otherWeightsSum) || otherWeightsSum < 0) {
    throw new Error('otherWeightsSum must be a non-negative integer');
  }
  if (selfWeight <= 0) return 0;
  const total = BigInt(selfWeight) + BigInt(otherWeightsSum);
  if (total <= 0n) return 0;
  return Number((BigInt(prizeNanotons) * BigInt(selfWeight)) / total);
}

/**
 * Финальные выплаты: payout_i = floor(P · w_i / Σ w),
 * остаток округления — largest remainder (детерминированно по playerId).
 * Произведение prize · weight считаем в BigInt (иначе теряется точность).
 */
export function distributeRocketPayouts(
  prizeNanotons: number,
  cashouts: RocketCashoutWeight[],
): RocketPayoutShare[] {
  assertNonNegativeInteger(prizeNanotons, 'prizeNanotons');
  if (cashouts.length === 0) return [];

  let totalWeight = 0n;
  for (const c of cashouts) {
    if (!Number.isInteger(c.weight) || c.weight < 0) {
      throw new Error('weight must be a non-negative integer');
    }
    totalWeight += BigInt(c.weight);
  }
  if (totalWeight <= 0n) {
    return cashouts.map((c) => ({
      playerId: c.playerId,
      payoutNanotons: 0,
      weight: c.weight,
      multiplierMilli: c.multiplierMilli,
    }));
  }

  const prize = BigInt(prizeNanotons);
  const shares: Array<
    RocketPayoutShare & { remainder: bigint; index: number }
  > = cashouts.map((c, index) => {
    const numerator = prize * BigInt(c.weight);
    const floor = numerator / totalWeight;
    const remainder = numerator % totalWeight;
    return {
      playerId: c.playerId,
      payoutNanotons: Number(floor),
      weight: c.weight,
      multiplierMilli: c.multiplierMilli,
      remainder,
      index,
    };
  });

  let allocated = shares.reduce((s, x) => s + x.payoutNanotons, 0);
  let leftover = prizeNanotons - allocated;

  const order = [...shares].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder > a.remainder ? 1 : -1;
    if (a.playerId < b.playerId) return -1;
    if (a.playerId > b.playerId) return 1;
    return a.index - b.index;
  });

  for (let i = 0; i < leftover; i += 1) {
    order[i % order.length].payoutNanotons += 1;
    allocated += 1;
  }

  return shares.map(({ playerId, payoutNanotons, weight, multiplierMilli }) => ({
    playerId,
    payoutNanotons,
    weight,
    multiplierMilli,
  }));
}

/**
 * Демо-кривая m(t): растёт от ×1.00.
 * milli(t) = 1000 + floor(elapsedMs · ratePerMs).
 */
export const ROCKET_GROWTH_MILLI_PER_MS = 0.45;

export function multiplierAtElapsedMs(elapsedMs: number): MultiplierMilli {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) {
    throw new Error('elapsedMs must be a non-negative number');
  }
  return 1000 + Math.floor(elapsedMs * ROCKET_GROWTH_MILLI_PER_MS);
}

/** Формат «×1.50» из milli. */
export function formatMultiplierMilli(milli: MultiplierMilli | null | undefined): string {
  if (milli == null) return '—';
  assertMultiplierMilli(milli);
  const whole = Math.floor(milli / 1000);
  const frac = String(milli % 1000).padStart(3, '0').replace(/0+$/, '') || '0';
  if (frac === '0') return `×${whole}`;
  return `×${whole}.${frac}`;
}

function assertPositiveStake(value: number) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error('stake must be a positive integer nanotons');
  }
}

function assertNonNegativeInteger(value: number, label: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
}

function assertMultiplierMilli(value: number) {
  if (!Number.isInteger(value) || value < 1000) {
    throw new Error('multiplierMilli must be an integer ≥ 1000');
  }
}
