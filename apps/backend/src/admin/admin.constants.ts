export const ADMIN_PERMISSIONS = [
  'dashboard.read',
  'users.read',
  'users.write',
  'games.read',
  'games.maintenance',
  'finance.read',
  'finance.write',
  'gifts.read',
  'spk.read',
  'spk.adjust',
  'spk.catalog',
  'stars.read',
  'stars.refund',
  'support.read',
  'support.write',
  'settings.read',
  'settings.write',
  'audit.read',
  'admin.manage',
] as const;

export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number];

export const TWO_FACTOR_ROLES = ['super_admin', 'finance_admin'] as const;

export type AdminRoleCode = 'super_admin' | 'finance_admin' | 'moderator' | 'support';

export const GAME_KINDS = ['rocket', 'duel', 'ball'] as const;
export type AdminGameKind = (typeof GAME_KINDS)[number];

export function isAdminGameKind(value: string): value is AdminGameKind {
  return (GAME_KINDS as readonly string[]).includes(value);
}

export function roleRequiresTwoFactor(roles: string[]): boolean {
  return roles.some((role) => (TWO_FACTOR_ROLES as readonly string[]).includes(role));
}

export function gameMaintenanceKey(game: AdminGameKind): string {
  return `games.${game}.maintenance`;
}
