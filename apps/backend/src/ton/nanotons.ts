import { ApiException } from '../common/api';

export const NANOTONS_PER_TON = 1_000_000_000n;
export const DEFAULT_MIN_WALLET_NANOTONS = NANOTONS_PER_TON;

const NANOTONS_RE = /^(0|[1-9][0-9]*)$/;

export function parseNanotons(raw: unknown, field = 'amount_nanotons'): bigint {
  if (typeof raw !== 'string' || !NANOTONS_RE.test(raw)) {
    throw new ApiException(400, 'HTTP_ERROR', `Поле «${field}» должно быть целым числом nanotons в виде строки.`);
  }
  return BigInt(raw);
}

export function nanotonsToString(value: bigint): string {
  return value.toString();
}

export function assertPositiveNanotons(value: bigint, field = 'amount_nanotons'): void {
  if (value <= 0n) {
    throw new ApiException(400, 'HTTP_ERROR', `Поле «${field}» должно быть больше нуля.`);
  }
}

export function readSettingNanotons(value: unknown, fallback: bigint): bigint {
  if (typeof value === 'string' && NANOTONS_RE.test(value)) {
    return BigInt(value);
  }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    return BigInt(value);
  }
  if (typeof value === 'bigint' && value >= 0n) {
    return value;
  }
  return fallback;
}
