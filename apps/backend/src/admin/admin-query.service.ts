import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { decodeCursor, encodeCursor, parseLimit } from '../common/query';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import {
  adminAuditLog,
  adminGameRounds,
  duels,
  gameRounds,
  gameStakes,
  adminGiftItems,
  adminUsers,
  deposits,
  giftListings,
  gifts,
  withdrawals,
  paymentEvents,
  gameRulesVersions,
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
    const [liveRoundCount] = await this.db.select({ count: sql<number>`count(*)` }).from(gameRounds);
    const [demoRoundCount] = await this.db.select({ count: sql<number>`count(*)` }).from(adminGameRounds);
    const roundCount = Number(liveRoundCount?.count ?? 0) > 0 ? liveRoundCount : demoRoundCount;
    const [liveGiftCount] = await this.db.select({ count: sql<number>`count(*)` }).from(gifts);
    const [demoGiftCount] = await this.db.select({ count: sql<number>`count(*)` }).from(adminGiftItems);
    const giftCount = Number(liveGiftCount?.count ?? 0) > 0 ? liveGiftCount : demoGiftCount;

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
        games: 'живые дуэли, Ракета и Шар; победителя назначить нельзя',
        finance_ton: 'живые депозиты и выводы TON ledger; ручной paid отсутствует',
        gifts: 'живой custody inventory по telegram_unique_id; demo-строки только если SEED_DEMO и живых подарков ещё нет',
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
    const liveRounds = await this.db
      .select({ game: gameRounds.game, status: gameRounds.status })
      .from(gameRounds);
    const byGame = (['rocket', 'duel', 'ball'] as AdminGameKind[]).map((game) => {
      const items = liveRounds.filter((row) => row.game === game);
      return {
        game,
        rounds: items.length,
        settled: items.filter((row) => row.status === 'settled').length,
        open: items.filter((row) => row.status === 'open' || row.status === 'running' || row.status === 'locked')
          .length,
      };
    });
    const maintenance = await Promise.all(
      (['rocket', 'duel', 'ball'] as AdminGameKind[]).map(async (game) => ({
        game,
        ...(await this.readMaintenance(game)),
      })),
    );
    return {
      adapter: 'live-games',
      can_assign_winner: false,
      games: byGame,
      maintenance,
    };
  }

  async listRounds(query: { game?: unknown; cursor?: unknown; limit?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    if (typeof query.game === 'string' && !isAdminGameKind(query.game)) {
      throw new ApiException(400, 'HTTP_ERROR', 'Некорректный тип игры.');
    }
    const game = typeof query.game === 'string' ? query.game : null;

    const pageSize = limit + 1;
    let cursorAt: Date | null = null;
    if (cursor) {
      const [liveCursor] = await this.db
        .select({ createdAt: gameRounds.createdAt })
        .from(gameRounds)
        .where(eq(gameRounds.id, cursor))
        .limit(1);
      const [demoCursor] = liveCursor
        ? [null]
        : await this.db
            .select({ startedAt: adminGameRounds.startedAt })
            .from(adminGameRounds)
            .where(eq(adminGameRounds.id, cursor))
            .limit(1);
      cursorAt = liveCursor?.createdAt ?? demoCursor?.startedAt ?? null;
      if (!cursorAt) {
        throw new ApiException(400, 'HTTP_ERROR', 'Некорректный указатель страницы.');
      }
    }

    const liveOlder = cursor && cursorAt
      ? sql`(${gameRounds.createdAt}, ${gameRounds.id}) < (${cursorAt}, ${cursor})`
      : undefined;
    const liveDuels =
      !game || game === 'duel'
        ? (
            await this.db
              .select({ round: gameRounds, duel: duels })
              .from(gameRounds)
              .innerJoin(duels, eq(duels.roundId, gameRounds.id))
              .where(and(eq(gameRounds.game, 'duel'), liveOlder))
              .orderBy(desc(gameRounds.createdAt), desc(gameRounds.id))
              .limit(pageSize)
          ).map((row) => ({
            id: row.round.id,
            game: 'duel' as const,
            public_code: row.round.publicCode,
            status: row.round.status.toUpperCase(),
            players_count: row.duel.opponentUserId ? 2 : 1,
            pot_nanotons: row.round.potNanotons.toString(),
            fee_bps_snapshot: row.round.feeBpsSnapshot,
            outcome_summary:
              row.round.status === 'settled'
                ? `Победитель ${row.duel.winnerSide ?? '—'} · приз ${row.round.prizeNanotons.toString()}`
                : row.round.status === 'cancelled'
                  ? 'Отмена до фиксации, возврат без комиссии'
                  : null,
            started_at: row.round.createdAt.toISOString(),
            settled_at: row.round.settledAt ? row.round.settledAt.toISOString() : null,
          }))
        : [];

    const sharedGames = (['rocket', 'ball'] as const).filter((kind) => !game || game === kind);
    const liveShared = [];
    for (const kind of sharedGames) {
      const rounds = await this.db
        .select()
        .from(gameRounds)
        .where(and(eq(gameRounds.game, kind), liveOlder))
        .orderBy(desc(gameRounds.createdAt), desc(gameRounds.id))
        .limit(pageSize);
      const roundIds = rounds.map((round) => round.id);
      const stakes = roundIds.length
        ? await this.db
            .select({ roundId: gameStakes.roundId, userId: gameStakes.userId, status: gameStakes.status })
            .from(gameStakes)
            .where(inArray(gameStakes.roundId, roundIds))
        : [];
      const stakesByRound = new Map<string, typeof stakes>();
      for (const stake of stakes) {
        const list = stakesByRound.get(stake.roundId) ?? [];
        list.push(stake);
        stakesByRound.set(stake.roundId, list);
      }
      for (const round of rounds) {
        const roundStakes = stakesByRound.get(round.id) ?? [];
        const remainingPlayers = roundStakes.filter((row) => row.status !== 'refunded');
        liveShared.push({
          id: round.id,
          game: kind,
          public_code: round.publicCode,
          status: round.status.toUpperCase(),
          players_count: remainingPlayers.length > 0 ? remainingPlayers.length : roundStakes.length,
          pot_nanotons: round.potNanotons.toString(),
          fee_bps_snapshot: round.feeBpsSnapshot,
          outcome_summary:
            round.status === 'settled'
              ? kind === 'rocket'
                ? `Остановка · приз ${round.prizeNanotons.toString()}`
                : `Сектор ${round.winningSector ?? '—'} · приз ${round.prizeNanotons.toString()}`
              : round.status === 'cancelled'
                ? 'Отмена до фиксации, возврат без комиссии'
                : null,
          started_at: round.createdAt.toISOString(),
          settled_at: round.settledAt ? round.settledAt.toISOString() : null,
        });
      }
    }

    const liveSharedRows = await this.db
      .select({ game: gameRounds.game })
      .from(gameRounds)
      .where(inArray(gameRounds.game, ['rocket', 'ball']));
    const liveSharedKinds = new Set(liveSharedRows.map((row) => row.game));
    const hideDemoShared =
      game === 'duel' ||
      (game == null && liveSharedKinds.size > 0) ||
      ((game === 'rocket' || game === 'ball') && liveSharedKinds.has(game));
    const conditions = [sql`${adminGameRounds.id} not in (select id from game_rounds)`];
    if (game === 'rocket' || game === 'ball') {
      conditions.push(eq(adminGameRounds.game, game as AdminGameKind));
    } else if (!game) {
      conditions.push(sql`${adminGameRounds.game} <> 'duel'`);
    }
    if (cursor && cursorAt) {
      conditions.push(sql`(${adminGameRounds.startedAt}, ${adminGameRounds.id}) < (${cursorAt}, ${cursor})`);
    }
    const readModel = hideDemoShared
      ? []
      : await this.db
          .select()
          .from(adminGameRounds)
          .where(and(...conditions))
          .orderBy(desc(adminGameRounds.startedAt), desc(adminGameRounds.id))
          .limit(pageSize);

    const merged = [
      ...liveDuels,
      ...liveShared,
      ...readModel.map((row) => ({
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
    ].sort((a, b) => {
      const byTime = Date.parse(b.started_at) - Date.parse(a.started_at);
      if (byTime !== 0) return byTime;
      return b.id.localeCompare(a.id);
    });

    const page = merged.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page,
      next_cursor: merged.length > limit && last ? encodeCursor(last.id) : null,
      limit,
      adapter: 'live-games',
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
    const [depositAgg] = await this.db
      .select({
        total: count(),
        credited: sql<string>`coalesce(sum(case when ${deposits.status} = 'confirmed' then coalesce(${deposits.creditedNanotons}, ${deposits.amountNanotons}) else 0 end), 0)`,
      })
      .from(deposits);
    const [withdrawalAgg] = await this.db
      .select({
        total: count(),
        withdrawn: sql<string>`coalesce(sum(case when ${withdrawals.status} = 'confirmed' then ${withdrawals.amountNanotons} else 0 end), 0)`,
        fees: sql<string>`coalesce(sum(case when ${withdrawals.status} = 'confirmed' then ${withdrawals.networkFeeNanotons} else 0 end), 0)`,
      })
      .from(withdrawals);
    const [pendingAgg] = await this.db
      .select({ total: count() })
      .from(withdrawals)
      .where(inArray(withdrawals.status, ['reserved', 'submitted', 'requires_review']));
    return {
      adapter: 'live-ledger',
      deposits_nanotons: String(depositAgg?.credited ?? '0'),
      withdrawals_nanotons: String(withdrawalAgg?.withdrawn ?? '0'),
      fees_nanotons: String(withdrawalAgg?.fees ?? '0'),
      pending_withdrawals: Number(pendingAgg?.total ?? 0),
      operations_total: Number(depositAgg?.total ?? 0) + Number(withdrawalAgg?.total ?? 0),
    };
  }

  async listTonOperations(query: { cursor?: unknown; limit?: unknown; kind?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const kind = typeof query.kind === 'string' ? query.kind : '';
    const cursorPoint = cursor ? await this.findTonOperationCursor(cursor) : null;

    const depositRows =
      !kind || kind === 'deposit'
        ? await this.db
            .select({ op: deposits, user: users })
            .from(deposits)
            .leftJoin(users, eq(users.id, deposits.userId))
            .where(
              cursorPoint
                ? sql`(${deposits.createdAt}, ${deposits.id}) < (${cursorPoint.createdAt}, ${cursorPoint.id})`
                : undefined,
            )
            .orderBy(desc(deposits.createdAt), desc(deposits.id))
            .limit(limit + 1)
        : [];
    const withdrawalRows =
      !kind || kind === 'withdrawal'
        ? await this.db
            .select({ op: withdrawals, user: users })
            .from(withdrawals)
            .leftJoin(users, eq(users.id, withdrawals.userId))
            .where(
              cursorPoint
                ? sql`(${withdrawals.createdAt}, ${withdrawals.id}) < (${cursorPoint.createdAt}, ${cursorPoint.id})`
                : undefined,
            )
            .orderBy(desc(withdrawals.createdAt), desc(withdrawals.id))
            .limit(limit + 1)
        : [];

    const merged = [
      ...depositRows.map((row) => ({
        id: row.op.id,
        kind: 'deposit',
        amount_nanotons: (row.op.creditedNanotons ?? row.op.amountNanotons).toString(),
        status: row.op.status === 'confirmed' ? 'confirmed' : row.op.status,
        reference: row.op.memo,
        user_id: row.op.userId,
        user_display_name: row.user?.displayName ?? null,
        created_at: row.op.createdAt.toISOString(),
        createdAt: row.op.createdAt,
      })),
      ...withdrawalRows.map((row) => ({
        id: row.op.id,
        kind: 'withdrawal',
        amount_nanotons: row.op.amountNanotons.toString(),
        status: row.op.status,
        reference: row.op.txHash || `wd_${row.op.id}`,
        user_id: row.op.userId,
        user_display_name: row.user?.displayName ?? null,
        created_at: row.op.createdAt.toISOString(),
        createdAt: row.op.createdAt,
      })),
    ].sort((a, b) => {
      const delta = b.createdAt.getTime() - a.createdAt.getTime();
      if (delta !== 0) return delta;
      return b.id.localeCompare(a.id);
    });

    const page = merged.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map(({ createdAt: _createdAt, ...row }) => row),
      next_cursor: merged.length > limit && last ? encodeCursor(last.id) : null,
      limit,
      adapter: 'live-ledger',
    };
  }

  private async findTonOperationCursor(id: string) {
    const [deposit] = await this.db
      .select({ id: deposits.id, createdAt: deposits.createdAt })
      .from(deposits)
      .where(eq(deposits.id, id))
      .limit(1);
    if (deposit) return deposit;
    const [withdrawal] = await this.db
      .select({ id: withdrawals.id, createdAt: withdrawals.createdAt })
      .from(withdrawals)
      .where(eq(withdrawals.id, id))
      .limit(1);
    return withdrawal ?? null;
  }

  async listGifts(query: { cursor?: unknown; limit?: unknown; q?: unknown }) {
    const [live] = await this.db.select({ count: sql<number>`count(*)` }).from(gifts);
    if (Number(live?.count ?? 0) > 0) {
      return this.listLiveGifts(query);
    }
    return this.listDemoGifts(query);
  }

  private async listLiveGifts(query: { cursor?: unknown; limit?: unknown; q?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [];
    if (typeof query.q === 'string' && query.q.trim()) {
      const q = `%${query.q.trim()}%`;
      conditions.push(or(ilike(gifts.title, q), ilike(gifts.telegramUniqueId, q))!);
    }
    if (cursor) {
      conditions.push(
        sql`(${gifts.createdAt}, ${gifts.id}) < (
          select created_at, id from gifts where id = ${cursor}
        )`,
      );
    }
    const rows = await this.db
      .select({ gift: gifts, user: users, listing: giftListings })
      .from(gifts)
      .leftJoin(users, eq(users.id, gifts.ownerUserId))
      .leftJoin(
        giftListings,
        and(eq(giftListings.giftId, gifts.id), eq(giftListings.status, 'active')),
      )
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(gifts.createdAt), desc(gifts.id))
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
        custody_status: row.gift.custodyStatus.toUpperCase(),
        listing_status: row.listing ? 'LISTED' : 'none',
        price_nanotons: row.listing ? row.listing.priceNanotons.toString() : null,
        created_at: row.gift.createdAt.toISOString(),
      })),
      next_cursor: rows.length > limit && last ? encodeCursor(last.gift.id) : null,
      limit,
      adapter: 'live-custody',
      unique_ids: true,
    };
  }

  private async listDemoGifts(query: { cursor?: unknown; limit?: unknown; q?: unknown }) {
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
    if (key === 'game_fee_bps') {
      await this.db
        .update(gameRulesVersions)
        .set({ feeBps: Number(value) })
        .where(eq(gameRulesVersions.active, true));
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
