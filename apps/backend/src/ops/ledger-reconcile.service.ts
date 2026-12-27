import { Inject, Injectable } from '@nestjs/common';
import { desc, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { ledgerReconcileRuns } from '../db/schema';

export interface LedgerMismatch {
  code: string;
  detail: string;
}

export interface LedgerReconcileReport {
  status: 'ok' | 'mismatch';
  mismatch_count: number;
  mismatches: LedgerMismatch[];
  totals: {
    ton_transactions: number;
    spk_transactions: number;
    wallets: number;
    spk_wallets: number;
  };
  checked_at: string;
}

@Injectable()
export class LedgerReconcileService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async run(persist = true): Promise<LedgerReconcileReport> {
    const mismatches: LedgerMismatch[] = [];

    const unbalancedTon = rowsOf<{ id: string }>(
      await this.db.execute(sql`
      SELECT t.id
      FROM ton_ledger_transactions t
      LEFT JOIN ton_ledger_entries e ON e.transaction_id = t.id
      GROUP BY t.id
      HAVING COUNT(e.id) = 0 OR COALESCE(SUM(e.debit), 0) <> COALESCE(SUM(e.credit), 0)
    `),
    );
    for (const row of unbalancedTon) {
      mismatches.push({ code: 'TON_TX_UNBALANCED', detail: `transaction ${row.id}` });
    }

    const unbalancedSpk = rowsOf<{ id: string }>(
      await this.db.execute(sql`
      SELECT t.id
      FROM ledger_transactions t
      LEFT JOIN ledger_entries e ON e.transaction_id = t.id
      GROUP BY t.id
      HAVING COUNT(e.id) = 0 OR COALESCE(SUM(e.debit), 0) <> COALESCE(SUM(e.credit), 0)
    `),
    );
    for (const row of unbalancedSpk) {
      mismatches.push({ code: 'SPK_TX_UNBALANCED', detail: `transaction ${row.id}` });
    }

    const walletMismatches = rowsOf<{ user_id: string; cached: string; ledger: string; side: string }>(
      await this.db.execute(sql`
      SELECT w.user_id::text AS user_id,
             w.available_nanotons::text AS cached,
             COALESCE(a.balance, 0)::text AS ledger,
             'available' AS side
      FROM wallet_accounts w
      LEFT JOIN (
        SELECT account_id, COALESCE(SUM(credit), 0) - COALESCE(SUM(debit), 0) AS balance
        FROM ton_ledger_entries
        GROUP BY account_id
      ) a ON a.account_id = w.available_account_id
      WHERE w.available_nanotons <> COALESCE(a.balance, 0)
      UNION ALL
      SELECT w.user_id::text AS user_id,
             w.locked_nanotons::text AS cached,
             COALESCE(a.balance, 0)::text AS ledger,
             'locked' AS side
      FROM wallet_accounts w
      LEFT JOIN (
        SELECT account_id, COALESCE(SUM(credit), 0) - COALESCE(SUM(debit), 0) AS balance
        FROM ton_ledger_entries
        GROUP BY account_id
      ) a ON a.account_id = w.locked_account_id
      WHERE w.locked_nanotons <> COALESCE(a.balance, 0)
    `),
    );
    for (const row of walletMismatches) {
      mismatches.push({
        code: 'TON_WALLET_CACHE_MISMATCH',
        detail: `${row.side} user ${row.user_id}: cache ${row.cached} ledger ${row.ledger}`,
      });
    }

    const negativeWallets = rowsOf<{ user_id: string }>(
      await this.db.execute(sql`
      SELECT user_id::text AS user_id
      FROM wallet_accounts
      WHERE available_nanotons < 0 OR locked_nanotons < 0
    `),
    );
    for (const row of negativeWallets) {
      mismatches.push({ code: 'TON_NEGATIVE_BALANCE', detail: `user ${row.user_id}` });
    }

    const jackpotMismatches = rowsOf<{ game: string; cached: string; ledger: string }>(
      await this.db.execute(sql`
      SELECT j.game::text AS game,
             j.balance_nanotons::text AS cached,
             COALESCE(a.balance, 0)::text AS ledger
      FROM jackpot_accounts j
      LEFT JOIN (
        SELECT account_id, COALESCE(SUM(credit), 0) - COALESCE(SUM(debit), 0) AS balance
        FROM ton_ledger_entries
        GROUP BY account_id
      ) a ON a.account_id = j.escrow_account_id
      WHERE j.balance_nanotons <> COALESCE(a.balance, 0)
    `),
    );
    for (const row of jackpotMismatches) {
      mismatches.push({
        code: 'JACKPOT_CACHE_MISMATCH',
        detail: `${row.game}: cache ${row.cached} ledger ${row.ledger}`,
      });
    }

    const spkMismatches = rowsOf<{ user_id: string; cached: string; ledger: string }>(
      await this.db.execute(sql`
      SELECT w.user_id::text AS user_id,
             w.balance::text AS cached,
             COALESCE(a.balance, 0)::text AS ledger
      FROM spk_wallets w
      LEFT JOIN (
        SELECT account_id, COALESCE(SUM(credit), 0) - COALESCE(SUM(debit), 0) AS balance
        FROM ledger_entries
        GROUP BY account_id
      ) a ON a.account_id = w.account_id
      WHERE w.balance <> COALESCE(a.balance, 0)
    `),
    );
    for (const row of spkMismatches) {
      mismatches.push({
        code: 'SPK_WALLET_CACHE_MISMATCH',
        detail: `user ${row.user_id}: cache ${row.cached} ledger ${row.ledger}`,
      });
    }

    const [tonNet] = rowsOf<{ net: string }>(
      await this.db.execute(sql`
      SELECT COALESCE(SUM(credit) - SUM(debit), 0)::text AS net
      FROM ton_ledger_entries
    `),
    );
    if (tonNet && BigInt(tonNet.net) !== 0n) {
      mismatches.push({ code: 'TON_GLOBAL_NET', detail: `net ${tonNet.net}` });
    }

    const [spkNet] = rowsOf<{ net: string }>(
      await this.db.execute(sql`
      SELECT COALESCE(SUM(credit) - SUM(debit), 0)::text AS net
      FROM ledger_entries
    `),
    );
    if (spkNet && BigInt(spkNet.net) !== 0n) {
      mismatches.push({ code: 'SPK_GLOBAL_NET', detail: `net ${spkNet.net}` });
    }

    const [tonTx] = rowsOf<{ n: string }>(
      await this.db.execute(sql`SELECT COUNT(*)::text AS n FROM ton_ledger_transactions`),
    );
    const [spkTx] = rowsOf<{ n: string }>(
      await this.db.execute(sql`SELECT COUNT(*)::text AS n FROM ledger_transactions`),
    );
    const [wallets] = rowsOf<{ n: string }>(await this.db.execute(sql`SELECT COUNT(*)::text AS n FROM wallet_accounts`));
    const [spkWallets] = rowsOf<{ n: string }>(await this.db.execute(sql`SELECT COUNT(*)::text AS n FROM spk_wallets`));

    const report: LedgerReconcileReport = {
      status: mismatches.length === 0 ? 'ok' : 'mismatch',
      mismatch_count: mismatches.length,
      mismatches: mismatches.slice(0, 50),
      totals: {
        ton_transactions: Number(tonTx?.n ?? 0),
        spk_transactions: Number(spkTx?.n ?? 0),
        wallets: Number(wallets?.n ?? 0),
        spk_wallets: Number(spkWallets?.n ?? 0),
      },
      checked_at: new Date().toISOString(),
    };

    if (persist) {
      await this.db.insert(ledgerReconcileRuns).values({
        status: report.status,
        mismatchCount: report.mismatch_count,
        details: {
          mismatches: report.mismatches,
          totals: report.totals,
        },
      });
    }

    return report;
  }

  async latest() {
    const [row] = await this.db
      .select()
      .from(ledgerReconcileRuns)
      .orderBy(desc(ledgerReconcileRuns.createdAt))
      .limit(1);
    return row ?? null;
  }
}

function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) {
    return result as T[];
  }
  return ((result as { rows?: T[] }).rows ?? []) as T[];
}
