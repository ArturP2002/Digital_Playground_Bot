import { Address, beginCell } from '@ton/core';

export function encodeTonTextComment(comment: string): string {
  return beginCell().storeUint(0, 32).storeStringTail(comment).endCell().toBoc().toString('base64');
}

export function normalizeTonUiAddress(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    return Address.parse(raw).toString({ bounceable: false, urlSafe: true });
  } catch {
    return null;
  }
}

export function nanotonsFromApi(value: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error('Сумма nanotons выходит за безопасный диапазон отображения.');
  }
  return parsed;
}

export function formatWalletTimeLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `Сегодня, ${time}`;
  return date.toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
