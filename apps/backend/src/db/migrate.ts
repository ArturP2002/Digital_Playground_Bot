import path from 'node:path';
import dotenv from 'dotenv';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { applyResolvedConnectionEnv } from '../common/connections';
import { createDb } from './client';
import { resolveMigrationsFolder } from './migrations-folder';
import { seedDemo, seedPlatform, shouldSeedDemo } from './seed';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

async function main() {
  applyResolvedConnectionEnv();
  const { db, sql } = createDb();
  try {
    await migrate(db, { migrationsFolder: resolveMigrationsFolder() });
    await seedPlatform(db);
    if (shouldSeedDemo()) {
      await seedDemo(db);
      console.log('Миграции, системный seed и demo-seed применены.');
      return;
    }
    console.log('Миграции и системный seed платформы применены.');
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error('Ошибка миграции:', error);
  process.exit(1);
});
