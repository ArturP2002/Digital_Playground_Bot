const SESSION_STORAGE_KEY = 'dp_session_token';
const SPARK_CACHE_KEY = 'dp_spark_cache_v1';

export interface ApiSuccess<T> {
  data: T;
  meta: Record<string, unknown>;
  request_id: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  request_id: string;
}

export interface MeProfile {
  id: string;
  telegram_id: number;
  username: string | null;
  first_name: string;
  last_name: string | null;
  display_name: string;
  photo_url: string | null;
  language_code: string | null;
  is_premium: boolean;
  wallet: {
    spk_balance: number;
  };
}

export interface AuthSession {
  token: string;
  expires_at: string;
  user_id: string;
  session_id: string;
}

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idemp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function getApiBaseUrl(): string {
  return import.meta.env.VITE_API_URL || '/v1';
}

export function getStoredSessionToken(): string | null {
  try {
    return sessionStorage.getItem(SESSION_STORAGE_KEY) ?? localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    try {
      return localStorage.getItem(SESSION_STORAGE_KEY);
    } catch {
      return null;
    }
  }
}

export function storeSessionToken(token: string): void {
  try {
    sessionStorage.setItem(SESSION_STORAGE_KEY, token);
  } catch {
    // sessionStorage может быть недоступен в редких WebView
  }
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, token);
  } catch {
    // localStorage может быть недоступен
  }
}

export function clearSessionToken(): void {
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    localStorage.removeItem(SPARK_CACHE_KEY);
  } catch {
    // ignore
  }
}

export interface SparkCacheSnapshot {
  balance: number;
  inventory: CosmeticsInventory;
}

