import { Inject, Injectable } from '@nestjs/common';
import { and, eq, lte, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { notificationOutbox } from '../db/schema';
import {
  NOTIFICATION_OUTBOX_MAX_ATTEMPTS,
  TELEGRAM_DM_CLIENT,
} from './notifications.constants';
import {
  TelegramDmBlockedError,
  TelegramDmRetryError,
  type TelegramDmClient,
} from './telegram-dm.client';

@Injectable()
export class NotificationOutboxService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(TELEGRAM_DM_CLIENT) private readonly telegram: TelegramDmClient,
  ) {}

  async drain(limit = 20) {
    await this.reclaimStuck();
    await this.reclaimRetryableBlocks();
    const claimed = await this.claim(limit);
    let sent = 0;
    let blocked = 0;
    let retried = 0;
    let failed = 0;
    for (const row of claimed) {
      const result = await this.deliver(row);
      if (result === 'sent') sent += 1;
      else if (result === 'blocked') blocked += 1;
      else if (result === 'failed') failed += 1;
      else retried += 1;
    }
    return { claimed: claimed.length, sent, blocked, retried, failed };
  }

  private async reclaimStuck() {
    const staleBefore = new Date(Date.now() - 120_000);
    await this.db
      .update(notificationOutbox)
      .set({ status: 'pending', updatedAt: new Date() })
      .where(and(eq(notificationOutbox.status, 'sending'), lte(notificationOutbox.updatedAt, staleBefore)));
  }

  private async reclaimRetryableBlocks() {
    await this.db
      .update(notificationOutbox)
      .set({
        status: 'pending',
        nextAttemptAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notificationOutbox.status, 'blocked'),
          sql`(
            ${notificationOutbox.lastError} ilike '%chat not found%'
            or ${notificationOutbox.lastError} ilike '%can''t initiate conversation%'
          )`,
          sql`${notificationOutbox.attempts} < ${NOTIFICATION_OUTBOX_MAX_ATTEMPTS}`,
        ),
      );
  }

  private async claim(limit: number) {
    const result = await this.db.execute(sql`
      UPDATE notification_outbox
      SET status = 'sending', attempts = attempts + 1, updated_at = now()
      WHERE id IN (
        SELECT id FROM notification_outbox
        WHERE status = 'pending' AND next_attempt_at <= now()
        ORDER BY created_at
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, telegram_id, payload, attempts
    `);
    const rows = Array.isArray(result) ? result : ((result as { rows?: unknown[] }).rows ?? []);
    return rows.map((row) => {
      const item = row as {
        id: string;
        telegram_id: number | string;
        payload: Record<string, unknown>;
        attempts: number;
      };
      return {
        id: item.id,
        telegramId: Number(item.telegram_id),
        payload: item.payload ?? {},
        attempts: Number(item.attempts),
      };
    });
  }

  private async deliver(row: {
    id: string;
    telegramId: number;
    payload: Record<string, unknown>;
    attempts: number;
  }): Promise<'sent' | 'blocked' | 'retry' | 'failed'> {
    const text = typeof row.payload.text === 'string' ? row.payload.text : 'Новое уведомление Digital Playground';
    const startParam = typeof row.payload.start_param === 'string' ? row.payload.start_param : 'n_home';
    const buttonText =
      typeof row.payload.button_text === 'string' ? row.payload.button_text : 'Открыть Gaming & Gifts';
    try {
      const sent = await this.telegram.send({
        telegramId: row.telegramId,
        text,
        buttonText,
        miniAppUrl: miniAppUrlWithStartParam(startParam),
      });
      await this.db
        .update(notificationOutbox)
        .set({
          status: 'sent',
          telegramMessageId: sent.messageId,
          sentAt: new Date(),
          lastError: null,
          updatedAt: new Date(),
        })
        .where(eq(notificationOutbox.id, row.id));
      return 'sent';
    } catch (error) {
      if (error instanceof TelegramDmBlockedError) {
        await this.db
          .update(notificationOutbox)
          .set({
            status: 'blocked',
            lastError: error.message,
            updatedAt: new Date(),
          })
          .where(eq(notificationOutbox.id, row.id));
        return 'blocked';
      }

      const retryAfter =
        error instanceof TelegramDmRetryError && error.retryAfterSec
          ? error.retryAfterSec
          : Math.min(900, 15 * 2 ** Math.max(0, row.attempts - 1));
      const exhausted = row.attempts >= NOTIFICATION_OUTBOX_MAX_ATTEMPTS;
      await this.db
        .update(notificationOutbox)
        .set({
          status: exhausted ? 'failed' : 'pending',
          lastError: error instanceof Error ? error.message : 'telegram_error',
          nextAttemptAt: new Date(Date.now() + retryAfter * 1000),
          updatedAt: new Date(),
        })
        .where(eq(notificationOutbox.id, row.id));
      return exhausted ? 'failed' : 'retry';
    }
  }
}

function miniAppUrlWithStartParam(startParam: string): string | undefined {
  const base = process.env.MINI_APP_URL?.trim();
  if (!base || !base.startsWith('https://')) return undefined;
  try {
    const url = new URL(base);
    url.searchParams.set('tgWebAppStartParam', startParam);
    return url.toString();
  } catch {
    return undefined;
  }
}
