/**
 * Клиентская оценка Дуэли для demo и UI. Канонический расчёт — `apps/backend/src/games/math`.
 * Целочисленные nanotons, комиссия 4% (game_fee_bps = 400).
 * Вероятности пропорциональны ставкам; один случайный исход.
 */

/** Игровая комиссия в basis points: 400 = 4%. */
export const GAME_FEE_BPS = 400;

export interface DuelPoolBreakdown {
  /** A + B */
  bankNanotons: number;
  /** floor(bank · fee_bps / 10_000) */
  feeNanotons: number;
  /** bank − fee — выплата победителю */
  prizeNanotons: number;
}

/** Призовой фонд: P = A + B − floor((A + B) · 0.04). */
export function computeDuelPool(
  stakeANanotons: number,
  stakeBNanotons: number,
): DuelPoolBreakdown {
  assertPositiveStake(stakeANanotons, 'stakeA');
  assertPositiveStake(stakeBNanotons, 'stakeB');
  const bankNanotons = stakeANanotons + stakeBNanotons;
  const feeNanotons = Math.floor((bankNanotons * GAME_FEE_BPS) / 10_000);
  return {
    bankNanotons,
    feeNanotons,
    prizeNanotons: bankNanotons - feeNanotons,
  };
}

/**
 * Шанс победы стороны в hundredths of a percent (0…10000 → «0.00%»…«100.00%»).
 * Для UI; исход определяется целочисленным роллом, не этим округлением.
 */
export function winChanceHundredths(stakeNanotons: number, totalNanotons: number): number {
  if (!Number.isInteger(stakeNanotons) || !Number.isInteger(totalNanotons)) {
    throw new Error('stakes must be integer nanotons');
  }
  if (stakeNanotons < 0) {
    throw new Error('stakes must be integer nanotons');
  }
  if (totalNanotons <= 0) return 0;
  if (stakeNanotons > totalNanotons) {
    throw new Error('stakeNanotons cannot exceed totalNanotons');
  }
  return Math.round((stakeNanotons * 10_000) / totalNanotons);
}

/** Формат «66.67%» из hundredths. */
export function formatChancePercent(hundredths: number): string {
  const clamped = Math.max(0, Math.min(10_000, hundredths));
  const whole = Math.floor(clamped / 100);
  const frac = String(clamped % 100).padStart(2, '0');
  return `${whole}.${frac}%`;
}

/**
 * Unbiased draw: победитель A, если roll ∈ [0, A); иначе B.
 * roll должен быть из [0, A+B).
 */
export function pickDuelWinner(
  stakeANanotons: number,
  stakeBNanotons: number,
  roll: number,
): 'A' | 'B' {
  assertPositiveStake(stakeANanotons, 'stakeA');
  assertPositiveStake(stakeBNanotons, 'stakeB');
  const total = stakeANanotons + stakeBNanotons;
  if (!Number.isInteger(roll) || roll < 0 || roll >= total) {
    throw new Error('roll must be an integer in [0, A+B)');
  }
  return roll < stakeANanotons ? 'A' : 'B';
}

/**
 * Демо-RNG: равномерный integer из [0, maxExclusive).
 * Важно: банк Дуэли в nanotons легко > 2^32 (уже при ~5 TON), поэтому нельзя
 * rejection-sample только через Uint32 — `limit` становится 0 и цикл зависает.
 */
export function demoRandomInt(maxExclusive: number): number {
  if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
    throw new Error('maxExclusive must be a positive integer');
  }
  if (maxExclusive > Number.MAX_SAFE_INTEGER) {
    throw new Error('maxExclusive exceeds Number.MAX_SAFE_INTEGER');
  }

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    // Быстрый путь для диапазонов, умещающихся в uint32.
    if (maxExclusive <= 0x1_0000_0000) {
      const buf = new Uint32Array(1);
      const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
      let x = 0;
      do {
        crypto.getRandomValues(buf);
        x = buf[0];
      } while (x >= limit);
      return x % maxExclusive;
    }

    // 53 бита энтропии: банки ставок в nanotons (до MAX_SAFE_INTEGER).
    const maxSafe = Number.MAX_SAFE_INTEGER; // 2^53 - 1
    const limit = Math.floor(maxSafe / maxExclusive) * maxExclusive;
    const buf = new Uint32Array(2);
    let x = 0;
    do {
      crypto.getRandomValues(buf);
      // 21 бит из buf[0] + 32 бита buf[1] → значение в [0, 2^53).
      x = (buf[0] & 0x1f_ffff) * 0x1_0000_0000 + buf[1];
    } while (x >= limit);
    return x % maxExclusive;
  }

  return Math.floor(Math.random() * maxExclusive);
}

function assertPositiveStake(value: number, label: string) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive integer nanotons`);
  }
}
