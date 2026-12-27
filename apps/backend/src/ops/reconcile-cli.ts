import path from 'node:path';
import dotenv from 'dotenv';
import { applyResolvedConnectionEnv } from '../common/connections';
import { createDb } from '../db/client';
import { LedgerReconcileService } from './ledger-reconcile.service';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();
applyResolvedConnectionEnv();

async function main() {
  const created = createDb();
  try {
    const report = await new LedgerReconcileService(created.db).run();
    console.log(JSON.stringify(report, null, 2));
    if (report.status !== 'ok') {
      process.exitCode = 2;
    }
  } finally {
    await created.sql.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error('Ошибка сверки ledger:', error);
  process.exit(1);
});
