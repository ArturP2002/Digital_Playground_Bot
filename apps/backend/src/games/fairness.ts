import { createHash, createHmac, randomBytes } from 'node:crypto';

export const DUEL_RULES_VERSION = 'duel-v1';
export const DUEL_RULES_TITLE = 'Дуэль, версия 1';

export function createSecretSeed(): string {
  return randomBytes(32).toString('hex');
}

export function createRoundNonce(): string {
  return randomBytes(16).toString('hex');
}

export function createInviteToken(): string {
  return randomBytes(16).toString('base64url');
}

export function commitHash(secretSeed: string, roundNonce: string, rulesVersion: string): string {
  return createHash('sha256').update(`${secretSeed}|${roundNonce}|${rulesVersion}`).digest('hex');
}

/**
 * Unbiased roll in [0, maxExclusive) from commit-reveal material.
 * Rejection sampling over HMAC-SHA256 counters.
 */
export function unbiasedRoll(
  secretSeed: string,
  roundNonce: string,
  rulesVersion: string,
  extra: string,
  maxExclusive: bigint,
): bigint {
  if (maxExclusive <= 0n) {
    throw new Error('maxExclusive must be positive');
  }
  const space = 1n << 256n;
  const limit = space - (space % maxExclusive);
  for (let counter = 0; counter < 1024; counter += 1) {
    const digest = createHmac('sha256', secretSeed)
      .update(`${roundNonce}|${rulesVersion}|${extra}|${counter}`)
      .digest();
    const value = BigInt(`0x${digest.toString('hex')}`);
    if (value < limit) {
      return value % maxExclusive;
    }
  }
  throw new Error('Не удалось получить равномерный розыгрыш.');
}

export function verifyCommit(
  secretSeed: string,
  roundNonce: string,
  rulesVersion: string,
  expectedHash: string,
): boolean {
  return commitHash(secretSeed, roundNonce, rulesVersion) === expectedHash;
}
