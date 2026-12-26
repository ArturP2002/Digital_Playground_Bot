import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { decodeCursor, encodeCursor, parseLimit } from '../common/query';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import {
  adminSpkAdjustments,
  adminUsers,
  ledgerAccounts,
  ledgerEntries,
  ledgerTransactions,
  platformSettings,
  spkWallets,
  users,
} from '../db/schema';
import { SpkLedgerService } from '../spk/ledger.service';
import { userSpkAccountCode } from '../spk/spk.constants';
import type { AuthenticatedAdmin } from './admin-auth.service';
import { AdminAuditService } from './admin-audit.service';

@Injectable()
export class AdminSpkService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SpkLedgerService) private readonly ledger: SpkLedgerService,
    @Inject(AdminAuditService) private readonly audit: AdminAuditService,
  ) {}

  async listWallets(query: { cursor?: unknown; limit?: unknown; q?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [];
    if (cursor) {
      conditions.push(
        sql`(${spkWallets.updatedAt}, ${spkWallets.userId}) < (
          select updated_at, user_id from spk_wallets where user_id = ${cursor}
        )`,
      );
    }
    const rows = await this.db
      .select({ wallet: spkWallets, user: users })
      .from(spkWallets)
      .innerJoin(users, eq(users.id, spkWallets.userId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(spkWallets.updatedAt), desc(spkWallets.userId))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => ({
        user_id: row.user.id,
        display_name: row.user.displayName,
        telegram_id: row.user.telegramId,
        username: row.user.username,
        balance: row.wallet.balance,
        updated_at: row.wallet.updatedAt.toISOString(),
      })),
      next_cursor: rows.length > limit && last ? encodeCursor(last.wallet.userId) : null,
      limit,
    };
  }

  async listTransactions(userId: string, query: { cursor?: unknown; limit?: unknown; type?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const accountCode = userSpkAccountCode(userId);
    const conditions = [eq(ledgerAccounts.code, accountCode)];
    if (typeof query.type === 'string' && query.type) {
      conditions.push(eq(ledgerTransactions.entryType, query.type));
    }
    if (cursor) {
      conditions.push(
        sql`(${ledgerTransactions.createdAt}, ${ledgerTransactions.id}) < (
          select created_at, id from ledger_transactions where id = ${cursor}
        )`,
      );
    }
    const rows = await this.db
      .select({
        transaction: ledgerTransactions,
        debit: ledgerEntries.debit,
        credit: ledgerEntries.credit,
      })
      .from(ledgerEntries)
      .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, ledgerEntries.transactionId))
      .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, ledgerEntries.accountId))
      .where(and(...conditions))
      .orderBy(desc(ledgerTransactions.createdAt), desc(ledgerTransactions.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => {
        const meta = row.transaction.metadata ?? {};
        const amount =
          typeof meta.amount === 'number' ? meta.amount : row.credit > 0 ? row.credit : -row.debit;
        return {
          id: row.transaction.id,
          operation_type: row.transaction.entryType,
          amount,
          balance_after: typeof meta.balance_after === 'number' ? meta.balance_after : null,
          reason: typeof meta.reason === 'string' ? meta.reason : null,
          created_at: row.transaction.createdAt.toISOString(),
        };
      }),
      next_cursor: rows.length > limit && last ? encodeCursor(last.transaction.id) : null,
      limit,
    };
  }

  async listAdjustments(query: { cursor?: unknown; limit?: unknown; status?: unknown }) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const conditions = [];
    if (
      typeof query.status === 'string' &&
      ['pending_confirm', 'posted', 'cancelled'].includes(query.status)
    ) {
      conditions.push(
        eq(adminSpkAdjustments.status, query.status as 'pending_confirm' | 'posted' | 'cancelled'),
      );
    }
    if (cursor) {
      conditions.push(
        sql`(${adminSpkAdjustments.createdAt}, ${adminSpkAdjustments.id}) < (
          select created_at, id from admin_spk_adjustments where id = ${cursor}
        )`,
      );
    }
    const rows = await this.db
      .select({
        adjustment: adminSpkAdjustments,
        user: users,
        admin: adminUsers,
      })
      .from(adminSpkAdjustments)
      .innerJoin(users, eq(users.id, adminSpkAdjustments.userId))
      .innerJoin(adminUsers, eq(adminUsers.id, adminSpkAdjustments.adminUserId))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(adminSpkAdjustments.createdAt), desc(adminSpkAdjustments.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      items: page.map((row) => this.toAdjustment(row.adjustment, row.user.displayName, row.admin.email)),
      next_cursor: rows.length > limit && last ? encodeCursor(last.adjustment.id) : null,
      limit,
    };
  }

  async createAdjustment(
    actor: AuthenticatedAdmin,
    input: {
      user_id: string;
      direction: 'credit' | 'debit';
      amount: number;
      reason: string;
      confirm: boolean;
    },
    idempotencyKey: string,
    ip?: string,
  ) {
    if (!input.confirm) {
      throw new ApiException(400, 'HTTP_ERROR', 'Подтвердите операцию.');
    }
    const [user] = await this.db.select().from(users).where(eq(users.id, input.user_id)).limit(1);
    if (!user) {
      throw new ApiException(404, 'HTTP_ERROR', 'Пользователь не найден.');
    }

    const existing = await this.db
      .select()
      .from(adminSpkAdjustments)
      .where(and(eq(adminSpkAdjustments.idempotencyKey, idempotencyKey), eq(adminSpkAdjustments.adminUserId, actor.id)))
      .limit(1);
    if (existing[0]) {
      return this.resumeAdjustment(existing[0], actor, user.displayName, ip);
    }

    const threshold = await this.loadThreshold();
    const confirmRequired = input.amount >= threshold;

    const [created] = await this.db
      .insert(adminSpkAdjustments)
      .values({
        adminUserId: actor.id,
        userId: input.user_id,
        direction: input.direction,
        amount: input.amount,
        reason: input.reason.trim(),
        status: 'pending_confirm',
        confirmRequired,
        idempotencyKey,
      })
      .returning();

    await this.audit.record({
      adminUserId: actor.id,
      action: confirmRequired ? 'spk.adjust.request' : 'spk.adjust.create',
      resource: 'spk_adjustment',
      resourceId: created.id,
      payload: {
        user_id: input.user_id,
        direction: input.direction,
        amount: input.amount,
        reason: input.reason,
        confirm_required: confirmRequired,
        threshold,
      },
      ip,
    });

    if (confirmRequired) {
      return {
        ...this.toAdjustment(created, user.displayName, actor.email),
        needs_second_confirm: true,
        threshold,
      };
    }

    const posted = await this.postAdjustment(created.id, actor, ip);
    return { ...posted, needs_second_confirm: false, threshold };
  }

  async confirmAdjustment(actor: AuthenticatedAdmin, adjustmentId: string, confirm: boolean, ip?: string) {
    if (!confirm) {
      throw new ApiException(400, 'HTTP_ERROR', 'Подтвердите операцию.');
    }
    const [adjustment] = await this.db
      .select()
      .from(adminSpkAdjustments)
      .where(eq(adminSpkAdjustments.id, adjustmentId))
      .limit(1);
    if (!adjustment) {
      throw new ApiException(404, 'HTTP_ERROR', 'Корректировка не найдена.');
    }
    if (adjustment.status === 'posted') {
      const [user] = await this.db.select().from(users).where(eq(users.id, adjustment.userId)).limit(1);
      return this.toAdjustment(adjustment, user?.displayName ?? '', actor.email);
    }
    if (adjustment.status !== 'pending_confirm') {
      throw new ApiException(409, 'HTTP_ERROR', 'Корректировка уже закрыта.');
    }
    if (adjustment.confirmRequired && adjustment.adminUserId === actor.id) {
      throw new ApiException(403, 'FORBIDDEN', 'Крупную сумму должен подтвердить другой администратор.');
    }
    return this.postAdjustment(adjustment.id, actor, ip, actor.id);
  }

  private async resumeAdjustment(
    adjustment: typeof adminSpkAdjustments.$inferSelect,
    actor: AuthenticatedAdmin,
    displayName: string,
    ip?: string,
  ) {
    if (adjustment.status === 'posted') {
      return this.toAdjustment(adjustment, displayName, actor.email);
    }
    if (adjustment.status === 'pending_confirm' && !adjustment.confirmRequired) {
      const posted = await this.postAdjustment(adjustment.id, actor, ip);
      return { ...posted, needs_second_confirm: false };
    }
    return {
      ...this.toAdjustment(adjustment, displayName, actor.email),
      needs_second_confirm: adjustment.status === 'pending_confirm' && adjustment.confirmRequired,
    };
  }

  async cancelAdjustment(actor: AuthenticatedAdmin, adjustmentId: string, ip?: string) {
    const [adjustment] = await this.db
      .select()
      .from(adminSpkAdjustments)
      .where(eq(adminSpkAdjustments.id, adjustmentId))
      .limit(1);
    if (!adjustment) {
      throw new ApiException(404, 'HTTP_ERROR', 'Корректировка не найдена.');
    }
    if (adjustment.status !== 'pending_confirm') {
      throw new ApiException(409, 'HTTP_ERROR', 'Отменить можно только ожидающую корректировку.');
    }
    const [updated] = await this.db
      .update(adminSpkAdjustments)
      .set({ status: 'cancelled' })
      .where(eq(adminSpkAdjustments.id, adjustmentId))
      .returning();
    await this.audit.record({
      adminUserId: actor.id,
      action: 'spk.adjust.cancel',
      resource: 'spk_adjustment',
      resourceId: adjustmentId,
      ip,
    });
    return this.toAdjustment(updated, '', actor.email);
  }

  private async postAdjustment(
    adjustmentId: string,
    actor: AuthenticatedAdmin,
    ip?: string,
    confirmedBy?: string,
  ) {
    return this.db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(adminSpkAdjustments)
        .where(eq(adminSpkAdjustments.id, adjustmentId))
        .for('update')
        .limit(1);
      if (!locked) {
        throw new ApiException(404, 'HTTP_ERROR', 'Корректировка не найдена.');
      }
      if (locked.status === 'posted' && locked.ledgerTransactionId) {
        const [user] = await tx.select().from(users).where(eq(users.id, locked.userId)).limit(1);
        return this.toAdjustment(locked, user?.displayName ?? '', actor.email);
      }
      if (locked.status !== 'pending_confirm' && locked.status !== 'posted') {
        throw new ApiException(409, 'HTTP_ERROR', 'Корректировка уже закрыта.');
      }

      const posting = {
        userId: locked.userId,
        amount: locked.amount,
        entryType: locked.direction === 'credit' ? ('admin_credit' as const) : ('admin_debit' as const),
        businessRef: `admin_adjust:${locked.id}`,
        referenceType: 'admin_adjustment',
        referenceId: locked.id,
        reason: locked.reason,
        extra: {
          admin_user_id: locked.adminUserId,
          confirmed_by: confirmedBy ?? actor.id,
        },
      };
      const result =
        locked.direction === 'credit'
          ? await this.ledger.credit(tx, posting)
          : await this.ledger.debit(tx, posting);

      const [updated] = await tx
        .update(adminSpkAdjustments)
        .set({
          status: 'posted',
          confirmedByAdminId: confirmedBy ?? locked.adminUserId,
          ledgerTransactionId: result.transactionId,
          postedAt: new Date(),
        })
        .where(eq(adminSpkAdjustments.id, locked.id))
        .returning();

      await this.audit.record(
        {
          adminUserId: actor.id,
          action: 'spk.adjust.post',
          resource: 'spk_adjustment',
          resourceId: locked.id,
          payload: {
            user_id: locked.userId,
            direction: locked.direction,
            amount: locked.amount,
            reason: locked.reason,
            balance_after: result.balanceAfter,
            ledger_transaction_id: result.transactionId,
          },
          ip,
        },
        tx,
      );

      const [user] = await tx.select().from(users).where(eq(users.id, locked.userId)).limit(1);
      return {
        ...this.toAdjustment(updated, user?.displayName ?? '', actor.email),
        balance_after: result.balanceAfter,
      };
    });
  }

  private async loadThreshold(): Promise<number> {
    const [row] = await this.db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, 'spk.admin_adjust_second_confirm_threshold'))
      .limit(1);
    const value = Number(row?.value ?? 5000);
    return Number.isInteger(value) && value > 0 ? value : 5000;
  }

  private toAdjustment(
    row: typeof adminSpkAdjustments.$inferSelect,
    displayName: string,
    adminEmail: string,
  ) {
    return {
      id: row.id,
      user_id: row.userId,
      user_display_name: displayName,
      admin_user_id: row.adminUserId,
      admin_email: adminEmail,
      direction: row.direction,
      amount: row.amount,
      reason: row.reason,
      status: row.status,
      confirm_required: row.confirmRequired,
      confirmed_by_admin_id: row.confirmedByAdminId,
      ledger_transaction_id: row.ledgerTransactionId,
      created_at: row.createdAt.toISOString(),
      posted_at: row.postedAt ? row.postedAt.toISOString() : null,
    };
  }
}
