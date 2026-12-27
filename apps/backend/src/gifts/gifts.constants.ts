export const TELEGRAM_GIFTS_CLIENT = Symbol('TELEGRAM_GIFTS_CLIENT');

export const TON_MARKETPLACE_ESCROW_CODE = 'TON.marketplace.escrow';

export const MARKETPLACE_FEE_BPS_KEY = 'marketplace_fee_bps';
export const AUCTION_FEE_BPS_KEY = 'auction_fee_bps';
export const GIFT_MIN_LISTING_KEY = 'gifts.min_listing_nanotons';
export const GIFT_OFFER_TTL_KEY = 'gifts.offer_ttl_sec';
export const GIFT_DEPOSIT_TTL_KEY = 'gifts.deposit_ttl_sec';
export const GIFT_AUCTION_DEFAULT_HOURS_KEY = 'gifts.auction_default_hours';
export const GIFT_TRANSFER_STARS_POLICY_KEY = 'gift_transfer_stars_policy';

/** Development placeholders. Marketplace fees are TBD and must not copy game 4%. */
export const DEFAULT_MARKETPLACE_FEE_BPS = 0;
export const DEFAULT_AUCTION_FEE_BPS = 0;
export const DEFAULT_GIFT_MIN_LISTING_NANOTONS = 1_000_000_000n;
export const DEFAULT_GIFT_OFFER_TTL_SEC = 86_400;
export const DEFAULT_GIFT_DEPOSIT_TTL_SEC = 86_400;
export const DEFAULT_AUCTION_HOURS = 24;
export const DEFAULT_AUCTION_STEP_NANOTONS = 1_000_000_000n;

export const UNIQUE_GIFT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,127}$/;
