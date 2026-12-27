import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { decodeCursor, encodeCursor, parseLimit } from '../common/query';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { gameRounds, notificationOutbox, notifications, roundSettlements, users } from '../db/schema';
import type { DbExecutor, DbTransaction } from '../db/tx';
import {
  deepLinkStartParam,
  formatTonFromNanotons,
  type NotificationDeepLink,
  type NotificationKind,
} from './notifications.constants';

export interface EnqueueNotificationInput {
  userId: string;
  kind: NotificationKind;
  title: string;
  preview: string;
  body: string;
  businessRef: string;
  deepLink?: NotificationDeepLink;
  metaLabel?: string;
  sendDm?: boolean;
}

@Injectable()
export class NotificationsService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async enqueue(tx: DbExecutor, input: EnqueueNotificationInput) {
    const [user] = await tx.select().from(users).where(eq(users.id, input.userId)).limit(1);
    if (!user) return null;

    const deepLink = input.deepLink ?? { type: 'none' as const };
    const [created] = await tx
      .insert(notifications)
      .values({
        userId: input.userId,
        kind: input.kind,
        title: input.title,
        preview: input.preview,
        body: input.body,
        metaLabel: input.metaLabel ?? null,
        deepLink: deepLink as unknown as Record<string, unknown>,
        businessRef: input.businessRef,
      })
      .onConflictDoNothing()
      .returning();
    if (!created) return null;

    if (input.sendDm !== false) {
      await tx.insert(notificationOutbox).values({
        notificationId: created.id,
        userId: user.id,
        telegramId: user.telegramId,
        payload: {
          text: [input.title, '', input.preview, '', input.body].join('\n'),
          start_param: deepLinkStartParam(deepLink),
          button_text: 'Открыть Gaming & Gifts',
        },
      });
    }
    return created;
  }

  async enqueueRoundSettlements(
    tx: DbTransaction,
    roundId: string,
    game: 'rocket' | 'duel' | 'ball',
  ) {
    const rows = await tx.select().from(roundSettlements).where(eq(roundSettlements.roundId, roundId));
    const [round] = await tx.select().from(gameRounds).where(eq(gameRounds.id, roundId)).limit(1);
    const gameTitle = game === 'rocket' ? 'Ракета' : game === 'duel' ? 'Дуэль' : 'Игра с шаром';
    const refundBody = refundNotificationBody(game, round);
    for (const row of rows) {
      const payout = formatTonFromNanotons(row.payoutNanotons);
      const refund = row.outcome === 'refund';
      const win = row.outcome === 'win';
      const carry = row.outcome === 'carry';
      await this.enqueue(tx, {
        userId: row.userId,
        kind: 'game',
        title: refund
          ? `${gameTitle}: возврат ставки`
          : win
            ? `${gameTitle}: выплата`
            : carry
              ? `${gameTitle}: джекпот перенесён`
              : `${gameTitle}: раунд завершён`,
        preview: refund ? `${payout} возвращены` : `Итог ${payout}`,
        body: refund
          ? refundBody
          : win
            ? `Сервер рассчитал исход. На доступный баланс зачислено ${payout}.`
            : carry
              ? 'Никто не угадал сектор. Новые ставки после комиссии перенесены в джекпот.'
              : 'Раунд завершён. Выплаты считает только сервер.',
        businessRef: `notify:${game}:${roundId}:${row.userId}:${row.outcome}`,
        deepLink: { type: 'game', game },
        metaLabel: refund || win ? payout : undefined,
      });
    }
  }

  async list(userId: string, query: { cursor?: unknown; limit?: unknown; filter?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [eq(notifications.userId, userId)];
    if (query.filter === 'unread') {
      conditions.push(isNull(notifications.readAt));
    } else if (
      query.filter === 'game' ||
      query.filter === 'wallet' ||
      query.filter === 'gift' ||
      query.filter === 'system'
    ) {
      conditions.push(eq(notifications.kind, query.filter));
    } else if (query.filter != null && query.filter !== '' && query.filter !== 'all') {
      throw new ApiException(400, 'HTTP_ERROR', 'Некорректный фильтр уведомлений.');
    }
    if (cursor) {
      conditions.push(
        sql`(${notifications.createdAt}, ${notifications.id}) < (
          select created_at, id from notifications
          where id = ${cursor} and user_id = ${userId}
        )`,
      );
    }

    const rows = await this.db
      .select()
      .from(notifications)
      .where(and(...conditions))
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const [unread] = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(notifications)
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));

    return {
      items: page.map((row) => this.serialize(row)),
      next_cursor: rows.length > limit && last ? encodeCursor(last.id) : null,
      limit,
      unread_count: Number(unread?.count ?? 0),
    };
  }

  async get(userId: string, notificationId: string) {
    const [row] = await this.db
      .select()
      .from(notifications)
      .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
      .limit(1);
    if (!row) {
      throw new ApiException(404, 'HTTP_ERROR', 'Уведомление не найдено.');
    }
    return this.serialize(row);
  }

  async markRead(userId: string, notificationId: string) {
    const [row] = await this.db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
      .returning();
    if (!row) {
      throw new ApiException(404, 'HTTP_ERROR', 'Уведомление не найдено.');
    }
    return this.serialize(row);
  }

  async markAllRead(userId: string) {
    await this.db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
    return { ok: true };
  }

  serialize(row: typeof notifications.$inferSelect) {
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      preview: row.preview,
      body: row.body,
      meta_label: row.metaLabel,
      deep_link: row.deepLink,
      read: Boolean(row.readAt),
      created_at: row.createdAt.toISOString(),
    };
  }
}

function refundNotificationBody(
  game: 'rocket' | 'duel' | 'ball',
  round: typeof gameRounds.$inferSelect | undefined,
): string {
  const outcomeKind = typeof round?.outcome?.kind === 'string' ? round.outcome.kind : null;
  if (game === 'rocket' && outcomeKind === 'refund') {
    return 'Никто не успел зафиксироваться. Ставка возвращена без комиссии.';
  }
  if (game === 'ball' && round?.status === 'cancelled') {
    return 'Раунд отменён. Новые ставки возвращены без комиссии, джекпот сохранён.';
  }
  return 'Раунд отменён до фиксации. Ставка возвращена без комиссии.';
}
