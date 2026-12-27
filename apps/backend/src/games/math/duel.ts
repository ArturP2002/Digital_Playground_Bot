/**
 * Математика Дуэли. Суммы — bigint nanotons.
 * Один случайный исход; шансы пропорциональны ставкам.
 */

import { assertPositiveNanotons, computeGameFee, GAME_FEE_BPS } from './fee';

export interface DuelPoolBreakdown {
  bankNanotons: bigint;
  feeNanotons: bigint;
  prizeNanotons: bigint;
}

/** P = A + B − floor((A + B) · fee). */
export function computeDuelPool(
  stakeANanotons: bigint,
  stakeBNanotons: bigint,
  feeBps: bigint = GAME_FEE_BPS,
): DuelPoolBreakdown {
  assertPositiveNanotons(stakeANanotons, 'stakeA');
  assertPositiveNanotons(stakeBNanotons, 'stakeB');
  const bankNanotons = stakeANanotons + stakeBNanotons;
  const feeNanotons = computeGameFee(bankNanotons, feeBps);
  return {
    bankNanotons,
    feeNanotons,
    prizeNanotons: bankNanotons - feeNanotons,
  };
}

/**
 * Шанс победы в hundredths of a percent (0…10000).
 * Для отображения; исход задаёт целочисленный roll.
 */
export function winChanceHundredths(stakeNanotons: bigint, totalNanotons: bigint): number {
  if (totalNanotons <= 0n) return 0;
  if (stakeNanotons < 0n) {
    throw new Error('stakeNanotons must be a non-negative nanotons amount');
  }
  if (stakeNanotons > totalNanotons) {
    throw new Error('stakeNanotons cannot exceed totalNanotons');
  }
  return Number((stakeNanotons * 10_000n + totalNanotons / 2n) / totalNanotons);
}

/**
 * Unbiased draw: победитель A, если roll ∈ [0, A); иначе B.
 * roll должен быть из [0, A+B).
 */
export function pickDuelWinner(
  stakeANanotons: bigint,
  stakeBNanotons: bigint,
  roll: bigint,
): 'A' | 'B' {
  assertPositiveNanotons(stakeANanotons, 'stakeA');
  assertPositiveNanotons(stakeBNanotons, 'stakeB');
  const total = stakeANanotons + stakeBNanotons;
  if (roll < 0n || roll >= total) {
    throw new Error('roll must be an integer in [0, A+B)');
  }
  return roll < stakeANanotons ? 'A' : 'B';
}

/** Отмена до LOCKED: полный возврат обеих ставок без комиссии. */
export function refundDuelOnCancel(
  stakeANanotons: bigint,
  stakeBNanotons: bigint,
): { feeNanotons: bigint; refundANanotons: bigint; refundBNanotons: bigint } {
  assertPositiveNanotons(stakeANanotons, 'stakeA');
  assertPositiveNanotons(stakeBNanotons, 'stakeB');
  return {
    feeNanotons: 0n,
    refundANanotons: stakeANanotons,
    refundBNanotons: stakeBNanotons,
  };
}
