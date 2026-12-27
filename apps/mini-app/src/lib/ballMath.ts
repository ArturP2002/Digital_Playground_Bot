/**
 * Клиентская оценка «Игры с шаром» для demo и UI. Канонический расчёт — `apps/backend/src/games/math`.
 * 6 секторов, комиссия 4% только с новых ставок раунда,
 * переносимый Jackpot.escrow без повторной комиссии. Целочисленные nanotons.
 */

import { GAME_FEE_BPS } from './duelMath';

/** Секторы колеса: 1…6, равновероятны (p = 1/6). */
export type BallSector = 1 | 2 | 3 | 4 | 5 | 6;

export const BALL_SECTORS: readonly BallSector[] = [1, 2, 3, 4, 5, 6];

export interface BallPoolBreakdown {
  /** Перенесённый jackpot J_{t-1}. */
  jackpotInNanotons: number;
  /** Новые ставки раунда B_t. */
  newBetsNanotons: number;
  /** F_t = floor(0.04 · B_t) — только с новых ставок. */
  feeNanotons: number;
  /** P_t = J_{t-1} + B_t − F_t. */
  prizeNanotons: number;
}

export interface BallSectorStakeShare {
  playerId: string;
  /** Ставка игрока на выпавший сектор. */
  stakeOnWinningSectorNanotons: number;
}

export interface BallPayoutShare {
  playerId: string;
  payoutNanotons: number;
  stakeOnWinningSectorNanotons: number;
}

/** Призовой фонд раунда: комиссия только с B_t. */
export function computeBallPool(
  jackpotInNanotons: number,
  newBetsNanotons: number,
): BallPoolBreakdown {
  assertNonNegativeInteger(jackpotInNanotons, 'jackpotInNanotons');
  assertNonNegativeInteger(newBetsNanotons, 'newBetsNanotons');
  const feeNanotons = Math.floor((newBetsNanotons * GAME_FEE_BPS) / 10_000);
  return {
    jackpotInNanotons,
    newBetsNanotons,
    feeNanotons,
    prizeNanotons: jackpotInNanotons + newBetsNanotons - feeNanotons,
  };
}

/**
 * Выплаты победителям сектора: payout_i = floor(P · stake_i / W).
 * Остаток — largest remainder (детерминированно по playerId).
 * Если W = 0 — пустой список (jackpot переносится целиком).
 */
export function distributeBallPayouts(
  prizeNanotons: number,
  winners: BallSectorStakeShare[],
): BallPayoutShare[] {
  assertNonNegativeInteger(prizeNanotons, 'prizeNanotons');
  if (winners.length === 0) return [];

  let totalW = 0n;
  for (const w of winners) {
    assertNonNegativeInteger(
      w.stakeOnWinningSectorNanotons,
      'stakeOnWinningSectorNanotons',
    );
    totalW += BigInt(w.stakeOnWinningSectorNanotons);
  }
  if (totalW <= 0n) return [];

  const prize = BigInt(prizeNanotons);
  const shares: Array<BallPayoutShare & { remainder: bigint; index: number }> =
    winners.map((w, index) => {
      const numerator = prize * BigInt(w.stakeOnWinningSectorNanotons);
      const floor = numerator / totalW;
      const remainder = numerator % totalW;
      return {
        playerId: w.playerId,
        payoutNanotons: Number(floor),
        stakeOnWinningSectorNanotons: w.stakeOnWinningSectorNanotons,
        remainder,
        index,
      };
    });

  let leftover = prizeNanotons - shares.reduce((s, x) => s + x.payoutNanotons, 0);

  const order = [...shares].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder > a.remainder ? 1 : -1;
    if (a.playerId < b.playerId) return -1;
    if (a.playerId > b.playerId) return 1;
    return a.index - b.index;
  });

  for (let i = 0; i < leftover; i += 1) {
    order[i % order.length].payoutNanotons += 1;
  }

  return shares.map(
    ({ playerId, payoutNanotons, stakeOnWinningSectorNanotons }) => ({
      playerId,
      payoutNanotons,
      stakeOnWinningSectorNanotons,
    }),
  );
}

/**
 * Угол центра сектора (градусы, 0 = верх, по часовой).
 * Сектор 1 → 30°, 2 → 90°, …, 6 → 330°.
 */
export function sectorCenterDegrees(sector: BallSector): number {
  return (sector - 1) * 60 + 30;
}

/** Сектор по углу остановки шара (нормализованный 0…360). */
export function sectorFromDegrees(degrees: number): BallSector {
  const normalized = ((degrees % 360) + 360) % 360;
  const index = Math.floor(normalized / 60);
  return (index + 1) as BallSector;
}

function assertNonNegativeInteger(value: number, label: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
}
