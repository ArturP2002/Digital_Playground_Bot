import { Address } from '@ton/core';
import { ApiException } from '../common/api';

export function normalizeTonAddress(raw: string): string {
  const value = raw.trim();
  if (!value) {
    throw new ApiException(400, 'HTTP_ERROR', 'Укажите адрес TON-кошелька.');
  }
  try {
    return Address.parse(value).toString({ bounceable: false, urlSafe: true });
  } catch {
    throw new ApiException(400, 'HTTP_ERROR', 'Некорректный адрес TON-кошелька.');
  }
}

export function shortTonAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

export function addressesEqual(left: string, right: string): boolean {
  try {
    return Address.parse(left).equals(Address.parse(right));
  } catch {
    return left === right;
  }
}
