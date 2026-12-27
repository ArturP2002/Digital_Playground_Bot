import path from 'node:path';
import dotenv from 'dotenv';
import { createDb } from './client';
import { isLocalDevEnv, seedDemo, seedPlatform } from './seed';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

async function main() {
  if (!isLocalDevEnv()) {
    throw new Error('Demo seed разрешён только в local/dev');
  }

  const { db, sql } = createDb();
  try {
    await seedPlatform(db);
    await seedDemo(db);
    console.log('Demo seed применён (фейковые игроки, раунды, TON-операции и Gifts).');
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error) => {
  console.error('Ошибка demo seed:', error);
  process.exit(1);
});
