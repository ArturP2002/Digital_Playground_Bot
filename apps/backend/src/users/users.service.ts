import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { TelegramInitUser } from '../auth/telegram-init-data';
import { DATABASE } from '../db/db.module';
import type { Database } from '../db/client';
import { ledgerAccounts, spkWallets, users } from '../db/schema';

export function buildDisplayName(user: {
  firstName: string;
  lastName?: string | null;
  username?: string | null;
  telegramId: number;
}): string {
  const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  if (fullName) return fullName;
  if (user.username) return `@${user.username}`;
  return `Игрок #${user.telegramId}`;
}

@Injectable()
export class UsersService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async upsertFromTelegram(tgUser: TelegramInitUser) {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx.select().from(users).where(eq(users.telegramId, tgUser.id)).limit(1);

      const firstName = tgUser.first_name || existing?.firstName || 'Игрок';
      const lastName = tgUser.last_name !== undefined ? tgUser.last_name ?? null : existing?.lastName ?? null;
      const username = tgUser.username !== undefined ? tgUser.username ?? null : existing?.username ?? null;
      const languageCode =
        tgUser.language_code !== undefined ? tgUser.language_code ?? null : existing?.languageCode ?? null;
      const photoUrl = tgUser.photo_url !== undefined ? tgUser.photo_url ?? null : existing?.photoUrl ?? null;
      const isPremium =
        tgUser.is_premium !== undefined ? Boolean(tgUser.is_premium) : Boolean(existing?.isPremium);
      const displayName = buildDisplayName({
        firstName,
        lastName,
        username,
        telegramId: tgUser.id,
      });

      let user = existing;
      if (existing) {
        const [updated] = await tx
          .update(users)
          .set({
            username,
            firstName,
            lastName,
            languageCode,
            photoUrl,
            isPremium,
            displayName,
            updatedAt: new Date(),
          })
          .where(eq(users.id, existing.id))
          .returning();
        user = updated;
      } else {
        const inserted = await tx
          .insert(users)
          .values({
            telegramId: tgUser.id,
            username,
            firstName,
            lastName,
            languageCode,
            photoUrl,
            isPremium,
            displayName,
          })
          .onConflictDoNothing({ target: users.telegramId })
          .returning();
        user = inserted[0];
        if (!user) {
          const [raced] = await tx.select().from(users).where(eq(users.telegramId, tgUser.id)).limit(1);
          user = raced;
        }
      }

      if (!user) {
        throw new Error('Не удалось сохранить пользователя Telegram');
      }

      await this.ensureSpkWallet(tx, user.id);
      return user;
    });
  }

  async getByTelegramId(telegramId: number) {
    const [user] = await this.db.select().from(users).where(eq(users.telegramId, telegramId)).limit(1);
    return user ?? null;
  }

  async getById(userId: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    return user ?? null;
  }

  async getProfile(userId: string) {
    await this.ensureSpkWalletForUser(userId);
    const [row] = await this.db
      .select({
        user: users,
        wallet: spkWallets,
      })
      .from(users)
      .leftJoin(spkWallets, eq(spkWallets.userId, users.id))
      .where(eq(users.id, userId))
      .limit(1);

    return row ?? null;
  }

  async ensureSpkWalletForUser(userId: string) {
    await this.db.transaction(async (tx) => {
      await this.ensureSpkWallet(tx, userId);
    });
  }

  private async ensureSpkWallet(
    tx: Parameters<Parameters<Database['transaction']>[0]>[0],
    userId: string,
  ) {
    const accountCode = `SPK.user:${userId}`;
    await tx
      .insert(ledgerAccounts)
      .values({
        code: accountCode,
        kind: 'user',
        currency: 'SPK',
        ownerUserId: userId,
      })
      .onConflictDoNothing({ target: ledgerAccounts.code });

    const [account] = await tx
      .select()
      .from(ledgerAccounts)
      .where(eq(ledgerAccounts.code, accountCode))
      .limit(1);

    if (!account) {
      throw new Error('Не удалось создать счёт пользователя SPARK');
    }

    await tx
      .insert(spkWallets)
      .values({
        userId,
        accountId: account.id,
        balance: 0,
      })
      .onConflictDoNothing({ target: spkWallets.userId });
  }
}