export function readSparkCache(): SparkCacheSnapshot | null {
  try {
    const raw = localStorage.getItem(SPARK_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SparkCacheSnapshot;
    if (!Number.isInteger(parsed.balance) || parsed.balance < 0 || !parsed.inventory) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeSparkCache(snapshot: SparkCacheSnapshot): void {
  try {
    localStorage.setItem(SPARK_CACHE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore
  }
}

export function clearSparkCache(): void {
  try {
    localStorage.removeItem(SPARK_CACHE_KEY);
  } catch {
    // ignore
  }
}

async function parseJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiRequestError(response.status, 'HTTP_ERROR', 'Сервер вернул некорректный ответ.');
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { token?: string | null; timeoutMs?: number } = {},
): Promise<ApiSuccess<T>> {
  const { token, headers, timeoutMs = 8000, ...rest } = options;
  const requestHeaders = new Headers(headers);
  if (!requestHeaders.has('Content-Type') && rest.body) {
    requestHeaders.set('Content-Type', 'application/json');
  }
  if (token) {
    requestHeaders.set('Authorization', `Bearer ${token}`);
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
  const abortFromCaller = () => controller.abort();
  if (rest.signal) {
    if (rest.signal.aborted) {
      controller.abort();
    } else {
      rest.signal.addEventListener('abort', abortFromCaller, { once: true });
    }
  }
  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      ...rest,
      headers: requestHeaders,
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      if (rest.signal?.aborted) {
        throw error;
      }
      throw new ApiRequestError(0, 'HTTP_ERROR', 'Сервер не ответил вовремя.');
    }
    throw new ApiRequestError(0, 'HTTP_ERROR', 'Не удалось связаться с сервером.');
  } finally {
    window.clearTimeout(timeoutId);
    rest.signal?.removeEventListener('abort', abortFromCaller);
  }
  const payload = (await parseJson(response)) as ApiSuccess<T> | ApiErrorBody | null;

  if (!response.ok) {
    const errorBody = payload && 'error' in payload ? payload.error : undefined;
    throw new ApiRequestError(
      response.status,
      errorBody?.code || 'HTTP_ERROR',
      errorBody?.message || `Ошибка запроса ${response.status}`,
      errorBody?.details,
    );
  }

  if (!payload || !('data' in payload)) {
    throw new ApiRequestError(response.status, 'HTTP_ERROR', 'Некорректный формат ответа сервера.');
  }

  return payload;
}

export async function authenticateTelegram(initData: string): Promise<AuthSession> {
  const result = await apiRequest<AuthSession>('/auth/telegram', {
    method: 'POST',
    body: JSON.stringify({ initData }),
  });
  storeSessionToken(result.data.token);
  return result.data;
}

export async function fetchCurrentUser(token: string): Promise<MeProfile> {
  const result = await apiRequest<MeProfile>('/me', {
    method: 'GET',
    token,
  });
  return result.data;
}

export async function fetchAdminAccess(token: string): Promise<boolean> {
  const result = await apiRequest<{ allowed: boolean }>('/admin/access', {
    method: 'GET',
    token,
  });
  return Boolean(result.data.allowed);
}

export type CosmeticSlot =
  | 'avatar_frame'
  | 'badge'
  | 'profile_effect'
  | 'animated_decoration';

export type SpkOperationType =
  | 'purchase_credit'
  | 'cosmetic_purchase'
  | 'admin_credit'
  | 'admin_debit'
  | 'refund_reversal'
  | 'correction';

export type StarsOrderStatus =
  | 'created'
  | 'pending'
  | 'paid'
  | 'cancelled'
  | 'expired'
  | 'refunded'
  | 'failed'
  | 'requires_review';

export interface SpkWallet {
  currency: 'SPK';
  balance: number;
  updated_at: string;
}

export interface SpkPackage {
  id: string;
  sku: string;
  title: string;
  description: string | null;
  spk_amount: number;
  stars_price: number;
  image_url: string | null;
  is_featured: boolean;
  sort_order: number;
}

export interface SpkTransaction {
  id: string;
  operation_type: SpkOperationType | string;
  amount: number;
  balance_after: number | null;
  reference_type: string | null;
  reference_id: string | null;
  reason: string | null;
  status: string;
  created_at: string;
}

export interface CosmeticItem {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  slot: CosmeticSlot;
  price_spk: number;
  asset_url: string | null;
  asset_version: number;
  sort_order?: number;
  owned?: boolean;
  equipped: boolean;
  status?: string;
  acquired_at?: string;
}

export interface CosmeticsInventory {
  items: CosmeticItem[];
  equipment: Record<CosmeticSlot, string | null>;
}

export interface CosmeticPurchaseResult {
  item: CosmeticItem;
  inventory_id: string;
  price_spk_snapshot: number;
  transaction_id: string | null;
  balance: number;
}

export interface EquipmentResult {
  slot: CosmeticSlot;
  item_id: string | null;
  equipped: boolean;
  item?: {
    id: string;
    slug: string;
    title: string;
    slot: CosmeticSlot;
    asset_url: string | null;
    asset_version: number;
  };
}

export interface StarsOrder {
  id: string;
  package_id: string;
  spk_amount: number;
  stars_price: number;
  currency: 'XTR';
  status: StarsOrderStatus;
  invoice_payload: string;
  invoice_url: string | null;
  expires_at: string;
  paid_at: string | null;
  created_at: string;
}

function requireSessionToken(): string {
  const token = getStoredSessionToken();
  if (!token) {
    throw new ApiRequestError(
      401,
      'UNAUTHORIZED',
      'Нужна авторизация Telegram, чтобы открыть SPARK.',
    );
  }
  return token;
}

export async function fetchSpkWallet(): Promise<SpkWallet> {
  const result = await apiRequest<SpkWallet>('/spk/wallet', {
    method: 'GET',
    token: requireSessionToken(),
  });
  return result.data;
}

export async function fetchSpkPackages(): Promise<SpkPackage[]> {
  const result = await apiRequest<SpkPackage[]>('/spk/packages', {
    method: 'GET',
    token: requireSessionToken(),
  });
  return result.data;
}

export async function fetchSpkTransactions(options: {
  cursor?: string | null;
  limit?: number;
  type?: string | null;
  signal?: AbortSignal;
} = {}): Promise<{ items: SpkTransaction[]; next_cursor: string | null; limit: number }> {
  const params = new URLSearchParams();
  if (options.cursor) params.set('cursor', options.cursor);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.type) params.set('type', options.type);
  const query = params.toString();
  const result = await apiRequest<SpkTransaction[]>(
    `/spk/transactions${query ? `?${query}` : ''}`,
    {
      method: 'GET',
      token: requireSessionToken(),
      signal: options.signal,
    },
  );
  return {
    items: result.data,
    next_cursor: typeof result.meta.next_cursor === 'string' ? result.meta.next_cursor : null,
    limit: typeof result.meta.limit === 'number' ? result.meta.limit : options.limit ?? 20,
  };
}

export async function fetchCosmetics(
  slot?: CosmeticSlot | null,
  signal?: AbortSignal,
): Promise<CosmeticItem[]> {
  const query = slot ? `?slot=${encodeURIComponent(slot)}` : '';
  const result = await apiRequest<CosmeticItem[]>(`/cosmetics${query}`, {
    method: 'GET',
    token: requireSessionToken(),
    signal,
  });
  return result.data;
}

export async function fetchCosmetic(itemId: string, signal?: AbortSignal): Promise<CosmeticItem> {
  const result = await apiRequest<CosmeticItem>(`/cosmetics/${itemId}`, {
    method: 'GET',
    token: requireSessionToken(),
    signal,
  });
  return result.data;
}

export async function fetchMyCosmetics(): Promise<CosmeticsInventory> {
  const result = await apiRequest<CosmeticsInventory>('/cosmetics/my', {
    method: 'GET',
    token: requireSessionToken(),
  });
  return result.data;
}

export async function purchaseCosmetic(
  itemId: string,
  idempotencyKey: string,
): Promise<CosmeticPurchaseResult> {
  const result = await apiRequest<CosmeticPurchaseResult>(`/cosmetics/${itemId}/purchase`, {
    method: 'POST',
    token: requireSessionToken(),
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return result.data;
}

export async function setCosmeticEquipment(
  slot: CosmeticSlot,
  itemId: string | null,
): Promise<EquipmentResult> {
  const result = await apiRequest<EquipmentResult>(`/cosmetics/equipment/${slot}`, {
    method: 'PUT',
    token: requireSessionToken(),
    body: JSON.stringify({ item_id: itemId }),
  });
  return result.data;
}

export async function createStarsOrder(
  packageId: string,
  idempotencyKey: string,
): Promise<StarsOrder> {
  const result = await apiRequest<StarsOrder>('/stars/orders', {
    method: 'POST',
    token: requireSessionToken(),
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ package_id: packageId }),
    timeoutMs: 20000,
  });
  return result.data;
}

export async function fetchStarsOrder(orderId: string): Promise<StarsOrder> {
  const result = await apiRequest<StarsOrder>(`/stars/orders/${orderId}`, {
    method: 'GET',
    token: requireSessionToken(),
    timeoutMs: 12000,
  });
  return result.data;
}

export async function cancelStarsOrder(
  orderId: string,
  idempotencyKey: string,
): Promise<StarsOrder> {
  const result = await apiRequest<StarsOrder>(`/stars/orders/${orderId}/cancel`, {
    method: 'POST',
    token: requireSessionToken(),
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return result.data;
}
