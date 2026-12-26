import path from 'node:path';
import dotenv from 'dotenv';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from './client';
import { seedPlatform } from './seed';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

async function main() {
  const { db, sql } = createDb();
  try {
    await migrate(db, { migrationsFolder: path.resolve(__dirname, '../../drizzle') });
    await seedPlatform(db);
    console.log('Миграции и seed платформы применены.');
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error('Ошибка миграции:', error);
  process.exit(1);
});
