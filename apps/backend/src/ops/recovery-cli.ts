import { spawnSync } from 'node:child_process';
import { mkdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { applyResolvedConnectionEnv } from '../common/connections';
import { createDb } from '../db/client';
import { jackpotAccounts } from '../db/schema';
import { LedgerReconcileService } from './ledger-reconcile.service';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();
applyResolvedConnectionEnv();

async function main() {
  const sourceUrl = process.env.DATABASE_URL || '';
  const first = createDb();
  const before = await snapshot(first.db);
  const reportBefore = await new LedgerReconcileService(first.db).run();
  await first.sql.end({ timeout: 5 });

  const backupDir = path.resolve(__dirname, '../../../../backups');
  mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dumpFile = path.join(backupDir, `recovery-drill-${stamp}.sql`);
  const dump = spawnSync(
    'pg_dump',
    ['--no-owner', '--format=plain', '--clean', '--if-exists', `--file=${dumpFile}`, sourceUrl],
    { encoding: 'utf8' },
  );
  const dumped = dump.status === 0;

  let restored = false;
  let restoreError: string | null = dumped ? null : dump.stderr || dump.error?.message || 'pg_dump недоступен';
  let restoredSnapshot: Awaited<ReturnType<typeof snapshot>> | null = null;
  let reportRestored: string | null = null;
  const drillDb = `dp_recovery_${Date.now()}`;

  if (dumped) {
    const adminSql = postgres(replaceDatabase(sourceUrl, 'postgres'), { max: 1 });
    try {
      await adminSql.unsafe(`DROP DATABASE IF EXISTS ${quoteIdent(drillDb)}`);
      await adminSql.unsafe(`CREATE DATABASE ${quoteIdent(drillDb)}`);
      const restoreUrl = replaceDatabase(sourceUrl, drillDb);
      const restore = spawnSync('psql', ['-v', 'ON_ERROR_STOP=1', '-d', restoreUrl, '-f', dumpFile], {
        encoding: 'utf8',
      });
      if (restore.status !== 0) {
        restoreError = restore.stderr || restore.error?.message || 'psql restore failed';
      } else {
        const restoredDb = createDb(restoreUrl);
        try {
          restoredSnapshot = await snapshot(restoredDb.db);
          const report = await new LedgerReconcileService(restoredDb.db).run(false);
          reportRestored = report.status;
          restored = true;
        } finally {
          await restoredDb.sql.end({ timeout: 5 });
        }
      }
    } catch (error) {
      restoreError = error instanceof Error ? error.message : String(error);
    } finally {
      await adminSql.unsafe(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${drillDb}' AND pid <> pg_backend_pid()`,
      );
      await adminSql.unsafe(`DROP DATABASE IF EXISTS ${quoteIdent(drillDb)}`);
      await adminSql.end({ timeout: 5 });
      try {
        unlinkSync(dumpFile);
      } catch {
        // dump already missing
      }
    }
  }

  const restarted = createDb();
  try {
    const after = await snapshot(restarted.db);
    const reportAfter = await new LedgerReconcileService(restarted.db).run();
    const sameLive =
      before.available === after.available &&
      before.locked === after.locked &&
      before.jackpot === after.jackpot;
    const sameRestore =
      restoredSnapshot != null &&
      restoredSnapshot.available === before.available &&
      restoredSnapshot.locked === before.locked &&
      restoredSnapshot.jackpot === before.jackpot;
    const ok =
      reportBefore.status === 'ok' &&
      reportAfter.status === 'ok' &&
      reportRestored === 'ok' &&
      sameLive &&
      sameRestore &&
      dumped &&
      restored;
    console.log(
      JSON.stringify(
        {
          ok,
          dumped,
          restored,
          dump_error: dumped ? null : restoreError,
          restore_error: restored ? null : restoreError,
          before,
          after,
          restored_snapshot: restoredSnapshot,
          reconcile_before: reportBefore.status,
          reconcile_after: reportAfter.status,
          reconcile_restored: reportRestored,
        },
        null,
        2,
      ),
    );
    if (!ok) process.exitCode = 2;
  } finally {
    await restarted.sql.end({ timeout: 5 });
  }
}

async function snapshot(db: ReturnType<typeof createDb>['db']) {
  const result = await db.execute(sql`
    SELECT COALESCE(SUM(available_nanotons), 0)::text AS available,
           COALESCE(SUM(locked_nanotons), 0)::text AS locked
    FROM wallet_accounts
  `);
  const rows = Array.isArray(result) ? result : ((result as { rows?: Array<{ available: string; locked: string }> }).rows ?? []);
  const wallets = rows[0] as { available: string; locked: string } | undefined;
  const [jackpot] = await db.select().from(jackpotAccounts).limit(1);
  return {
    available: wallets?.available ?? '0',
    locked: wallets?.locked ?? '0',
    jackpot: jackpot?.balanceNanotons.toString() ?? '0',
  };
}

function replaceDatabase(url: string, name: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

function quoteIdent(name: string): string {
  if (!/^[a-z0-9_]+$/.test(name)) {
    throw new Error('invalid database name');
  }
  return `"${name}"`;
}

main().catch((error) => {
  console.error('Ошибка recovery drill:', error);
  process.exit(1);
});
