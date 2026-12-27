import { Controller, Get, Inject, Res } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { sql } from 'drizzle-orm';
import type { Response } from 'express';
import { ok } from './common/api';
import { resolveTonNetwork } from './common/runtime-config';
import type { Database } from './db/client';
import { DATABASE } from './db/db.module';
import { tonScanCursors } from './db/schema';
import { LedgerReconcileService } from './ops/ledger-reconcile.service';
import { pingRedis } from './ops/redis-health';
import { readTonApiErrorCount } from './ton/ton-chain.client';

@Controller()
@SkipThrottle()
export class HealthController {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(LedgerReconcileService) private readonly reconcile: LedgerReconcileService,
  ) {}

  @Get('health')
  async getHealth() {
    await this.db.execute(sql`select 1`);
    return ok({
      status: 'ok',
      service: 'digital-playground-backend',
      network: resolveTonNetwork(),
      timestamp: new Date().toISOString(),
    });
  }

  @Get('health/live')
  getLive() {
    return ok({
      status: 'ok',
      service: 'digital-playground-backend',
      timestamp: new Date().toISOString(),
    });
  }

  @Get('health/ready')
  async getReady(@Res({ passthrough: true }) res: Response) {
    await this.db.execute(sql`select 1`);
    const redisRequired = Boolean(process.env.REDIS_URL?.trim());
    const redisOk = redisRequired ? await pingRedis() : true;
    const latest = await this.reconcile.latest();
    const ready = redisOk && latest?.status !== 'mismatch';
    if (!ready) {
      res.status(503);
    }
    return ok({
      status: ready ? 'ok' : 'degraded',
      database: 'ok',
      redis: redisRequired ? (redisOk ? 'ok' : 'down') : 'skipped',
      ledger_reconcile: latest
        ? {
            status: latest.status,
            mismatch_count: latest.mismatchCount,
            checked_at: latest.createdAt.toISOString(),
          }
        : null,
      network: resolveTonNetwork(),
      timestamp: new Date().toISOString(),
    });
  }

  @Get('metrics')
  async getMetrics(@Res() res: Response) {
    const expected = process.env.METRICS_TOKEN?.trim();
    if (expected) {
      const provided = String(res.req.headers['x-metrics-token'] ?? '');
      if (provided !== expected) {
        res.status(401).type('text/plain').send('unauthorized\n');
        return;
      }
    }

    let dbUp = 1;
    try {
      await this.db.execute(sql`select 1`);
    } catch {
      dbUp = 0;
    }
    const redisUp = process.env.REDIS_URL?.trim() ? ((await pingRedis()) ? 1 : 0) : 0;
    const latest = await this.reconcile.latest();
    let scanGap = 0;
    try {
      const gaps = await this.db.select({ address: tonScanCursors.address }).from(tonScanCursors).where(sql`${tonScanCursors.gap} = true`);
      scanGap = gaps.length > 0 ? 1 : 0;
    } catch {
      scanGap = 1;
    }
    const lines = [
      '# HELP dp_up Backend process is serving metrics.',
      '# TYPE dp_up gauge',
      'dp_up 1',
      '# HELP dp_db_up Database ping succeeded.',
      '# TYPE dp_db_up gauge',
      `dp_db_up ${dbUp}`,
      '# HELP dp_redis_up Redis ping succeeded.',
      '# TYPE dp_redis_up gauge',
      `dp_redis_up ${redisUp}`,
      '# HELP dp_ledger_reconcile_ok Last ledger reconcile had no mismatches.',
      '# TYPE dp_ledger_reconcile_ok gauge',
      `dp_ledger_reconcile_ok ${latest?.status === 'ok' ? 1 : 0}`,
      '# HELP dp_ledger_mismatch_count Last ledger reconcile mismatch count.',
      '# TYPE dp_ledger_mismatch_count gauge',
      `dp_ledger_mismatch_count ${latest?.mismatchCount ?? 0}`,
      '# HELP dp_ton_mainnet Mainnet is selected (gate still required at boot).',
      '# TYPE dp_ton_mainnet gauge',
      `dp_ton_mainnet ${resolveTonNetwork() === 'mainnet' ? 1 : 0}`,
      '# HELP dp_ton_scan_gap Indexer could not intersect the persisted TON scan cursor.',
      '# TYPE dp_ton_scan_gap gauge',
      `dp_ton_scan_gap ${scanGap}`,
      '# HELP dp_ton_api_errors_total Toncenter/API scan errors since process start.',
      '# TYPE dp_ton_api_errors_total counter',
      `dp_ton_api_errors_total ${readTonApiErrorCount()}`,
    ];
    res.type('text/plain; version=0.0.4').send(`${lines.join('\n')}\n`);
  }
}
