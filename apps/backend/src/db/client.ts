import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { resolveDatabaseUrl } from '../common/connections';
import * as schema from './schema';

export type Database = ReturnType<typeof createDb>['db'];

export function createDb(databaseUrl = resolveDatabaseUrl()) {
  if (!databaseUrl) {
    throw new Error('Не задан DATABASE_URL');
  }

  const sql = postgres(databaseUrl, { max: 10 });
  const db = drizzle(sql, { schema });
  return { db, sql };
}
