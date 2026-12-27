import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { realtimeEvents } from '../db/schema';
import type { DbTransaction } from '../db/tx';

export interface RealtimeEnvelope {
  event_id: string;
  seq: number;
  server_timestamp: string;
  schema_version: 1;
  channel: string;
  payload: Record<string, unknown>;
}

type Listener = (event: RealtimeEnvelope) => void;
type Executor = DbTransaction | Database;

@Injectable()
export class RealtimeService {
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly pending = new WeakMap<object, RealtimeEnvelope[]>();

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  subscribe(channel: string, listener: Listener): () => void {
    const set = this.listeners.get(channel) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(channel, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(channel);
    };
  }

  async publish(
    channel: string,
    eventType: string,
    payload: Record<string, unknown>,
    tx: Executor = this.db,
  ): Promise<RealtimeEnvelope> {
    if (tx === this.db) {
      let envelope!: RealtimeEnvelope;
      await this.db.transaction(async (inner) => {
        envelope = await this.insertLocked(inner, channel, eventType, payload);
      });
      this.emit(channel, envelope);
      return envelope;
    }

    const envelope = await this.insertLocked(tx, channel, eventType, payload);
    const queued = this.pending.get(tx) ?? [];
    queued.push(envelope);
    this.pending.set(tx, queued);
    return envelope;
  }

  /** Deliver events queued during a transaction. Call only after a successful commit. */
  flush(tx: Executor) {
    const queued = this.pending.get(tx);
    if (!queued) return;
    this.pending.delete(tx);
    for (const envelope of queued) {
      this.emit(envelope.channel, envelope);
    }
  }

  discard(tx: Executor) {
    this.pending.delete(tx);
  }

  /** Live ticks: delivered to subscribers without writing realtime_events. */
  broadcast(channel: string, eventType: string, payload: Record<string, unknown>): RealtimeEnvelope {
    const envelope: RealtimeEnvelope = {
      event_id: `tick-${channel}-${Date.now()}`,
      seq: 0,
      server_timestamp: new Date().toISOString(),
      schema_version: 1,
      channel,
      payload: { event: eventType, ...payload },
    };
    this.emit(channel, envelope);
    return envelope;
  }

  async latestSeq(channel: string): Promise<number> {
    const [last] = await this.db
      .select({ seq: sql<number>`coalesce(max(${realtimeEvents.seq}), 0)` })
      .from(realtimeEvents)
      .where(eq(realtimeEvents.channel, channel));
    return Number(last?.seq ?? 0);
  }

  async eventsAfter(channel: string, afterSeq: number) {
    return this.db
      .select()
      .from(realtimeEvents)
      .where(and(eq(realtimeEvents.channel, channel), sql`${realtimeEvents.seq} > ${afterSeq}`))
      .orderBy(realtimeEvents.seq);
  }

  private async insertLocked(
    tx: Executor,
    channel: string,
    eventType: string,
    payload: Record<string, unknown>,
  ): Promise<RealtimeEnvelope> {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${channel}))`);
    const [last] = await tx
      .select({ seq: realtimeEvents.seq })
      .from(realtimeEvents)
      .where(eq(realtimeEvents.channel, channel))
      .orderBy(sql`${realtimeEvents.seq} desc`)
      .limit(1);
    const seq = (last?.seq ?? 0) + 1;
    const [row] = await tx
      .insert(realtimeEvents)
      .values({
        channel,
        seq,
        eventType,
        payload: { event: eventType, ...payload },
      })
      .returning();

    return {
      event_id: row.id,
      seq: row.seq,
      server_timestamp: row.createdAt.toISOString(),
      schema_version: 1,
      channel,
      payload: row.payload,
    };
  }

  private emit(channel: string, event: RealtimeEnvelope) {
    const set = this.listeners.get(channel);
    if (!set) return;
    for (const listener of set) {
      try {
        listener(event);
      } catch {
        // Drop a broken socket listener; the client will reconnect and snapshot.
      }
    }
  }
}
