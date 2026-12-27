import { beginCell, Cell } from '@ton/core';

export function encodeTextComment(comment: string): string {
  return beginCell().storeUint(0, 32).storeStringTail(comment).endCell().toBoc().toString('base64');
}

export function decodeTextComment(payload: string | null | undefined): string | null {
  if (!payload) return null;
  const trimmed = payload.trim();
  if (!trimmed) return null;
  if (/^[\x20-\x7E]+$/.test(trimmed) && !trimmed.includes('+') && trimmed.length < 120 && !trimmed.startsWith('te6')) {
    return trimmed;
  }
  try {
    const cell = Cell.fromBoc(Buffer.from(trimmed, 'base64'))[0];
    if (!cell) return tryUtf8(trimmed);
    const slice = cell.beginParse();
    if (slice.remainingBits >= 32) {
      const op = slice.loadUint(32);
      if (op === 0) {
        return slice.loadStringTail();
      }
    }
    return tryUtf8(trimmed);
  } catch {
    return tryUtf8(trimmed);
  }
}

function tryUtf8(value: string): string | null {
  try {
    const decoded = Buffer.from(value, 'base64').toString('utf8').replace(/\0/g, '').trim();
    if (decoded && /^[\x20-\x7E]+$/.test(decoded)) {
      return decoded;
    }
  } catch {
    // ignore
  }
  return /^[\x20-\x7E]+$/.test(value) ? value : null;
}
