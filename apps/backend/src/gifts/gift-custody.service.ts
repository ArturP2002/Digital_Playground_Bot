import { Inject, Injectable, Optional } from '@nestjs/common';
import { and, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { decodeCursor, encodeCursor, parseLimit } from '../common/query';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import {
  giftCustodyEvents,
  giftDeposits,
  giftLocks,
  gifts,
  giftWithdrawals,
  platformSettings,
  users,
} from '../db/schema';
import type { DbTransaction } from '../db/tx';
import {
  DEFAULT_GIFT_DEPOSIT_TTL_SEC,
  GIFT_DEPOSIT_TTL_KEY,
  TELEGRAM_GIFTS_CLIENT,
  UNIQUE_GIFT_ID_RE,
} from './gifts.constants';
import { isUniqueViolation } from './pg-errors';
import {
  TelegramGiftsUnavailableError,
  type CustodianOwnedUniqueGift,
  type TelegramGiftsClient,
} from './telegram-gifts.client';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../games/realtime.service';

type GiftRow = typeof gifts.$inferSelect;

@Injectable()
export class GiftCustodyService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(TELEGRAM_GIFTS_CLIENT) private readonly telegram: TelegramGiftsClient,
    @Optional() @Inject(NotificationsService) private readonly notifications?: NotificationsService,
    @Optional() @Inject(RealtimeService) private readonly realtime?: RealtimeService,
  ) {}

  async custodyStatus() {
    const probe = await this.telegram.probe().catch(() => ({
      botUsername: process.env.BOT_USERNAME?.trim() || null,
      canConnectToBusiness: false,
      businessConnectionConfigured: false,
      availableGiftsCount: 0,
    }));
    const custodianUsername =
      process.env.GIFT_CUSTODIAN_USERNAME?.trim() || probe.botUsername || null;
    const custodianTelegramId = process.env.GIFT_CUSTODIAN_TELEGRAM_ID?.trim() || null;
    return {
      custody_available: this.telegram.custodyAvailable(),
      can_connect_to_business: probe.canConnectToBusiness,
      business_connection_configured: probe.businessConnectionConfigured,
      custodian_username: custodianUsername,
      custodian_telegram_id: custodianTelegramId,
      available_gifts_count: probe.availableGiftsCount,
      manual_review_required: !this.telegram.custodyAvailable(),
      deposit_instruction: custodianUsername
        ? `Передайте уникальный Gift кастодиану @${custodianUsername}. Зачисление произойдёт только после серверной проверки.`
        : 'Передайте уникальный Gift на кастодиальный аккаунт платформы. Зачисление произойдёт только после серверной проверки.',
    };
  }

  async listInventory(userId: string) {
    const rows = await this.db
      .select()
      .from(gifts)
      .where(and(eq(gifts.ownerUserId, userId), sql`${gifts.custodyStatus} <> 'withdrawn'`))
      .orderBy(desc(gifts.updatedAt));
    return rows.map((row) => this.serializeGift(row, userId));
  }

  async getGift(userId: string | null, giftId: string) {
    const [row] = await this.db.select().from(gifts).where(eq(gifts.id, giftId)).limit(1);
    if (!row || row.custodyStatus === 'withdrawn' || row.custodyStatus === 'pending') {
      throw new ApiException(404, 'HTTP_ERROR', 'Подарок не найден.');
    }
    return this.serializeGift(row, userId);
  }

  async createDeposit(userId: string, telegramUniqueId: string) {
    const uniqueId = telegramUniqueId.trim();
    if (!UNIQUE_GIFT_ID_RE.test(uniqueId)) {
      throw new ApiException(400, 'HTTP_ERROR', 'Укажите уникальный идентификатор collectible Gift.');
    }
    const [existingGift] = await this.db
      .select()
      .from(gifts)
      .where(eq(gifts.telegramUniqueId, uniqueId))
      .limit(1);
    if (existingGift && existingGift.custodyStatus !== 'withdrawn' && existingGift.ownerUserId) {
      throw new ApiException(409, 'ITEM_ALREADY_OWNED', 'Этот экземпляр уже находится на хранении.');
    }
    const [openDeposit] = await this.db
      .select()
      .from(giftDeposits)
      .where(
        and(
          eq(giftDeposits.telegramUniqueId, uniqueId),
          inArray(giftDeposits.status, ['pending', 'detected', 'manual_review']),
        ),
      )
      .limit(1);
    if (openDeposit) {
      if (openDeposit.userId !== userId) {
        throw new ApiException(409, 'ITEM_LOCKED', 'По этому экземпляру уже есть заявка на депозит.');
      }
      return this.serializeDeposit(openDeposit);
    }

    let unique;
    try {
      unique = await this.telegram.getUniqueGift(uniqueId);
    } catch (error) {
      if (error instanceof TelegramGiftsUnavailableError) {
        throw new ApiException(502, 'TELEGRAM_UNAVAILABLE', 'Telegram сейчас не подтвердил уникальный Gift. Повторите позже.');
      }
      throw error;
    }
    if (!unique) {
      throw new ApiException(404, 'HTTP_ERROR', 'Уникальный Gift с таким идентификатором не найден.');
    }

    const ttl = await this.readIntSetting(GIFT_DEPOSIT_TTL_KEY, DEFAULT_GIFT_DEPOSIT_TTL_SEC);
    let created;
    try {
      const [row] = await this.db
        .insert(giftDeposits)
        .values({
          userId,
          telegramUniqueId: unique.telegramUniqueId,
          status: 'pending',
          expiresAt: new Date(Date.now() + ttl * 1000),
        })
        .returning();
      created = row;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiException(409, 'ITEM_LOCKED', 'По этому экземпляру уже есть заявка на депозит.');
      }
      throw error;
    }
    if (!created) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Не удалось создать заявку на депозит Gift.');
    }

    await this.recordEvent({
      giftId: existingGift?.id ?? null,
      userId,
      kind: 'deposit_intent',
      status: 'pending',
      telegramRef: unique.telegramUniqueId,
      payload: { title: unique.title },
    });

    if (unique.fromBlockchain) {
      const reviewed = await this.markDepositManualReview(
        created.id,
        'Gift с блокчейна нельзя автоматически принять в custody. Заявка требует ручной проверки.',
      );
      return this.serializeDeposit(reviewed ?? created);
    }

    if (!this.telegram.custodyAvailable()) {
      const reviewed = await this.markDepositManualReview(
        created.id,
        'Автоматический приём Gift недоступен: нет business connection кастодиана.',
      );
      return this.serializeDeposit(reviewed ?? created);
    }

    await this.verifyPendingDeposits();
    const [fresh] = await this.db.select().from(giftDeposits).where(eq(giftDeposits.id, created.id)).limit(1);
    return this.serializeDeposit(fresh ?? created);
  }

  async cancelDeposit(userId: string, depositId: string) {
    const [row] = await this.db
      .select()
      .from(giftDeposits)
      .where(and(eq(giftDeposits.id, depositId), eq(giftDeposits.userId, userId)))
      .limit(1);
    if (!row) {
      throw new ApiException(404, 'HTTP_ERROR', 'Заявка на депозит Gift не найдена.');
    }
    if (!['pending', 'detected', 'manual_review'].includes(row.status)) {
      throw new ApiException(409, 'INVALID_STATE', 'Эту заявку на депозит уже нельзя отменить.');
    }
    const [updated] = await this.db
      .update(giftDeposits)
      .set({ status: 'expired', lastError: 'Заявка отменена пользователем.', updatedAt: new Date() })
      .where(
        and(
          eq(giftDeposits.id, depositId),
          inArray(giftDeposits.status, ['pending', 'detected', 'manual_review']),
        ),
      )
      .returning();
    if (!updated) {
      throw new ApiException(409, 'INVALID_STATE', 'Эту заявку на депозит уже нельзя отменить.');
    }
    await this.recordEvent({
      giftId: updated.giftId,
      userId,
      kind: 'deposit_cancelled',
      status: 'expired',
      telegramRef: updated.telegramUniqueId,
      payload: {},
    });
    return this.serializeDeposit(updated);
  }

  async getDeposit(userId: string, depositId: string) {
    const [row] = await this.db
      .select()
      .from(giftDeposits)
      .where(and(eq(giftDeposits.id, depositId), eq(giftDeposits.userId, userId)))
      .limit(1);
    if (!row) {
      throw new ApiException(404, 'HTTP_ERROR', 'Заявка на депозит Gift не найдена.');
    }
    return this.serializeDeposit(row);
  }

  async requestWithdrawal(userId: string, giftId: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Пользователь не найден.');
    }

    const created = await this.db.transaction(async (tx) => {
      const gift = await this.lockGift(tx, giftId);
      if (gift.ownerUserId !== userId) {
        throw new ApiException(403, 'FORBIDDEN', 'Это не ваш подарок.');
      }
      if (gift.custodyStatus !== 'active') {
        throw new ApiException(409, 'ITEM_LOCKED', 'Подарок сейчас нельзя вывести.');
      }
      await this.assertUnlocked(tx, gift.id);

      let withdrawal;
      try {
        const [row] = await tx
          .insert(giftWithdrawals)
          .values({
            giftId: gift.id,
            userId,
            destinationTelegramId: user.telegramId,
            status: 'locked',
          })
          .returning();
        withdrawal = row;
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ApiException(409, 'ITEM_LOCKED', 'По этому подарку уже есть открытый вывод.');
        }
        throw error;
      }
      if (!withdrawal) {
        throw new ApiException(500, 'INTERNAL_ERROR', 'Не удалось создать заявку на вывод Gift.');
      }
      await this.insertLock(tx, { giftId: gift.id, reason: 'withdraw', refId: withdrawal.id });
      await tx
        .update(gifts)
        .set({ custodyStatus: 'locked', updatedAt: new Date() })
        .where(eq(gifts.id, gift.id));
      await tx.insert(giftCustodyEvents).values({
        giftId: gift.id,
        userId,
        kind: 'withdraw_lock',
        status: 'locked',
        telegramRef: gift.telegramUniqueId,
        payload: { withdrawal_id: withdrawal.id },
      });
      return withdrawal;
    });

    await this.processWithdrawals();
    const [fresh] = await this.db
      .select()
      .from(giftWithdrawals)
      .where(eq(giftWithdrawals.id, created.id))
      .limit(1);
    return this.serializeWithdrawal(fresh ?? created);
  }

  async listWithdrawals(userId: string) {
    const rows = await this.db
      .select()
      .from(giftWithdrawals)
      .where(eq(giftWithdrawals.userId, userId))
      .orderBy(desc(giftWithdrawals.createdAt));
    return rows.map((row) => this.serializeWithdrawal(row));
  }

  async cancelWithdrawal(userId: string, withdrawalId: string) {
    await this.db.transaction(async (tx) => {
      const [withdrawal] = await tx
        .select()
        .from(giftWithdrawals)
        .where(and(eq(giftWithdrawals.id, withdrawalId), eq(giftWithdrawals.userId, userId)))
        .for('update')
        .limit(1);
      if (!withdrawal) {
        throw new ApiException(404, 'HTTP_ERROR', 'Заявка на вывод Gift не найдена.');
      }
      if (withdrawal.transferAttempted || !['locked', 'manual_review'].includes(withdrawal.status)) {
        throw new ApiException(
          409,
          'INVALID_STATE',
          'Этот вывод уже нельзя отменить: Telegram transfer уже запускался или заявка закрыта.',
        );
      }
      const gift = await this.lockGift(tx, withdrawal.giftId);
      await tx
        .update(giftWithdrawals)
        .set({ status: 'cancelled', lastError: 'Вывод отменён пользователем.', updatedAt: new Date() })
        .where(eq(giftWithdrawals.id, withdrawal.id));
      await tx.delete(giftLocks).where(eq(giftLocks.giftId, gift.id));
      await tx
        .update(gifts)
        .set({ custodyStatus: 'active', updatedAt: new Date() })
        .where(eq(gifts.id, gift.id));
      await tx.insert(giftCustodyEvents).values({
        giftId: gift.id,
        userId,
        kind: 'withdraw_cancelled',
        status: 'cancelled',
        telegramRef: gift.telegramUniqueId,
        payload: { withdrawal_id: withdrawal.id },
      });
    });
    return this.getWithdrawal(userId, withdrawalId);
  }

  async getWithdrawal(userId: string, withdrawalId: string) {
    const [row] = await this.db
      .select()
      .from(giftWithdrawals)
      .where(and(eq(giftWithdrawals.id, withdrawalId), eq(giftWithdrawals.userId, userId)))
      .limit(1);
    if (!row) {
      throw new ApiException(404, 'HTTP_ERROR', 'Заявка на вывод Gift не найдена.');
    }
    return this.serializeWithdrawal(row);
  }

  async listCatalog(query: { cursor?: unknown; limit?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [inArray(gifts.custodyStatus, ['listed', 'auction'])];
    if (cursor) {
      conditions.push(
        sql`(${gifts.createdAt}, ${gifts.id}) < (select created_at, id from gifts where id = ${cursor})`,
      );
    }
    const rows = await this.db
      .select()
      .from(gifts)
      .where(and(...conditions))
      .orderBy(desc(gifts.createdAt), desc(gifts.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => this.serializeGift(row, null)),
      next_cursor: rows.length > limit && last ? encodeCursor(last.id) : null,
      limit,
    };
  }

  async verifyPendingDeposits() {
    const now = new Date();
    await this.db
      .update(giftDeposits)
      .set({ status: 'expired', updatedAt: now })
      .where(
        and(
          inArray(giftDeposits.status, ['pending', 'detected', 'manual_review']),
          lte(giftDeposits.expiresAt, now),
        ),
      );

    const pending = await this.db
      .select()
      .from(giftDeposits)
      .where(inArray(giftDeposits.status, ['pending', 'detected']));

    if (pending.length === 0) return;

    if (!this.telegram.custodyAvailable()) {
      for (const deposit of pending) {
        await this.markDepositManualReview(
          deposit.id,
          'Автоматический приём Gift недоступен: нет business connection кастодиана.',
        );
      }
      return;
    }

    let owned: Awaited<ReturnType<TelegramGiftsClient['listCustodianUniqueGifts']>> = [];
    try {
      owned = await this.telegram.listCustodianUniqueGifts();
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'custodian scan failed';
      for (const deposit of pending) {
        await this.markDepositManualReview(deposit.id, reason);
      }
      return;
    }

    const byUnique = new Map(owned.map((item) => [item.telegramUniqueId, item]));
    for (const deposit of pending) {
      const found = byUnique.get(deposit.telegramUniqueId);
      if (!found) continue;
      if (found.fromBlockchain) {
        await this.markDepositManualReview(
          deposit.id,
          'Gift назначен с TON-блокчейна и не может быть автоматически принят.',
        );
        continue;
      }
      const [owner] = await this.db.select().from(users).where(eq(users.id, deposit.userId)).limit(1);
      if (!owner) {
        await this.markDepositManualReview(deposit.id, 'Владелец заявки на депозит не найден.');
        continue;
      }
      if (found.senderTelegramId == null) {
        await this.markDepositManualReview(
          deposit.id,
          'Telegram не показал отправителя Gift. Зачисление требует ручной проверки.',
        );
        continue;
      }
      if (found.senderTelegramId !== owner.telegramId) {
        await this.markDepositManualReview(
          deposit.id,
          'Отправитель Gift не совпадает с владельцем заявки на депозит.',
        );
        continue;
      }
      await this.activateDeposit(deposit.id, found);
    }
  }

  async processWithdrawals() {
    const open = await this.db
      .select()
      .from(giftWithdrawals)
      .where(inArray(giftWithdrawals.status, ['locked', 'transferring']));
    for (const withdrawal of open) {
      await this.processOneWithdrawal(withdrawal.id);
    }
  }

  async lockGift(tx: DbTransaction, giftId: string) {
    const [gift] = await tx.select().from(gifts).where(eq(gifts.id, giftId)).for('update').limit(1);
    if (!gift) {
      throw new ApiException(404, 'HTTP_ERROR', 'Подарок не найден.');
    }
    return gift;
  }

  async assertUnlocked(tx: DbTransaction, giftId: string) {
    const [lock] = await tx.select().from(giftLocks).where(eq(giftLocks.giftId, giftId)).limit(1);
    if (lock) {
      throw new ApiException(409, 'ITEM_LOCKED', 'Подарок сейчас нельзя переместить.');
    }
  }

  async insertLock(
    tx: DbTransaction,
    values:
      | { giftId: string; reason: 'listing' | 'auction' | 'swap' | 'withdraw' | 'deposit'; refId: string }
      | Array<{
          giftId: string;
          reason: 'listing' | 'auction' | 'swap' | 'withdraw' | 'deposit';
          refId: string;
        }>,
  ) {
    try {
      await tx.insert(giftLocks).values(Array.isArray(values) ? values : [values]);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiException(409, 'ITEM_LOCKED', 'Подарок сейчас нельзя переместить.');
      }
      throw error;
    }
  }

  serializeGift(row: GiftRow, viewerUserId: string | null) {
    return {
      id: row.id,
      telegram_unique_id: row.telegramUniqueId,
      title: row.title,
      slug: row.slug,
      base_name: row.baseName,
      number: row.giftNumber,
      rarity: row.rarity,
      collectible: row.collectible,
      limited: row.limited,
      image_url: row.imageUrl,
      owner_user_id: row.ownerUserId,
      mine: Boolean(viewerUserId && row.ownerUserId === viewerUserId),
      custody_status: row.custodyStatus.toUpperCase(),
      from_blockchain: row.fromBlockchain,
      transfer_star_count: row.transferStarCount,
    };
  }

  private async activateDeposit(depositId: string, found: CustodianOwnedUniqueGift) {
    let pendingTx: DbTransaction | undefined;
    try {
    await this.db.transaction(async (tx) => {
      pendingTx = tx;
      const [deposit] = await tx
        .select()
        .from(giftDeposits)
        .where(eq(giftDeposits.id, depositId))
        .for('update')
        .limit(1);
      if (!deposit || !['pending', 'detected'].includes(deposit.status)) return;

      const [existing] = await tx
        .select()
        .from(gifts)
        .where(eq(gifts.telegramUniqueId, found.telegramUniqueId))
        .for('update')
        .limit(1);

      let gift = existing;
      if (gift && gift.ownerUserId && gift.custodyStatus !== 'withdrawn') {
        await tx
          .update(giftDeposits)
          .set({
            status: 'manual_review',
            lastError: 'Экземпляр уже числится на хранении.',
            updatedAt: new Date(),
          })
          .where(eq(giftDeposits.id, deposit.id));
        return;
      }

      if (gift) {
        const [updated] = await tx
          .update(gifts)
          .set({
            ownedGiftId: found.ownedGiftId,
            title: found.title,
            slug: found.telegramUniqueId,
            baseName: found.baseName,
            giftNumber: found.number,
            ownerUserId: deposit.userId,
            custodyStatus: 'active',
            fromBlockchain: found.fromBlockchain,
            transferStarCount: found.transferStarCount,
            updatedAt: new Date(),
          })
          .where(eq(gifts.id, gift.id))
          .returning();
        gift = updated;
      } else {
        const [created] = await tx
          .insert(gifts)
          .values({
            telegramUniqueId: found.telegramUniqueId,
            ownedGiftId: found.ownedGiftId,
            title: found.title,
            slug: found.telegramUniqueId,
            baseName: found.baseName,
            giftNumber: found.number,
            ownerUserId: deposit.userId,
            custodyStatus: 'active',
            fromBlockchain: found.fromBlockchain,
            transferStarCount: found.transferStarCount,
          })
          .returning();
        gift = created;
      }

      await tx
        .update(giftDeposits)
        .set({
          giftId: gift.id,
          status: 'active',
          confirmedAt: new Date(),
          lastError: null,
          updatedAt: new Date(),
        })
        .where(eq(giftDeposits.id, deposit.id));
      await tx.insert(giftCustodyEvents).values({
        giftId: gift.id,
        userId: deposit.userId,
        kind: 'deposit_confirmed',
        status: 'active',
        telegramRef: found.ownedGiftId,
        payload: { telegram_unique_id: found.telegramUniqueId },
      });
      await this.notifications?.enqueue(tx, {
        userId: deposit.userId,
        kind: 'gift',
        title: 'Подарок принят на хранение',
        preview: gift.title,
        body: `Уникальный подарок ${gift.telegramUniqueId} зачислен в инвентарь. Одинаковые подарки не складываются.`,
        businessRef: `notify:gift:deposit:${deposit.id}`,
        deepLink: { type: 'gifts' },
      });
      await this.realtime?.publish(
        `user:${deposit.userId}`,
        'GIFT_TRANSFERRED',
        { gift_id: gift.id, telegram_unique_id: gift.telegramUniqueId, reason: 'deposit' },
        tx,
      );
    });
    if (pendingTx) this.realtime?.flush(pendingTx);
    } catch (error) {
      if (pendingTx) this.realtime?.discard(pendingTx);
      throw error;
    }
  }

  private async processOneWithdrawal(withdrawalId: string) {
    const claimed = await this.db.transaction(async (tx) => {
      const [withdrawal] = await tx
        .select()
        .from(giftWithdrawals)
        .where(eq(giftWithdrawals.id, withdrawalId))
        .for('update')
        .limit(1);
      if (!withdrawal) return null;
      if (withdrawal.status === 'transferring') {
        const staleMs = Date.now() - withdrawal.updatedAt.getTime();
        if (staleMs >= 120_000) {
          return { stale: true as const, withdrawal };
        }
        return null;
      }
      if (withdrawal.status !== 'locked') return null;
      const gift = await this.lockGift(tx, withdrawal.giftId);
      if (!this.telegram.custodyAvailable() || !gift.ownedGiftId) {
        return { preflight: 'Автоматический transfer Gift недоступен: нет business connection или owned_gift_id.', withdrawal, gift };
      }
      if (gift.transferStarCount && gift.transferStarCount > 0 && !process.env.GIFT_TRANSFER_STARS_ENABLED) {
        return {
          preflight: 'Передача требует оплату Stars; политика gift_transfer_stars_policy ещё не утверждена.',
          withdrawal,
          gift,
        };
      }
      await tx
        .update(giftWithdrawals)
        .set({ status: 'transferring', transferAttempted: true, updatedAt: new Date() })
        .where(eq(giftWithdrawals.id, withdrawal.id));
      await tx
        .update(gifts)
        .set({ custodyStatus: 'transferring', updatedAt: new Date() })
        .where(eq(gifts.id, gift.id));
      return { transfer: true as const, withdrawal, gift };
    });

    if (!claimed) return;
    if ('stale' in claimed && claimed.stale) {
      await this.markWithdrawalManualReview(
        claimed.withdrawal.id,
        claimed.withdrawal.giftId,
        'Transfer Gift завис в статусе transferring. Нужна ручная проверка.',
      );
      return;
    }
    if ('preflight' in claimed && claimed.preflight) {
      await this.markWithdrawalManualReview(claimed.withdrawal.id, claimed.gift.id, claimed.preflight);
      return;
    }
    if (!('transfer' in claimed) || !claimed.gift.ownedGiftId) return;

    const result = await this.telegram.transferUniqueGift({
      ownedGiftId: claimed.gift.ownedGiftId,
      telegramUniqueId: claimed.gift.telegramUniqueId,
      newOwnerTelegramId: claimed.withdrawal.destinationTelegramId,
      starCount: claimed.gift.transferStarCount ?? undefined,
    });

    if (!result.ok) {
      await this.markWithdrawalManualReview(
        claimed.withdrawal.id,
        claimed.gift.id,
        result.reason || 'Telegram не подтвердил transfer Gift.',
      );
      return;
    }

    let pendingTx: DbTransaction | undefined;
    try {
    await this.db.transaction(async (tx) => {
      pendingTx = tx;
      const [fresh] = await tx
        .select()
        .from(giftWithdrawals)
        .where(eq(giftWithdrawals.id, claimed.withdrawal.id))
        .for('update')
        .limit(1);
      if (!fresh || fresh.status !== 'transferring') return;
      await tx
        .update(giftWithdrawals)
        .set({ status: 'done', completedAt: new Date(), lastError: null, updatedAt: new Date() })
        .where(eq(giftWithdrawals.id, claimed.withdrawal.id));
      await tx
        .update(gifts)
        .set({
          ownerUserId: null,
          custodyStatus: 'withdrawn',
          ownedGiftId: null,
          updatedAt: new Date(),
        })
        .where(eq(gifts.id, claimed.gift.id));
      await tx.delete(giftLocks).where(eq(giftLocks.giftId, claimed.gift.id));
      await tx.insert(giftCustodyEvents).values({
        giftId: claimed.gift.id,
        userId: claimed.withdrawal.userId,
        kind: 'withdraw_done',
        status: 'done',
        telegramRef: claimed.gift.telegramUniqueId,
        payload: { destination_telegram_id: claimed.withdrawal.destinationTelegramId },
      });
      await this.notifications?.enqueue(tx, {
        userId: claimed.withdrawal.userId,
        kind: 'gift',
        title: 'Подарок выведен',
        preview: claimed.gift.title,
        body: `Уникальный подарок ${claimed.gift.telegramUniqueId} выведен из хранения платформы.`,
        businessRef: `notify:gift:withdraw:${claimed.withdrawal.id}`,
        deepLink: { type: 'gifts' },
      });
      await this.realtime?.publish(
        `user:${claimed.withdrawal.userId}`,
        'GIFT_TRANSFERRED',
        {
          gift_id: claimed.gift.id,
          telegram_unique_id: claimed.gift.telegramUniqueId,
          reason: 'withdraw',
        },
        tx,
      );
    });
    if (pendingTx) this.realtime?.flush(pendingTx);
    } catch (error) {
      if (pendingTx) this.realtime?.discard(pendingTx);
      throw error;
    }
  }

  private async markDepositManualReview(depositId: string, reason: string) {
    const [updated] = await this.db
      .update(giftDeposits)
      .set({ status: 'manual_review', lastError: reason, updatedAt: new Date() })
      .where(and(eq(giftDeposits.id, depositId), inArray(giftDeposits.status, ['pending', 'detected'])))
      .returning();
    if (!updated) {
      const [current] = await this.db.select().from(giftDeposits).where(eq(giftDeposits.id, depositId)).limit(1);
      return current;
    }
    await this.recordEvent({
      giftId: updated?.giftId ?? null,
      userId: updated?.userId ?? null,
      kind: 'deposit_manual_review',
      status: 'manual_review',
      telegramRef: updated?.telegramUniqueId ?? null,
      payload: { reason },
    });
    return updated;
  }

  private async markWithdrawalManualReview(withdrawalId: string, giftId: string, reason: string) {
    const [updated] = await this.db
      .update(giftWithdrawals)
      .set({ status: 'manual_review', lastError: reason, updatedAt: new Date() })
      .where(
        and(eq(giftWithdrawals.id, withdrawalId), inArray(giftWithdrawals.status, ['locked', 'transferring'])),
      )
      .returning();
    if (!updated) return;
    await this.db
      .update(gifts)
      .set({ custodyStatus: 'manual_review', updatedAt: new Date() })
      .where(eq(gifts.id, giftId));
    await this.recordEvent({
      giftId,
      userId: null,
      kind: 'withdraw_manual_review',
      status: 'manual_review',
      telegramRef: null,
      payload: { withdrawal_id: withdrawalId, reason },
    });
  }

  private serializeDeposit(row: typeof giftDeposits.$inferSelect) {
    return {
      id: row.id,
      telegram_unique_id: row.telegramUniqueId,
      gift_id: row.giftId,
      status: row.status,
      last_error: row.lastError,
      expires_at: row.expiresAt.toISOString(),
      confirmed_at: row.confirmedAt?.toISOString() ?? null,
      created_at: row.createdAt.toISOString(),
    };
  }

  private serializeWithdrawal(row: typeof giftWithdrawals.$inferSelect) {
    return {
      id: row.id,
      gift_id: row.giftId,
      status: row.status,
      last_error: row.lastError,
      transfer_attempted: row.transferAttempted,
      destination_telegram_id: row.destinationTelegramId,
      completed_at: row.completedAt?.toISOString() ?? null,
      created_at: row.createdAt.toISOString(),
    };
  }

  private async recordEvent(input: {
    giftId: string | null;
    userId: string | null;
    kind: string;
    status: string;
    telegramRef: string | null;
    payload: Record<string, unknown>;
  }) {
    await this.db.insert(giftCustodyEvents).values({
      giftId: input.giftId,
      userId: input.userId,
      kind: input.kind,
      status: input.status,
      telegramRef: input.telegramRef,
      payload: input.payload,
    });
  }

  private async readIntSetting(key: string, fallback: number) {
    const [row] = await this.db.select().from(platformSettings).where(eq(platformSettings.key, key)).limit(1);
    const value = row?.value;
    if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
    if (typeof value === 'string' && /^[1-9][0-9]*$/.test(value)) return Number(value);
    return fallback;
  }
}
