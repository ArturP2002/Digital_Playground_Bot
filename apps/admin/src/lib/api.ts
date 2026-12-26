const TOKEN_KEY = 'dp_admin_token';

let miniAppUserToken: string | null = null;

export function setMiniAppAdminGate(userToken: string | null) {
  miniAppUserToken = userToken;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

export function createIdempotencyKey(): string {
  return crypto.randomUUID();
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  idempotent = false,
  idempotencyKey?: string,
): Promise<{ data: T; meta: Record<string, unknown> }> {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  const token = getToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (miniAppUserToken) {
    headers.set('X-Dp-Client', 'mini-app');
    headers.set('X-Dp-User-Token', miniAppUserToken);
  }
  if (idempotent) headers.set('Idempotency-Key', idempotencyKey ?? createIdempotencyKey());

  let response: Response;
  try {
    response = await fetch(`/v1${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, 'HTTP_ERROR', 'Не удалось связаться с сервером.');
  }
  let body: {
    data?: T;
    meta?: Record<string, unknown>;
    error?: { code: string; message: string };
  };
  try {
    body = (await response.json()) as typeof body;
  } catch {
    throw new ApiError(response.status, 'HTTP_ERROR', 'Некорректный ответ сервера.');
  }
  if (!response.ok || body.error) {
    if (response.status === 401 && getToken()) {
      setToken(null);
      window.dispatchEvent(new Event('dp-admin-unauthorized'));
    }
    throw new ApiError(response.status, body.error?.code ?? 'HTTP_ERROR', body.error?.message ?? 'Ошибка запроса');
  }
  return { data: body.data as T, meta: body.meta ?? {} };
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown, idempotent = false, idempotencyKey?: string) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) }, idempotent, idempotencyKey),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body: JSON.stringify(body ?? {}) }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body: JSON.stringify(body ?? {}) }),
};

export interface AdminProfile {
  id: string;
  email: string;
  roles: string[];
  permissions: string[];
  totp_enabled: boolean;
  session_id?: string;
}

export function can(profile: AdminProfile | null, permission: string): boolean {
  return Boolean(profile?.permissions.includes(permission));
}

export function formatNano(value: string | number | null | undefined): string {
  if (value == null) return '—';
  const nano = typeof value === 'string' ? BigInt(value) : BigInt(Math.trunc(value));
  const whole = nano / 1_000_000_000n;
  const frac = nano % 1_000_000_000n;
  if (frac === 0n) return `${whole.toString()} TON`;
  const fracStr = frac.toString().padStart(9, '0').replace(/0+$/, '');
  return `${whole.toString()}.${fracStr} TON`;
}
