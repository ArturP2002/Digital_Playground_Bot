import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { tonScanCursors } from '../db/schema';
import type { TonScanCursor, TonScanResult } from './ton-chain.client';

export type TonScanKind = 'incoming' | 'outgoing';

export interface TonScanCursorState {
  cursor: TonScanCursor | null;
  gap: boolean;
  backfill: TonScanCursor | null;
  pendingNewest: TonScanCursor | null;
}

@Injectable()
export class TonScanCursorStore {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async read(address: string, kind: TonScanKind): Promise<TonScanCursorState> {
    const [row] = await this.db
      .select()
      .from(tonScanCursors)
      .where(and(eq(tonScanCursors.address, address), eq(tonScanCursors.kind, kind)))
      .limit(1);
    if (!row) {
      return { cursor: null, gap: false, backfill: null, pendingNewest: null };
    }
    return {
      cursor: row.lt && row.hash ? { lt: row.lt, hash: row.hash } : null,
      gap: row.gap,
      backfill: row.backfillLt && row.backfillHash ? { lt: row.backfillLt, hash: row.backfillHash } : null,
      pendingNewest:
        row.pendingNewestLt && row.pendingNewestHash
          ? { lt: row.pendingNewestLt, hash: row.pendingNewestHash }
          : null,
    };
  }

  async markGap(
    address: string,
    kind: TonScanKind,
    state: TonScanCursorState,
    scanned: Pick<TonScanResult<unknown>, 'newest' | 'oldest'>,
    lastError: string,
  ) {
    await this.upsert(address, kind, {
      lt: state.cursor?.lt ?? null,
      hash: state.cursor?.hash ?? null,
      gap: true,
      backfillLt: scanned.oldest?.lt ?? state.backfill?.lt ?? null,
      backfillHash: scanned.oldest?.hash ?? state.backfill?.hash ?? null,
      pendingNewestLt: scanned.newest?.lt ?? state.pendingNewest?.lt ?? null,
      pendingNewestHash: scanned.newest?.hash ?? state.pendingNewest?.hash ?? null,
      lastError,
    });
  }

  async markCaughtUp(address: string, kind: TonScanKind, newest: TonScanCursor | null) {
    if (!newest) return;
    await this.upsert(address, kind, {
      lt: newest.lt,
      hash: newest.hash,
      gap: false,
      backfillLt: null,
      backfillHash: null,
      pendingNewestLt: null,
      pendingNewestHash: null,
      lastError: null,
    });
  }

  async markBackfillProgress(
    address: string,
    kind: TonScanKind,
    state: TonScanCursorState,
    oldest: TonScanCursor | null,
    lastError: string,
  ) {
    await this.upsert(address, kind, {
      lt: state.cursor?.lt ?? null,
      hash: state.cursor?.hash ?? null,
      gap: true,
      backfillLt: oldest?.lt ?? state.backfill?.lt ?? null,
      backfillHash: oldest?.hash ?? state.backfill?.hash ?? null,
      pendingNewestLt: state.pendingNewest?.lt ?? null,
      pendingNewestHash: state.pendingNewest?.hash ?? null,
      lastError,
    });
  }

  private async upsert(
    address: string,
    kind: TonScanKind,
    values: {
      lt: string | null;
      hash: string | null;
      gap: boolean;
      backfillLt: string | null;
      backfillHash: string | null;
      pendingNewestLt: string | null;
      pendingNewestHash: string | null;
      lastError: string | null;
    },
  ) {
    await this.db
      .insert(tonScanCursors)
      .values({
        address,
        kind,
        ...values,
        lastScanAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [tonScanCursors.address, tonScanCursors.kind],
        set: {
          ...values,
          lastScanAt: new Date(),
          updatedAt: new Date(),
        },
      });
  }
}
