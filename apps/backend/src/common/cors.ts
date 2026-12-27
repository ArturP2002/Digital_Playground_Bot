function parseOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/** Разрешённые CORS origin. Список всегда берётся из CORS_ORIGIN. */
export function resolveCorsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const origins = parseOrigins(env.CORS_ORIGIN);
  if (origins.some((origin) => origin === '*')) {
    throw new Error('CORS_ORIGIN не может быть *, credentials включены');
  }
  if (origins.length === 0) {
    throw new Error('Задайте CORS_ORIGIN');
  }
  return origins;
}
