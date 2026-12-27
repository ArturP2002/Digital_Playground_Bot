export const ROCKET_RULES_VERSION = 'rocket-v1';
export const ROCKET_RULES_TITLE = 'Ракета, версия 1';
export const BALL_RULES_VERSION = 'ball-v1';
export const BALL_RULES_TITLE = 'Игра с шаром, версия 1';

export const ROCKET_MIN_STAKE_KEY = 'rocket.min_stake_nanotons';
export const ROCKET_MIN_PLAYERS_KEY = 'rocket.min_players';
export const ROCKET_WAIT_TIMEOUT_KEY = 'rocket.wait_timeout_sec';
export const ROCKET_LOCK_DELAY_KEY = 'rocket.lock_delay_ms';
export const ROCKET_CRASH_MIN_KEY = 'rocket.crash_min_ms';
export const ROCKET_CRASH_MAX_KEY = 'rocket.crash_max_ms';
export const ROCKET_MAINTENANCE_KEY = 'games.rocket.maintenance';

export const BALL_MIN_STAKE_KEY = 'ball.min_stake_per_sector_nanotons';
export const BALL_MIN_PLAYERS_KEY = 'ball.min_players';
export const BALL_WAIT_TIMEOUT_KEY = 'ball.wait_timeout_sec';
export const BALL_LOCK_DELAY_KEY = 'ball.lock_delay_ms';
export const BALL_SPIN_MS_KEY = 'ball.spin_ms';
export const BALL_MAINTENANCE_KEY = 'games.ball.maintenance';

export const GAME_FEE_BPS_KEY = 'game_fee_bps';

export const DEFAULT_ROCKET_MIN_PLAYERS = 3;
export const DEFAULT_ROCKET_WAIT_TIMEOUT_SEC = 120;
export const DEFAULT_ROCKET_LOCK_DELAY_MS = 8000;
export const DEFAULT_ROCKET_CRASH_MIN_MS = 1800;
export const DEFAULT_ROCKET_CRASH_MAX_MS = 9000;

export const DEFAULT_BALL_MIN_PLAYERS = 2;
export const DEFAULT_BALL_WAIT_TIMEOUT_SEC = 120;
export const DEFAULT_BALL_LOCK_DELAY_MS = 8000;
export const DEFAULT_BALL_SPIN_MS = 3200;

export const ACTIVE_SHARED_ROUND_STATUSES = [
  'created',
  'open',
  'locked',
  'running',
  'settling',
] as const;

export function readIntSetting(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.floor(value);
  if (typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)) return Number(value);
  return fallback;
}

/** Test-only timing overrides. Production and staging always use platform_settings. */
export function gameTestOverridesAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  const nodeEnv = env.NODE_ENV?.trim().toLowerCase() ?? '';
  return nodeEnv !== 'production' && nodeEnv !== 'staging';
}

export function readEnvInt(name: string, fallback: number): number {
  if (!gameTestOverridesAllowed()) return fallback;
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  return readIntSetting(raw, fallback);
}

export function readOptionalEnvInt(name: string): number | null {
  if (!gameTestOverridesAllowed()) return null;
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  const parsed = readIntSetting(raw, Number.NaN);
  return Number.isFinite(parsed) ? parsed : null;
}
