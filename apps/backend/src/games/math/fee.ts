/** Игровая комиссия: 400 bps = 4%. Только с новых ставок раунда. */
export const GAME_FEE_BPS = 400n;
export const BPS_DENOMINATOR = 10_000n;

export function assertNonNegativeNanotons(value: bigint, label: string): void {
  if (value < 0n) {
    throw new Error(`${label} must be a non-negative nanotons amount`);
  }
}

export function assertPositiveNanotons(value: bigint, label: string): void {
  if (value <= 0n) {
    throw new Error(`${label} must be a positive nanotons amount`);
  }
}

/** floor(amount · fee_bps / 10_000) в целых nanotons. Комиссия не может превышать сумму. */
export function computeGameFee(amountNanotons: bigint, feeBps: bigint = GAME_FEE_BPS): bigint {
  assertNonNegativeNanotons(amountNanotons, 'amountNanotons');
  if (feeBps < 0n || feeBps > BPS_DENOMINATOR) {
    throw new Error('feeBps must be an integer in [0, 10000]');
  }
  const feeNanotons = (amountNanotons * feeBps) / BPS_DENOMINATOR;
  if (feeNanotons > amountNanotons) {
    throw new Error('fee cannot exceed the charged amount');
  }
  return feeNanotons;
}
