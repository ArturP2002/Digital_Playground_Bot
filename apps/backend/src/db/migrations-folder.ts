import { existsSync } from 'node:fs';
import path from 'node:path';

export function resolveMigrationsFolder(): string {
  const candidates = [
    path.resolve(__dirname, '../../drizzle'),
    path.resolve(__dirname, '../drizzle'),
    path.resolve(process.cwd(), 'apps/backend/drizzle'),
    path.resolve(process.cwd(), 'drizzle'),
  ];
  const found = candidates.find((dir) => existsSync(dir));
  if (!found) {
    throw new Error('Не найден каталог миграций drizzle');
  }
  return found;
}
