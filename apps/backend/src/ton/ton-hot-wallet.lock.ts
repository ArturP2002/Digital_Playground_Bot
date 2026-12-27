import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import IORedis from 'ioredis';
import { randomUUID } from 'node:crypto';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';

const LOCK_KEY = 'dp:ton:hot-wallet:send';
const LOCK_TTL_MS = 120_000;
const LOCK_RENEW_MS = 20_000;
const ADVISORY_LOCK_ID = 881_122_001;
const ACQUIRE_WAIT_MS = 30_000;

@Injectable()
export class TonHotWalletLock implements OnModuleDestroy {
  private redis: IORedis | null = null;
  private chain: Promise<void> = Promise.resolve();

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async withLock<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = this.chain;
    this.chain = previous.then(() => next);
    await previous;
    try {
      return await this.withDistributedLock(fn);
    } finally {
      release();
    }
  }

  async onModuleDestroy() {
    this.redis?.disconnect();
    this.redis = null;
  }

  private async withDistributedLock<T>(fn: () => Promise<T>): Promise<T> {
    const redisUrl = process.env.REDIS_URL?.trim();
    if (redisUrl) {
      return this.withRedisLock(redisUrl, fn);
    }
    return this.withDbLock(fn);
  }

  private async withRedisLock<T>(redisUrl: string, fn: () => Promise<T>): Promise<T> {
    const redis = await this.ensureRedis(redisUrl);
    const token = randomUUID();
    const started = Date.now();
    while (Date.now() - started < ACQUIRE_WAIT_MS) {
      const acquired = await redis.set(LOCK_KEY, token, 'PX', LOCK_TTL_MS, 'NX');
      if (acquired === 'OK') {
        const renew = setInterval(() => {
          void redis
            .eval(
              'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("pexpire", KEYS[1], ARGV[2]) else return 0 end',
              1,
              LOCK_KEY,
              token,
              String(LOCK_TTL_MS),
            )
            .catch((error: unknown) => {
              console.error('Не удалось продлить lock hot wallet:', error);
            });
        }, LOCK_RENEW_MS);
        renew.unref?.();
        try {
          return await fn();
        } finally {
          clearInterval(renew);
          await redis.eval(
            'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end',
            1,
            LOCK_KEY,
            token,
          );
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error('Не удалось взять lock hot wallet для отправки TON.');
  }

  private async ensureRedis(redisUrl: string): Promise<IORedis> {
    if (!this.redis) {
      this.redis = new IORedis(redisUrl, { maxRetriesPerRequest: 2, lazyConnect: true });
    }
    if (this.redis.status !== 'ready') {
      await this.redis.connect();
    }
    if (this.redis.status !== 'ready') {
      throw new Error('Redis недоступен для lock hot wallet.');
    }
    return this.redis;
  }

  private async withDbLock<T>(fn: () => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${ADVISORY_LOCK_ID})`);
      return fn();
    });
  }
}
