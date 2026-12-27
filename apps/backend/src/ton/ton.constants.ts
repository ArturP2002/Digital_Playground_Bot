export const TON_PENDING_EXTERNAL_CODE = 'TON.pending.external';
export const TON_PLATFORM_TREASURY_CODE = 'TON.platform.treasury';
export const TON_NETWORK_FEES_CODE = 'TON.network.fees';
export const TON_PLATFORM_FEE_CODE = 'TON.platform.fee';

export const WALLET_MIN_DEPOSIT_KEY = 'wallet.min_deposit_nanotons';
export const WALLET_MIN_WITHDRAW_KEY = 'wallet.min_withdraw_nanotons';
export const WALLET_DEPOSIT_TTL_KEY = 'wallet.deposit_ttl_sec';
export const WALLET_WITHDRAW_FEE_KEY = 'wallet.withdraw_network_fee_nanotons';

export function userTonAvailableCode(userId: string): string {
  return `TON.user.available:${userId}`;
}

export function userTonLockedCode(userId: string): string {
  return `TON.user.locked:${userId}`;
}

export function roundEscrowCode(roundId: string): string {
  return `TON.round.escrow:${roundId}`;
}

export const TON_BALL_JACKPOT_CODE = 'TON.jackpot.escrow:ball';
export const TON_MARKETPLACE_ESCROW_CODE = 'TON.marketplace.escrow';

export const TON_CHAIN_CLIENT = Symbol('TON_CHAIN_CLIENT');
