import type { Request } from 'express';
import { ApiException } from '../common/api';
import type { AuthService } from '../auth/auth.service';

export const MINI_APP_ADMIN_CLIENT = 'mini-app';

export function parseAdminTelegramIds(raw = process.env.ADMIN_TELEGRAM_IDS): Set<number> {
  return new Set(
    (raw ?? '')
      .split(',')
      .map((part) => Number(part.trim()))
      .filter((id) => Number.isInteger(id) && id > 0),
  );
}

export function isAdminTelegramId(telegramId: number): boolean {
  return parseAdminTelegramIds().has(Number(telegramId));
}

export function isMiniAppAdminClient(req: Request): boolean {
  return (req.header('x-dp-client') || '').trim().toLowerCase() === MINI_APP_ADMIN_CLIENT;
}

export async function assertMiniAppAdminAccess(req: Request, authService: AuthService): Promise<void> {
  if (!isMiniAppAdminClient(req)) {
    return;
  }

  const userToken = (req.header('x-dp-user-token') || '').trim();
  if (!userToken) {
    throw new ApiException(401, 'UNAUTHORIZED', 'Для админки в Mini App нужна сессия Telegram.');
  }

  const user = await authService.resolveSession(userToken);
  if (!isAdminTelegramId(user.telegramId)) {
    throw new ApiException(403, 'FORBIDDEN', 'Этот Telegram ID не имеет доступа к админке.');
  }
}
