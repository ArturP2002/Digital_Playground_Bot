export const DUEL_MIN_STAKE_KEY = 'duel.min_stake_nanotons';
export const DUEL_WAIT_TIMEOUT_KEY = 'duel.wait_timeout_sec';
export const DUEL_CONFIRM_TIMEOUT_KEY = 'duel.confirm_timeout_sec';
export const DUEL_RUNNING_MS_KEY = 'duel.running_ms';
export const GAME_FEE_BPS_KEY = 'game_fee_bps';
export const DUEL_MAINTENANCE_KEY = 'games.duel.maintenance';

export const DEFAULT_DUEL_WAIT_TIMEOUT_SEC = 600;
export const DEFAULT_DUEL_CONFIRM_TIMEOUT_SEC = 120;
export const DEFAULT_DUEL_RUNNING_MS = 3200;

export const ACTIVE_DUEL_STATUSES = [
  'open',
  'waiting',
  'confirm',
  'locked',
  'running',
  'settling',
] as const;
