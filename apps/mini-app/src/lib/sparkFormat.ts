import type { CosmeticSlot, SpkOperationType, StarsOrderStatus } from './api';

export const COSMETIC_SLOT_LABELS: Record<CosmeticSlot, string> = {
  avatar_frame: 'Рамки',
  badge: 'Титулы',
  profile_effect: 'Эффекты',
  animated_decoration: 'Украшения',
};

export const COSMETIC_SLOT_ORDER: CosmeticSlot[] = [
  'avatar_frame',
  'badge',
  'profile_effect',
  'animated_decoration',
];

export const SPK_OPERATION_LABELS: Record<SpkOperationType, string> = {
  purchase_credit: 'Покупка SPARK',
  cosmetic_purchase: 'Покупка улучшения',
  admin_credit: 'Начисление',
  admin_debit: 'Списание',
  refund_reversal: 'Возврат Stars',
  correction: 'Корректировка',
};

export const STARS_STATUS_LABELS: Record<StarsOrderStatus, string> = {
  created: 'Создан',
  pending: 'Ожидает оплату',
  paid: 'Оплачен',
  cancelled: 'Отменён',
  expired: 'Истёк',
  refunded: 'Возвращён',
  failed: 'Ошибка',
  requires_review: 'На проверке',
};

export function formatSpk(amount: number, options: { withSign?: boolean } = {}): string {
  const abs = Math.abs(amount).toLocaleString('ru-RU');
  if (options.withSign) {
    if (amount > 0) return `+${abs} SPK`;
    if (amount < 0) return `−${abs} SPK`;
  }
  return `${abs} SPK`;
}

export function formatStars(amount: number): string {
  return `${amount.toLocaleString('ru-RU')} Stars`;
}

export function formatSpkDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function sparkErrorMessage(error: unknown, fallback = 'Не удалось загрузить SPARK.'): string {
  if (error instanceof Error && error.message) {
    if (/[A-Za-z]/.test(error.message) && !/[А-Яа-яЁё]/.test(error.message)) return fallback;
    return error.message;
  }
  return fallback;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function readSpkBalanceDetail(details: unknown, fallback: number): number {
  if (!details || typeof details !== 'object' || !('balance' in details)) {
    return fallback;
  }
  const balance = (details as { balance?: unknown }).balance;
  return typeof balance === 'number' && Number.isFinite(balance) ? balance : fallback;
}
