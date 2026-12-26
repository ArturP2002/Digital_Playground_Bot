import { ApiException } from './api';

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function requireUuid(value: string | undefined, field: string): string {
  if (!value || !UUID_RE.test(value)) {
    throw new ApiException(400, 'HTTP_ERROR', 'Некорректный идентификатор.');
  }
  return value;
}

export function parseLimit(raw: unknown, fallback = 20, max = 100): number {
  if (raw == null || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new ApiException(400, 'HTTP_ERROR', `Размер страницы должен быть целым числом от 1 до ${max}.`);
  }
  return value;
}

export function encodeCursor(id: string): string {
  return Buffer.from(id, 'utf8').toString('base64url');
}

export function decodeCursor(raw: unknown): string | null {
  if (raw == null || raw === '') return null;
  if (typeof raw !== 'string') {
    throw new ApiException(400, 'HTTP_ERROR', 'Некорректный указатель страницы.');
  }
  try {
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');
    if (!UUID_RE.test(decoded)) {
      throw new Error('bad cursor');
    }
    return decoded;
  } catch {
    throw new ApiException(400, 'HTTP_ERROR', 'Некорректный указатель страницы.');
  }
}

export function requireIdempotencyKey(header: string | undefined): string {
  const key = header?.trim();
  if (!key) {
    throw new ApiException(400, 'HTTP_ERROR', 'Заголовок ключа защиты от повтора обязателен.');
  }
  if (key.length > 128) {
    throw new ApiException(400, 'HTTP_ERROR', 'Ключ защиты от повтора слишком длинный.');
  }
  return key;
}
