import { unbiasedRoll } from './fairness';
import type { BallSector } from './math/ball';

/** Same curve as Mini App demo: milli(t) = 1000 + floor(elapsedMs · 0.45). */
export function rocketMultiplierAtElapsedMs(elapsedMs: number): bigint {
  const ms = Number.isFinite(elapsedMs) ? Math.max(0, Math.floor(elapsedMs)) : 0;
  return 1000n + (BigInt(ms) * 45n) / 100n;
}

export function rocketCrashElapsedMs(
  secretSeed: string,
  roundNonce: string,
  rulesVersion: string,
  minMs: number,
  maxMs: number,
): number {
  const min = Math.max(0, Math.floor(minMs));
  const max = Math.max(min, Math.floor(maxMs));
  const span = BigInt(max - min + 1);
  const roll = unbiasedRoll(secretSeed, roundNonce, rulesVersion, 'rocket-crash', span);
  return min + Number(roll);
}

export function ballWinningSector(
  secretSeed: string,
  roundNonce: string,
  rulesVersion: string,
): BallSector {
  const roll = unbiasedRoll(secretSeed, roundNonce, rulesVersion, 'ball-sector', 6n);
  return Number(roll + 1n) as BallSector;
}

export function elapsedSince(startedAt: Date | null | undefined, nowMs = Date.now()): number {
  if (!startedAt) return 0;
  return Math.max(0, nowMs - startedAt.getTime());
}
