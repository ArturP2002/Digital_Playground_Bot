import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { ApiException } from '../common/api';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { sessions, users } from '../db/schema';
import { UsersService } from '../users/users.service';
import { InitDataError, validateTelegramInitData } from './telegram-init-data';

export interface AuthenticatedUser {
  id: string;
  telegramId: number;
  sessionId: string;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(UsersService) private readonly usersService: UsersService,
  ) {}

  async authenticateTelegram(initData: string, meta: { ip?: string; userAgent?: string }) {
    const botToken = process.env.BOT_TOKEN;
    if (!botToken) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Токен бота не задан на сервере.');
    }

    const maxAgeSec = Number(process.env.AUTH_INITDATA_MAX_AGE_SEC || 86400);

    let validated;
    try {
      validated = validateTelegramInitData(initData, botToken, maxAgeSec);
    } catch (error) {
      if (error instanceof InitDataError) {
        const status = error.code === 'INVALID_PAYLOAD' ? 400 : 401;
        const code = error.code === 'EXPIRED' ? 'INVALID_SIGNATURE' : error.code;
        throw new ApiException(status, code, error.message);
      }
      throw error;
    }

    const user = await this.usersService.upsertFromTelegram(validated.user);
    const token = randomBytes(32).toString('base64url');
    const ttlSec = Number(process.env.SESSION_TTL_SEC || 60 * 60 * 24 * 7);
    const expiresAt = new Date(Date.now() + ttlSec * 1000);

    const [session] = await this.db
      .insert(sessions)
      .values({
        userId: user.id,
        tokenHash: hashToken(token),
        expiresAt,
        ip: meta.ip ?? null,
        userAgent: meta.userAgent ?? null,
      })
      .returning();

    return {
      token,
      expires_at: expiresAt.toISOString(),
      user_id: user.id,
      session_id: session.id,
    };
  }

  async resolveSession(token: string): Promise<AuthenticatedUser> {
    const tokenHash = hashToken(token);
    const now = new Date();
    const [row] = await this.db
      .select({
        sessionId: sessions.id,
        userId: users.id,
        telegramId: users.telegramId,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(
        and(
          eq(sessions.tokenHash, tokenHash),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, now),
        ),
      )
      .limit(1);

    if (!row) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Сессия недействительна или истекла.');
    }

    await this.db
      .update(sessions)
      .set({ lastSeenAt: now })
      .where(eq(sessions.id, row.sessionId));

    return {
      id: row.userId,
      telegramId: row.telegramId,
      sessionId: row.sessionId,
    };
  }
}
