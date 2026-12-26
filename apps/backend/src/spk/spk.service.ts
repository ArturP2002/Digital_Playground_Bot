import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { decodeCursor, encodeCursor, parseLimit } from '../common/query';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { ledgerAccounts, ledgerEntries, ledgerTransactions, spkPackages, spkWallets } from '../db/schema';
import { UsersService } from '../users/users.service';
import { isSpkOperationType, userSpkAccountCode } from './spk.constants';

@Injectable()
export class SpkService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(UsersService) private readonly usersService: UsersService,
  ) {}

  async getWallet(userId: string) {
    await this.usersService.ensureSpkWalletForUser(userId);
    const [wallet] = await this.db
      .select()
      .from(spkWallets)
      .where(eq(spkWallets.userId, userId))
      .limit(1);

    return {
      currency: 'SPK' as const,
      balance: wallet?.balance ?? 0,
      updated_at: (wallet?.updatedAt ?? new Date()).toISOString(),
    };
  }

  async listPackages() {
    const rows = await this.db
      .select()
      .from(spkPackages)
      .where(eq(spkPackages.status, 'published'))
      .orderBy(spkPackages.sortOrder, spkPackages.spkAmount);

    return rows.map((row) => ({
      id: row.id,
      sku: row.sku,
      title: row.title,
      description: row.description,
      spk_amount: row.spkAmount,
      stars_price: row.starsPrice,
      image_url: row.imageUrl,
      is_featured: row.isFeatured,
      sort_order: row.sortOrder,
    }));
  }

  async listTransactions(
    userId: string,
    query: { cursor?: unknown; limit?: unknown; type?: unknown },
  ) {
    const limit = parseLimit(query.limit);
    const cursor = decodeCursor(query.cursor);
    const type = this.parseType(query.type);

    const accountCode = userSpkAccountCode(userId);
    const conditions = [eq(ledgerAccounts.code, accountCode)];
    if (type) {
      conditions.push(eq(ledgerTransactions.entryType, type));
    }
    if (cursor) {
      conditions.push(await this.cursorCondition(userId, cursor));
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
    const nextCursor =
      rows.length > limit && last
        ? encodeCursor(last.transaction.id)
        : null;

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
          reference_type: typeof meta.reference_type === 'string' ? meta.reference_type : null,
          reference_id: typeof meta.reference_id === 'string' ? meta.reference_id : null,
          reason: typeof meta.reason === 'string' ? meta.reason : null,
          status: typeof meta.status === 'string' ? meta.status : 'posted',
          created_at: row.transaction.createdAt.toISOString(),
        };
      }),
      next_cursor: nextCursor,
      limit,
    };
  }

  private parseType(raw: unknown): string | null {
    if (raw == null || raw === '') return null;
    if (typeof raw !== 'string' || !isSpkOperationType(raw)) {
      throw new ApiException(400, 'HTTP_ERROR', 'Некорректный фильтр типа операции.');
    }
    return raw;
  }

  private async cursorCondition(userId: string, cursorId: string) {
    const accountCode = userSpkAccountCode(userId);
    const [cursorRow] = await this.db
      .select({ id: ledgerTransactions.id })
      .from(ledgerEntries)
      .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, ledgerEntries.transactionId))
      .innerJoin(ledgerAccounts, eq(ledgerAccounts.id, ledgerEntries.accountId))
      .where(and(eq(ledgerAccounts.code, accountCode), eq(ledgerTransactions.id, cursorId)))
      .limit(1);

    if (!cursorRow) {
      throw new ApiException(400, 'HTTP_ERROR', 'Некорректный указатель страницы.');
    }

    return sql`(${ledgerTransactions.createdAt}, ${ledgerTransactions.id}) < (
      select created_at, id from ledger_transactions where id = ${cursorId}
    )`;
  }
}

export async function assertLedgerBalanced(db: Database, transactionId: string): Promise<void> {
  const [row] = await db
    .select({
      debit: sql<number>`coalesce(sum(${ledgerEntries.debit}), 0)`,
      credit: sql<number>`coalesce(sum(${ledgerEntries.credit}), 0)`,
    })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.transactionId, transactionId));
  if (!row || Number(row.debit) !== Number(row.credit)) {
    throw new Error(`Ledger transaction ${transactionId} is not balanced`);
  }
}
