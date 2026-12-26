import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TelegramInitUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
  is_premium?: boolean;
}

export interface ValidatedInitData {
  authDate: number;
  user: TelegramInitUser;
  queryId?: string;
  startParam?: string;
}

export class InitDataError extends Error {
  constructor(
    public readonly code: 'INVALID_SIGNATURE' | 'EXPIRED' | 'INVALID_PAYLOAD',
    message: string,
  ) {
    super(message);
    this.name = 'InitDataError';
  }
}

export const MAX_INIT_DATA_LENGTH = 16_384;

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function safeEqualHex(left: string, right: string): boolean {
  const leftBuf = Buffer.from(left, 'hex');
  const rightBuf = Buffer.from(right, 'hex');
  if (leftBuf.length === 0 || leftBuf.length !== rightBuf.length) {
    return false;
  }
  return timingSafeEqual(leftBuf, rightBuf);
}

/**
 * Проверяет Telegram Mini App initData по HMAC-SHA256.
 * Источник истины — только подписанная строка initData, не initDataUnsafe.
 */
export function validateTelegramInitData(
  initData: string,
  botToken: string,
  maxAgeSec: number,
  nowSec = Math.floor(Date.now() / 1000),
): ValidatedInitData {
  if (!initData || initData.length > MAX_INIT_DATA_LENGTH) {
    throw new InitDataError('INVALID_PAYLOAD', 'Данные Telegram отсутствуют или слишком длинные.');
  }
  if (!botToken) {
    throw new InitDataError('INVALID_SIGNATURE', 'Токен бота не задан.');
  }

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) {
    throw new InitDataError('INVALID_SIGNATURE', 'В данных Telegram нет подписи.');
  }

  const pairs: string[] = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash') continue;
    pairs.push(`${key}=${value}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const secretKey = hmacSha256('WebAppData', botToken);
  const computedHash = hmacSha256(secretKey, dataCheckString).toString('hex');
  if (!safeEqualHex(computedHash, hash.toLowerCase())) {
    throw new InitDataError('INVALID_SIGNATURE', 'Подпись данных Telegram недействительна.');
  }

  const authDateRaw = params.get('auth_date');
  const authDate = Number(authDateRaw);
  if (!authDateRaw || !Number.isInteger(authDate) || authDate <= 0) {
    throw new InitDataError('INVALID_PAYLOAD', 'Некорректная дата авторизации.');
  }
  if (maxAgeSec > 0 && nowSec - authDate > maxAgeSec) {
    throw new InitDataError('EXPIRED', 'Срок действия данных Telegram истёк.');
  }
  if (authDate - nowSec > 60) {
    throw new InitDataError('INVALID_PAYLOAD', 'Дата авторизации из будущего.');
  }

  const userRaw = params.get('user');
  if (!userRaw) {
    throw new InitDataError('INVALID_PAYLOAD', 'В данных Telegram нет пользователя.');
  }

  let user: TelegramInitUser;
  try {
    user = JSON.parse(userRaw) as TelegramInitUser;
  } catch {
    throw new InitDataError('INVALID_PAYLOAD', 'Некорректные данные пользователя.');
  }

  if (!user || typeof user.id !== 'number' || !Number.isFinite(user.id) || !user.first_name) {
    throw new InitDataError('INVALID_PAYLOAD', 'Некорректные поля пользователя.');
  }

  return {
    authDate,
    user,
    queryId: params.get('query_id') ?? undefined,
    startParam: params.get('start_param') ?? undefined,
  };
}

export function signTelegramInitData(
  fields: Record<string, string>,
  botToken: string,
): string {
  const params = new URLSearchParams(fields);
  const pairs = [...params.entries()]
    .filter(([key]) => key !== 'hash')
    .map(([key, value]) => `${key}=${value}`)
    .sort();
  const secretKey = hmacSha256('WebAppData', botToken);
  const hash = hmacSha256(secretKey, pairs.join('\n')).toString('hex');
  params.set('hash', hash);
  return params.toString();
}
