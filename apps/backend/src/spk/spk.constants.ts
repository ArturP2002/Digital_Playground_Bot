export const SPK_LIABILITY_ACCOUNT_CODE = 'SPK.liability';

export const SPK_OPERATION_TYPES = [
  'purchase_credit',
  'cosmetic_purchase',
  'admin_credit',
  'admin_debit',
  'refund_reversal',
  'correction',
] as const;

export type SpkOperationType = (typeof SPK_OPERATION_TYPES)[number];

export const COSMETIC_SLOTS = [
  'avatar_frame',
  'badge',
  'profile_effect',
  'animated_decoration',
] as const;

export type CosmeticSlot = (typeof COSMETIC_SLOTS)[number];

export function isSpkOperationType(value: string): value is SpkOperationType {
  return (SPK_OPERATION_TYPES as readonly string[]).includes(value);
}

export function isCosmeticSlot(value: string): value is CosmeticSlot {
  return (COSMETIC_SLOTS as readonly string[]).includes(value);
}

export function userSpkAccountCode(userId: string): string {
  return `SPK.user:${userId}`;
}
