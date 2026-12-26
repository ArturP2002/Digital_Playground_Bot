import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { decodeCursor, encodeCursor, parseLimit } from '../common/query';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import {
  adminAuditLog,
  adminGameRounds,
  adminGiftItems,
  adminTonOperations,
  adminUsers,
  paymentEvents,
  platformSettings,
  spkWallets,
  starPayments,
  starsOrders,
  tickets,
  users,
} from '../db/schema';
import { gameMaintenanceKey, isAdminGameKind, type AdminGameKind } from './admin.constants';
import type { AuthenticatedAdmin } from './admin-auth.service';
import { AdminAuditService } from './admin-audit.service';

@Injectable()
export class AdminQueryService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(AdminAuditService) private readonly audit: AdminAuditService,
  ) {}

  async dashboard() {
    const [userCount] = await this.db.select({ count: sql<number>`count(*)` }).from(users);
    const [spkSum] = await this.db
      .select({ total: sql<number>`coalesce(sum(${spkWallets.balance}), 0)` })
      .from(spkWallets);
    const [paidStars] = await this.db
      .select({
        orders: sql<number>`count(*)`,
        stars: sql<number>`coalesce(sum(${starsOrders.starsPriceSnapshot}), 0)`,
        spk: sql<number>`coalesce(sum(${starsOrders.spkAmountSnapshot}), 0)`,
      })
      .from(starsOrders)
      .where(eq(starsOrders.status, 'paid'));
    const [openTickets] = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(tickets)
      .where(eq(tickets.status, 'open'));
    const [reviewOrders] = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(starsOrders)
      .where(eq(starsOrders.status, 'requires_review'));
    const [roundCount] = await this.db.select({ count: sql<number>`count(*)` }).from(adminGameRounds);
    const [giftCount] = await this.db.select({ count: sql<number>`count(*)` }).from(adminGiftItems);

    const games = await Promise.all(
      (['rocket', 'duel', 'ball'] as AdminGameKind[]).map(async (game) => ({
        game,
        maintenance: await this.readMaintenance(game),
      })),
    );

    const signups = await this.db
      .select({
        day: sql<string>`to_char(date_trunc('day', ${users.createdAt}), 'YYYY-MM-DD')`,
        count: sql<number>`count(*)`,
      })
      .from(users)
      .groupBy(sql`date_trunc('day', ${users.createdAt})`)
      .orderBy(sql`date_trunc('day', ${users.createdAt})`);

    return {
      users_total: Number(userCount?.count ?? 0),
      spk_circulation: Number(spkSum?.total ?? 0),
      stars_paid_orders: Number(paidStars?.orders ?? 0),
      stars_revenue_xtr: Number(paidStars?.stars ?? 0),
      spk_sold: Number(paidStars?.spk ?? 0),
      open_tickets: Number(openTickets?.count ?? 0),
      stars_requires_review: Number(reviewOrders?.count ?? 0),
      game_rounds_read_model: Number(roundCount?.count ?? 0),
      gifts_read_model: Number(giftCount?.count ?? 0),
      games,
      signups_by_day: signups.map((row) => ({ day: row.day, count: Number(row.count) })),
      source_notes: {
        games: 'адаптер только для чтения: живой движок игр ещё не на сервере',
        finance_ton: 'адаптер только для чтения и демо-данные, без живого журнала TON',
        gifts: 'адаптер только для чтения и демо-данные, уникальный идентификатор без склейки',
      },
    };
  }

  async listUsers(query: { q?: unknown; cursor?: unknown; limit?: unknown; status?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [];
    if (typeof query.status === 'string' && (query.status === 'active' || query.status === 'restricted')) {
      conditions.push(eq(users.status, query.status));
    }
    if (typeof query.q === 'string' && query.q.trim()) {
      const q = `%${query.q.trim()}%`;
      const telegramId = Number(query.q.trim());
      conditions.push(
        or(
          ilike(users.displayName, q),
          ilike(users.username, q),
          Number.isInteger(telegramId) ? eq(users.telegramId, telegramId) : sql`false`,
        )!,
      );
    }
    if (cursor) {
      conditions.push(
        sql`(${users.createdAt}, ${users.id}) < (select created_at, id from users where id = ${cursor})`,
      );
    }

    const rows = await this.db
      .select({
        user: users,
        spk: spkWallets.balance,
      })
      .from(users)
      .leftJoin(spkWallets, eq(spkWallets.userId, users.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(users.createdAt), desc(users.id))
      .limit(limit + 1);

    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => this.toUserListItem(row.user, row.spk ?? 0)),
      next_cursor: rows.length > limit && last ? encodeCursor(last.user.id) : null,
      limit,
    };
  }

  async getUser(userId: string) {
    const [row] = await this.db
      .select({ user: users, spk: spkWallets.balance })
      .from(users)
      .leftJoin(spkWallets, eq(spkWallets.userId, users.id))
      .where(eq(users.id, userId))
      .limit(1);
    if (!row) {
      throw new ApiException(404, 'HTTP_ERROR', 'Пользователь не найден.');
    }
    const orders = await this.db
      .select()
      .from(starsOrders)
      .where(eq(starsOrders.userId, userId))
      .orderBy(desc(starsOrders.createdAt))
      .limit(10);
    return {
      ...this.toUserListItem(row.user, row.spk ?? 0),
      language_code: row.user.languageCode,
      is_premium: row.user.isPremium,
      restriction_reason: row.user.restrictionReason,
      restricted_at: row.user.restrictedAt ? row.user.restrictedAt.toISOString() : null,
      recent_stars_orders: orders.map((order) => ({
        id: order.id,
        status: order.status,
        spk_amount: order.spkAmountSnapshot,
        stars_price: order.starsPriceSnapshot,
        created_at: order.createdAt.toISOString(),
      })),
    };
  }

  async restrictUser(
    actor: AuthenticatedAdmin,
    userId: string,
    status: 'active' | 'restricted',
    reason: string | undefined,
    ip?: string,
  ) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new ApiException(404, 'HTTP_ERROR', 'Пользователь не найден.');
    }
    if (status === 'restricted' && (!reason || reason.trim().length < 3)) {
      throw new ApiException(400, 'HTTP_ERROR', 'Для ограничения нужна причина.');
    }
    await this.db
      .update(users)
      .set({
        status,
        restrictionReason: status === 'restricted' ? reason!.trim() : null,
        restrictedAt: status === 'restricted' ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
    await this.audit.record({
      adminUserId: actor.id,
      action: status === 'restricted' ? 'users.restrict' : 'users.unrestrict',
      resource: 'user',
      resourceId: userId,
      payload: { reason: reason ?? null },
      ip,
    });
    return this.getUser(userId);
  }

  async gamesOverview() {
    const rounds = await this.db.select().from(adminGameRounds);
    const byGame = (['rocket', 'duel', 'ball'] as AdminGameKind[]).map((game) => {
      const items = rounds.filter((row) => row.game === game);
      return {
        game,
        rounds: items.length,
        settled: items.filter((row) => row.status === 'SETTLED').length,
        open: items.filter((row) => row.status === 'OPEN' || row.status === 'RUNNING').length,
      };
    });
    const maintenance = await Promise.all(
      (['rocket', 'duel', 'ball'] as AdminGameKind[]).map(async (game) => ({
        game,
        ...(await this.readMaintenance(game)),
      })),
    );
    return {
      adapter: 'read-model',
      can_assign_winner: false,
      games: byGame,
      maintenance,
    };
  }

  async listRounds(query: { game?: unknown; cursor?: unknown; limit?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [];
    if (typeof query.game === 'string') {
      if (!isAdminGameKind(query.game)) {
        throw new ApiException(400, 'HTTP_ERROR', 'Некорректный тип игры.');
      }
      conditions.push(eq(adminGameRounds.game, query.game));
    }
    if (cursor) {
      conditions.push(
        sql`(${adminGameRounds.startedAt}, ${adminGameRounds.id}) < (
          select started_at, id from admin_game_rounds where id = ${cursor}
        )`,
      );
    }
    const rows = await this.db
      .select()
      .from(adminGameRounds)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(adminGameRounds.startedAt), desc(adminGameRounds.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => ({
        id: row.id,
        game: row.game,
        public_code: row.publicCode,
        status: row.status,
        players_count: row.playersCount,
        pot_nanotons: row.potNanotons.toString(),
        fee_bps_snapshot: row.feeBpsSnapshot,
        outcome_summary: row.outcomeSummary,
        started_at: row.startedAt.toISOString(),
        settled_at: row.settledAt ? row.settledAt.toISOString() : null,
      })),
      next_cursor: rows.length > limit && last ? encodeCursor(last.id) : null,
      limit,
      adapter: 'read-model',
    };
  }

  async setMaintenance(
    actor: AuthenticatedAdmin,
    gameRaw: string,
    input: { enabled: boolean; stop_new_rounds: boolean; reason: string },
    ip?: string,
  ) {
    if (!isAdminGameKind(gameRaw)) {
      throw new ApiException(400, 'HTTP_ERROR', 'Некорректный тип игры.');
    }
    const key = gameMaintenanceKey(gameRaw);
    const value = {
      enabled: input.enabled,
      stop_new_rounds: input.stop_new_rounds,
      reason: input.reason,
      updated_by: actor.id,
      updated_at: new Date().toISOString(),
    };
    const [existing] = await this.db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, key))
      .limit(1);
    if (existing) {
      await this.db
        .update(platformSettings)
        .set({ value, version: existing.version + 1, updatedAt: new Date() })
        .where(eq(platformSettings.key, key));
    } else {
      await this.db.insert(platformSettings).values({ key, value, version: 1 });
    }
    await this.audit.record({
      adminUserId: actor.id,
      action: 'games.maintenance',
      resource: 'game',
      resourceId: gameRaw,
      payload: value,
      ip,
    });
    return { game: gameRaw, ...value, can_assign_winner: false };
  }

  async financeSummary() {
    const ops = await this.db.select().from(adminTonOperations);
    const sum = (kind: string, status?: string) =>
      ops
        .filter((row) => row.kind === kind && (!status || row.status === status))
        .reduce((acc, row) => acc + row.amountNanotons, 0n);
    return {
      adapter: 'read-model',
      deposits_nanotons: sum('deposit', 'confirmed').toString(),
      withdrawals_nanotons: sum('withdrawal', 'done').toString(),
      fees_nanotons: sum('game_fee').toString(),
      pending_withdrawals: ops.filter((row) => row.kind === 'withdrawal' && row.status === 'pending').length,
      operations_total: ops.length,
    };
  }

  async listTonOperations(query: { cursor?: unknown; limit?: unknown; kind?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [];
    if (typeof query.kind === 'string' && query.kind) {
      conditions.push(eq(adminTonOperations.kind, query.kind));
    }
    if (cursor) {
      conditions.push(
        sql`(${adminTonOperations.createdAt}, ${adminTonOperations.id}) < (
          select created_at, id from admin_ton_operations where id = ${cursor}
        )`,
      );
    }
    const rows = await this.db
      .select({ op: adminTonOperations, user: users })
      .from(adminTonOperations)
      .leftJoin(users, eq(users.id, adminTonOperations.userId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(adminTonOperations.createdAt), desc(adminTonOperations.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => ({
        id: row.op.id,
        kind: row.op.kind,
        amount_nanotons: row.op.amountNanotons.toString(),
        status: row.op.status,
        reference: row.op.reference,
        user_id: row.op.userId,
        user_display_name: row.user?.displayName ?? null,
        created_at: row.op.createdAt.toISOString(),
      })),
      next_cursor: rows.length > limit && last ? encodeCursor(last.op.id) : null,
      limit,
      adapter: 'read-model',
    };
  }

  async listGifts(query: { cursor?: unknown; limit?: unknown; q?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [];
    if (typeof query.q === 'string' && query.q.trim()) {
      const q = `%${query.q.trim()}%`;
      conditions.push(or(ilike(adminGiftItems.title, q), ilike(adminGiftItems.telegramUniqueId, q))!);
    }
    if (cursor) {
      conditions.push(
        sql`(${adminGiftItems.createdAt}, ${adminGiftItems.id}) < (
          select created_at, id from admin_gift_items where id = ${cursor}
        )`,
      );
    }
    const rows = await this.db
      .select({ gift: adminGiftItems, user: users })
      .from(adminGiftItems)
      .leftJoin(users, eq(users.id, adminGiftItems.ownerUserId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(adminGiftItems.createdAt), desc(adminGiftItems.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => ({
        id: row.gift.id,
        telegram_unique_id: row.gift.telegramUniqueId,
        title: row.gift.title,
        owner_user_id: row.gift.ownerUserId,
        owner_display_name: row.user?.displayName ?? null,
        custody_status: row.gift.custodyStatus,
        listing_status: row.gift.listingStatus,
        price_nanotons: row.gift.priceNanotons != null ? row.gift.priceNanotons.toString() : null,
        created_at: row.gift.createdAt.toISOString(),
      })),
      next_cursor: rows.length > limit && last ? encodeCursor(last.gift.id) : null,
      limit,
      adapter: 'read-model',
      unique_ids: true,
    };
  }

  async listTickets(query: { cursor?: unknown; limit?: unknown; status?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [];
    if (typeof query.status === 'string' && ['open', 'pending', 'closed'].includes(query.status)) {
      conditions.push(eq(tickets.status, query.status as 'open' | 'pending' | 'closed'));
    }
    if (cursor) {
      conditions.push(
        sql`(${tickets.createdAt}, ${tickets.id}) < (select created_at, id from tickets where id = ${cursor})`,
      );
    }
    const rows = await this.db
      .select({ ticket: tickets, user: users })
      .from(tickets)
      .leftJoin(users, eq(users.id, tickets.userId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(tickets.createdAt), desc(tickets.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => this.toTicket(row.ticket, row.user?.displayName ?? null)),
      next_cursor: rows.length > limit && last ? encodeCursor(last.ticket.id) : null,
      limit,
    };
  }

  async updateTicket(actor: AuthenticatedAdmin, ticketId: string, status: 'open' | 'pending' | 'closed', ip?: string) {
    const [ticket] = await this.db.select().from(tickets).where(eq(tickets.id, ticketId)).limit(1);
    if (!ticket) {
      throw new ApiException(404, 'HTTP_ERROR', 'Обращение не найдено.');
    }
    const [updated] = await this.db
      .update(tickets)
      .set({ status, updatedAt: new Date() })
      .where(eq(tickets.id, ticketId))
      .returning();
    await this.audit.record({
      adminUserId: actor.id,
      action: 'support.ticket.update',
      resource: 'ticket',
      resourceId: ticketId,
      payload: { status },
      ip,
    });
    return this.toTicket(updated, null);
  }

  async listSettings() {
    const rows = await this.db.select().from(platformSettings).orderBy(platformSettings.key);
    return rows.map((row) => ({
      key: row.key,
      value: row.value,
      version: row.version,
      updated_at: row.updatedAt.toISOString(),
    }));
  }

  async updateSetting(actor: AuthenticatedAdmin, key: string, value: unknown, reason: string, ip?: string) {
    if (!key || key.length > 80) {
      throw new ApiException(400, 'HTTP_ERROR', 'Некорректный ключ настройки.');
    }
    if (key === 'game_fee_bps') {
      const numeric = Number(value);
      if (!Number.isInteger(numeric) || numeric < 0 || numeric > 2000) {
        throw new ApiException(400, 'HTTP_ERROR', 'Игровая комиссия должна быть целым числом от 0 до 2000.');
      }
    }
    const [existing] = await this.db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, key))
      .limit(1);
    const nextVersion = (existing?.version ?? 0) + 1;
    if (existing) {
      await this.db
        .update(platformSettings)
        .set({ value, version: nextVersion, updatedAt: new Date() })
        .where(eq(platformSettings.key, key));
    } else {
      await this.db.insert(platformSettings).values({ key, value, version: nextVersion });
    }
    await this.audit.record({
      adminUserId: actor.id,
      action: 'settings.update',
      resource: 'platform_setting',
      resourceId: key,
      payload: {
        reason,
        previous: existing?.value ?? null,
        next: value,
        version: nextVersion,
        note: 'Новые комиссии применяются только к будущим раундам; снимок старых раундов не переписывается.',
      },
      ip,
    });
    return { key, value, version: nextVersion };
  }

  async listAudit(query: { cursor?: unknown; limit?: unknown }) {
    const limit = parseLimit(query.limit, 30);
    const cursor = decodeCursor(query.cursor);
    const conditions = [];
    if (cursor) {
      conditions.push(
        sql`(${adminAuditLog.createdAt}, ${adminAuditLog.id}) < (
          select created_at, id from admin_audit_log where id = ${cursor}
        )`,
      );
    }
    const rows = await this.db
      .select({ log: adminAuditLog, admin: adminUsers })
      .from(adminAuditLog)
      .leftJoin(adminUsers, eq(adminUsers.id, adminAuditLog.adminUserId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(adminAuditLog.createdAt), desc(adminAuditLog.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => ({
        id: row.log.id,
        admin_user_id: row.log.adminUserId,
        admin_email: row.admin?.email ?? null,
        action: row.log.action,
        resource: row.log.resource,
        resource_id: row.log.resourceId,
        payload: row.log.payload,
        ip: row.log.ip,
        created_at: row.log.createdAt.toISOString(),
      })),
      next_cursor: rows.length > limit && last ? encodeCursor(last.log.id) : null,
      limit,
      append_only: true,
    };
  }

  async listPaymentEvents(orderId: string) {
    const rows = await this.db
      .select()
      .from(paymentEvents)
      .where(eq(paymentEvents.orderId, orderId))
      .orderBy(desc(paymentEvents.createdAt))
      .limit(100);
    return rows.map((row) => ({
      id: row.id,
      event_type: row.eventType,
      payment_id: row.paymentId,
      payload: row.payload,
      created_at: row.createdAt.toISOString(),
    }));
  }

  async listStarPayments(query: { cursor?: unknown; limit?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [];
    if (cursor) {
      conditions.push(
        sql`(${starPayments.createdAt}, ${starPayments.id}) < (
          select created_at, id from star_payments where id = ${cursor}
        )`,
      );
    }
    const rows = await this.db
      .select({ payment: starPayments, user: users, order: starsOrders })
      .from(starPayments)
      .innerJoin(users, eq(users.id, starPayments.userId))
      .innerJoin(starsOrders, eq(starsOrders.id, starPayments.orderId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(starPayments.createdAt), desc(starPayments.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => ({
        id: row.payment.id,
        order_id: row.payment.orderId,
        user_id: row.payment.userId,
        user_display_name: row.user.displayName,
        telegram_payment_charge_id: row.payment.telegramPaymentChargeId,
        currency: row.payment.currency,
        total_amount: row.payment.totalAmount,
        order_status: row.order.status,
        refunded_at: row.payment.refundedAt ? row.payment.refundedAt.toISOString() : null,
        created_at: row.payment.createdAt.toISOString(),
      })),
      next_cursor: rows.length > limit && last ? encodeCursor(last.payment.id) : null,
      limit,
    };
  }

  private async readMaintenance(game: AdminGameKind) {
    const [row] = await this.db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, gameMaintenanceKey(game)))
      .limit(1);
    const value = (row?.value ?? {}) as {
      enabled?: unknown;
      stop_new_rounds?: unknown;
      reason?: unknown;
    };
    return {
      enabled: value.enabled === true,
      stop_new_rounds: value.stop_new_rounds === true,
      reason: typeof value.reason === 'string' ? value.reason : null,
      version: row?.version ?? 0,
    };
  }

  private toUserListItem(user: typeof users.$inferSelect, spkBalance: number) {
    return {
      id: user.id,
      telegram_id: user.telegramId,
      username: user.username,
      display_name: user.displayName,
      photo_url: user.photoUrl,
      status: user.status,
      spk_balance: spkBalance,
      created_at: user.createdAt.toISOString(),
    };
  }

  private toTicket(ticket: typeof tickets.$inferSelect, displayName: string | null) {
    return {
      id: ticket.id,
      user_id: ticket.userId,
      user_display_name: displayName,
      order_id: ticket.orderId,
      payment_id: ticket.paymentId,
      status: ticket.status,
      subject: ticket.subject,
      body: ticket.body,
      created_at: ticket.createdAt.toISOString(),
      updated_at: ticket.updatedAt.toISOString(),
    };
  }
}
