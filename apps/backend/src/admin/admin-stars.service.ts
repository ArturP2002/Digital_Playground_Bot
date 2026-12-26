import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { decodeCursor, encodeCursor, parseLimit } from '../common/query';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { starsOrders, users } from '../db/schema';
import { StarsService } from '../stars/stars.service';
import type { AuthenticatedAdmin } from './admin-auth.service';
import { AdminAuditService } from './admin-audit.service';
import { AdminQueryService } from './admin-query.service';

@Injectable()
export class AdminStarsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(StarsService) private readonly stars: StarsService,
    @Inject(AdminQueryService) private readonly query: AdminQueryService,
    @Inject(AdminAuditService) private readonly audit: AdminAuditService,
  ) {}

  async listOrders(query: { cursor?: unknown; limit?: unknown; status?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [];
    if (typeof query.status === 'string' && query.status) {
      const allowed = ['created', 'pending', 'paid', 'cancelled', 'expired', 'refunded', 'failed', 'requires_review'];
      if (!allowed.includes(query.status)) {
        throw new ApiException(400, 'HTTP_ERROR', 'Некорректный статус заказа.');
      }
      conditions.push(eq(starsOrders.status, query.status as typeof starsOrders.$inferSelect.status));
    }
    if (cursor) {
      conditions.push(
        sql`(${starsOrders.createdAt}, ${starsOrders.id}) < (
          select created_at, id from stars_orders where id = ${cursor}
        )`,
      );
    }
    const rows = await this.db
      .select({ order: starsOrders, user: users })
      .from(starsOrders)
      .innerJoin(users, eq(users.id, starsOrders.userId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(starsOrders.createdAt), desc(starsOrders.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => ({
        id: row.order.id,
        user_id: row.order.userId,
        user_display_name: row.user.displayName,
        package_id: row.order.packageId,
        spk_amount: row.order.spkAmountSnapshot,
        stars_price: row.order.starsPriceSnapshot,
        status: row.order.status,
        invoice_payload: row.order.invoicePayload,
        expires_at: row.order.expiresAt.toISOString(),
        paid_at: row.order.paidAt ? row.order.paidAt.toISOString() : null,
        created_at: row.order.createdAt.toISOString(),
      })),
      next_cursor: rows.length > limit && last ? encodeCursor(last.order.id) : null,
      limit,
      manual_paid_forbidden: true,
    };
  }

  async getOrder(orderId: string) {
    const [row] = await this.db
      .select({ order: starsOrders, user: users })
      .from(starsOrders)
      .innerJoin(users, eq(users.id, starsOrders.userId))
      .where(eq(starsOrders.id, orderId))
      .limit(1);
    if (!row) {
      throw new ApiException(404, 'HTTP_ERROR', 'Заказ не найден.');
    }
    return {
      id: row.order.id,
      user_id: row.order.userId,
      user_display_name: row.user.displayName,
      telegram_id: row.user.telegramId,
      package_id: row.order.packageId,
      spk_amount: row.order.spkAmountSnapshot,
      stars_price: row.order.starsPriceSnapshot,
      status: row.order.status,
      invoice_payload: row.order.invoicePayload,
      invoice_url: row.order.invoiceUrl,
      expires_at: row.order.expiresAt.toISOString(),
      paid_at: row.order.paidAt ? row.order.paidAt.toISOString() : null,
      created_at: row.order.createdAt.toISOString(),
      events: await this.query.listPaymentEvents(orderId),
    };
  }

  async refund(actor: AuthenticatedAdmin, orderId: string, reason: string, confirm: boolean, ip?: string) {
    if (!confirm) {
      throw new ApiException(400, 'HTTP_ERROR', 'Подтвердите возврат Stars.');
    }
    const result = await this.stars.refundOrder(orderId, {
      reason,
      actor: actor.roles.includes('super_admin') ? 'super_admin' : 'finance_admin',
    });
    await this.audit.record({
      adminUserId: actor.id,
      action: 'stars.refund',
      resource: 'stars_order',
      resourceId: orderId,
      payload: {
        reason,
        requires_review: result.requires_review,
        replayed: result.replayed,
        status: result.order.status,
      },
      ip,
    });
    return result;
  }
}
