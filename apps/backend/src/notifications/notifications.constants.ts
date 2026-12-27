export const TELEGRAM_DM_CLIENT = Symbol('TELEGRAM_DM_CLIENT');
export const NOTIFICATION_OUTBOX_MAX_ATTEMPTS = 8;

export type NotificationKind = 'game' | 'wallet' | 'gift' | 'system';

export type NotificationDeepLink =
  | { type: 'none' }
  | { type: 'wallet' }
  | { type: 'gifts' }
  | { type: 'game'; game: 'rocket' | 'duel' | 'ball' }
  | { type: 'profile' }
  | { type: 'spark' };

export function deepLinkStartParam(link: NotificationDeepLink): string {
  if (link.type === 'wallet') return 'n_wallet';
  if (link.type === 'gifts') return 'n_gifts';
  if (link.type === 'profile') return 'n_profile';
  if (link.type === 'spark') return 'n_spark';
  if (link.type === 'game') return `n_${link.game}`;
  return 'n_home';
}

export function formatTonFromNanotons(nanotons: bigint): string {
  const negative = nanotons < 0n;
  const value = negative ? -nanotons : nanotons;
  const whole = value / 1_000_000_000n;
  const frac = (value % 1_000_000_000n) / 10_000_000n;
  const label = `${whole.toString()}.${frac.toString().padStart(2, '0')} TON`;
  return negative ? `-${label}` : label;
}
