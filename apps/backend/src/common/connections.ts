export function resolveDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const direct = env.DATABASE_URL?.trim();
  if (direct) {
    return direct;
  }

  const host = env.POSTGRES_HOST?.trim();
  const password = env.POSTGRES_PASSWORD;
  if (!host || password == null || password === '') {
    throw new Error('Не задан DATABASE_URL');
  }

  const user = encodeURIComponent(env.POSTGRES_USER?.trim() || 'playground');
  const db = encodeURIComponent(env.POSTGRES_DB?.trim() || 'digital_playground');
  const port = env.POSTGRES_PORT?.trim() || '5432';
  return `postgres://${user}:${encodeURIComponent(password)}@${host}:${port}/${db}`;
}

export function resolveRedisUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const direct = env.REDIS_URL?.trim();
  if (direct) {
    return direct;
  }

  const host = env.REDIS_HOST?.trim();
  if (!host) {
    return undefined;
  }

  const port = env.REDIS_PORT?.trim() || '6379';
  const password = env.REDIS_PASSWORD;
  if (password) {
    return `redis://:${encodeURIComponent(password)}@${host}:${port}`;
  }
  return `redis://${host}:${port}`;
}

export function redisUrlHasPassword(redisUrl: string | undefined): boolean {
  if (!redisUrl?.trim()) {
    return false;
  }
  try {
    return Boolean(new URL(redisUrl).password);
  } catch {
    return false;
  }
}

export function applyResolvedConnectionEnv(env: NodeJS.ProcessEnv = process.env): void {
  env.DATABASE_URL = resolveDatabaseUrl(env);
  const redisUrl = resolveRedisUrl(env);
  if (redisUrl) {
    env.REDIS_URL = redisUrl;
  }
}
