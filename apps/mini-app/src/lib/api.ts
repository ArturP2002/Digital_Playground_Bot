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
    ton_available_nanotons?: string;
    ton_locked_nanotons?: string;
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

export interface TonWalletBalances {
  ton: {
    currency: 'TON';
    available_nanotons: string;
    locked_nanotons: string;
    total_nanotons: string;
  };
  spk: {
    currency: 'SPK';
    balance: number;
  };
  ton_connect: { address: string; short_address: string } | null;
  deposit: {
    address: string | null;
    min_nanotons: string;
    network: string;
  };
  withdraw: {
    min_nanotons: string;
    network_fee_nanotons: string;
  };
}

export interface TonDepositIntent {
  id: string;
  amount_nanotons: string;
  credited_nanotons: string | null;
  memo: string;
  deposit_address: string;
  from_address: string | null;
  status: string;
  tx_hash: string | null;
  expires_at: string;
  confirmed_at: string | null;
  created_at: string;
  transfer: {
    address: string;
    amount_nanotons: string;
    comment: string;
  };
}

export interface TonWithdrawal {
  id: string;
  amount_nanotons: string;
  network_fee_nanotons: string;
  destination_address: string;
  status: string;
  tx_hash: string | null;
  last_error: string | null;
  submitted_at: string | null;
  confirmed_at: string | null;
  created_at: string;
}

export interface TonWalletOperation {
  id: string;
  kind: 'deposit' | 'withdrawal' | 'game_lock' | 'game_settle' | 'game_refund' | 'marketplace';
  title: string;
  delta_available_nanotons: string;
  delta_locked_nanotons: string;
  status: 'pending' | 'success' | 'failed';
  reference: string | null;
  destination_address: string | null;
  deposit_id: string | null;
  withdrawal_id: string | null;
  created_at: string;
}

function requireWalletSession(): string {
  const token = getStoredSessionToken();
  if (!token) {
    throw new ApiRequestError(401, 'UNAUTHORIZED', 'Нужна авторизация Telegram, чтобы открыть кошелёк TON.');
  }
  return token;
}

export async function fetchTonBalances(): Promise<TonWalletBalances> {
  const result = await apiRequest<TonWalletBalances>('/wallet/balances', {
    method: 'GET',
    token: requireWalletSession(),
  });
  return result.data;
}

export async function linkTonConnect(address: string): Promise<{ address: string; short_address: string }> {
  const result = await apiRequest<{ address: string; short_address: string }>('/wallet/ton-connect', {
    method: 'PUT',
    token: requireWalletSession(),
    body: JSON.stringify({ address }),
  });
  return result.data;
}

export async function unlinkTonConnect(): Promise<void> {
  await apiRequest<{ address: null }>('/wallet/ton-connect', {
    method: 'DELETE',
    token: requireWalletSession(),
  });
}

export async function createTonDeposit(
  amountNanotons: string,
  idempotencyKey: string,
  fromAddress?: string,
): Promise<TonDepositIntent> {
  const result = await apiRequest<TonDepositIntent>('/wallet/deposits', {
    method: 'POST',
    token: requireWalletSession(),
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({
      amount_nanotons: amountNanotons,
      ...(fromAddress ? { from_address: fromAddress } : {}),
    }),
  });
  return result.data;
}

export async function fetchTonDeposit(depositId: string): Promise<TonDepositIntent> {
  const result = await apiRequest<TonDepositIntent>(`/wallet/deposits/${depositId}`, {
    method: 'GET',
    token: requireWalletSession(),
  });
  return result.data;
}

export async function createTonWithdrawal(
  amountNanotons: string,
  destinationAddress: string,
  idempotencyKey: string,
): Promise<TonWithdrawal> {
  const result = await apiRequest<TonWithdrawal>('/wallet/withdrawals', {
    method: 'POST',
    token: requireWalletSession(),
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({
      amount_nanotons: amountNanotons,
      destination_address: destinationAddress,
    }),
  });
  return result.data;
}

export async function fetchTonWithdrawal(withdrawalId: string): Promise<TonWithdrawal> {
  const result = await apiRequest<TonWithdrawal>(`/wallet/withdrawals/${withdrawalId}`, {
    method: 'GET',
    token: requireWalletSession(),
  });
  return result.data;
}

export interface LiveDuelPlayer {
  id: string;
  display_name: string;
  stake_nanotons: string;
  confirmed: boolean;
  is_self: boolean;
}

export interface LiveDuelRoom {
  id: string;
  round_id: string;
  public_code?: string;
  visibility: 'public' | 'private';
  status: string;
  invitation_token: string | null;
  start_param: string | null;
  invite_url?: string | null;
  creator: LiveDuelPlayer;
  opponent: LiveDuelPlayer | null;
  fairness: {
    commit_hash: string;
    round_nonce: string;
    rules_version: string;
    secret_seed: string | null;
    roll: string | null;
  };
  pool: {
    bank_nanotons: string;
    fee_nanotons: string;
    prize_nanotons: string;
    creator_chance_hundredths: number;
    opponent_chance_hundredths: number;
  } | null;
  winner_side: 'A' | 'B' | null;
  winner_user_id: string | null;
  wait_expires_at: string | null;
  confirm_expires_at: string | null;
  running_at: string | null;
  settled_at: string | null;
  created_at: string;
  history_item: LiveDuelHistoryItem | null;
}

export interface LiveDuelHistoryItem {
  id: string;
  room_id: string;
  round_id: string;
  opponent_name: string;
  self_stake_nanotons: string;
  opponent_stake_nanotons: string;
  bank_nanotons: string;
  fee_nanotons: string;
  prize_nanotons: string;
  outcome: string;
  payout_nanotons: string;
  net_nanotons: string;
  commit_hash: string;
  secret_seed: string;
  roll: string | null;
  created_at: string;
}

export interface LiveDuelFairness {
  round_id: string;
  commit_hash: string;
  round_nonce: string;
  rules_version: string;
  rules_title: string;
  secret_seed: string | null;
  roll: string | null;
  verified: boolean;
}

function requireDuelSession(): string {
  const token = getStoredSessionToken();
  if (!token) {
    throw new ApiRequestError(401, 'UNAUTHORIZED', 'Нужна авторизация Telegram, чтобы играть в Дуэль.');
  }
  return token;
}

export async function fetchPublicDuels(): Promise<LiveDuelRoom[]> {
  const result = await apiRequest<LiveDuelRoom[]>('/duels', {
    method: 'GET',
    token: requireDuelSession(),
  });
  return result.data;
}

export async function fetchMyDuels(): Promise<LiveDuelRoom[]> {
  const result = await apiRequest<LiveDuelRoom[]>('/duels/mine', {
    method: 'GET',
    token: requireDuelSession(),
  });
  return result.data;
}

export async function fetchDuel(duelId: string): Promise<LiveDuelRoom> {
  const result = await apiRequest<LiveDuelRoom>(`/duels/${duelId}`, {
    method: 'GET',
    token: requireDuelSession(),
  });
  return result.data;
}

export async function fetchDuelByInvite(token: string): Promise<LiveDuelRoom> {
  const result = await apiRequest<LiveDuelRoom>(`/duels/invite/${encodeURIComponent(token)}`, {
    method: 'GET',
    token: requireDuelSession(),
  });
  return result.data;
}

export async function createLiveDuel(
  stakeNanotons: string,
  visibility: 'public' | 'private',
  idempotencyKey: string,
): Promise<LiveDuelRoom> {
  const result = await apiRequest<LiveDuelRoom>('/duels', {
    method: 'POST',
    token: requireDuelSession(),
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ stake_nanotons: stakeNanotons, visibility }),
  });
  return result.data;
}

export async function joinLiveDuel(
  duelId: string,
  stakeNanotons: string,
  idempotencyKey: string,
  invitationToken?: string | null,
): Promise<LiveDuelRoom> {
  const result = await apiRequest<LiveDuelRoom>(`/duels/${duelId}/join`, {
    method: 'POST',
    token: requireDuelSession(),
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({
      stake_nanotons: stakeNanotons,
      ...(invitationToken ? { invitation_token: invitationToken } : {}),
    }),
  });
  return result.data;
}

export async function confirmLiveDuel(duelId: string, idempotencyKey: string): Promise<LiveDuelRoom> {
  const result = await apiRequest<LiveDuelRoom>(`/duels/${duelId}/confirm`, {
    method: 'POST',
    token: requireDuelSession(),
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return result.data;
}

export async function cancelLiveDuel(duelId: string, idempotencyKey: string): Promise<LiveDuelRoom> {
  const result = await apiRequest<LiveDuelRoom>(`/duels/${duelId}/cancel`, {
    method: 'POST',
    token: requireDuelSession(),
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return result.data;
}

export async function fetchDuelHistory(): Promise<LiveDuelHistoryItem[]> {
  const result = await apiRequest<LiveDuelHistoryItem[]>('/duels/history?limit=50', {
    method: 'GET',
    token: requireDuelSession(),
  });
  return result.data;
}

export async function fetchRoundFairness(roundId: string): Promise<LiveDuelFairness> {
  const result = await apiRequest<LiveDuelFairness>(`/rounds/${roundId}/fairness`, {
    method: 'GET',
    token: requireDuelSession(),
  });
  return result.data;
}

export interface LiveRocketPlayer {
  id: string;
  display_name: string;
  stake_nanotons: string;
  is_self: boolean;
  cashout_multiplier_milli: string | null;
  cashout_elapsed_ms: number | null;
  payout_nanotons: string | null;
}

export interface LiveRocketRound {
  id: string;
  public_code: string;
  status: string;
  min_players: number;
  bank_nanotons: string;
  fee_nanotons: string;
  prize_nanotons: string;
  players: LiveRocketPlayer[];
  fairness: {
    commit_hash: string;
    round_nonce: string;
    rules_version: string;
    secret_seed: string | null;
    crash_elapsed_ms: number | null;
    crash_multiplier_milli: string | null;
  };
  running_at: string | null;
  elapsed_ms: number | null;
  multiplier_milli: string | null;
  wait_expires_at: string | null;
  lock_at: string | null;
  settled_at: string | null;
  created_at: string;
  server_timestamp: string;
  history_item: LiveRocketHistoryItem | null;
}

export interface LiveRocketHistoryItem {
  id: string;
  round_id: string;
  self_stake_nanotons: string;
  bank_nanotons: string;
  fee_nanotons: string;
  prize_nanotons: string;
  crash_multiplier_milli: string | null;
  cashed_out: boolean;
  cashout_multiplier_milli: string | null;
  payout_nanotons: string;
  net_nanotons: string;
  outcome: string;
  players_count: number;
  cashouts_count: number;
  commit_hash: string;
  secret_seed: string | null;
  crash_elapsed_ms: number | null;
  created_at: string;
}

export interface LiveBallPlayer {
  id: string;
  display_name: string;
  is_self: boolean;
  sectors: number[];
  stake_per_sector_nanotons: string;
  total_stake_nanotons: string;
  payout_nanotons: string | null;
}

export interface LiveBallRound {
  id: string;
  public_code: string;
  status: string;
  min_players: number;
  jackpot_in_nanotons: string;
  new_bets_nanotons: string;
  fee_nanotons: string;
  prize_nanotons: string;
  jackpot_out_nanotons: string | null;
  winning_sector: number | null;
  sector_totals: Record<string, string>;
  players: LiveBallPlayer[];
  fairness: {
    commit_hash: string;
    round_nonce: string;
    rules_version: string;
    secret_seed: string | null;
    winning_sector: number | null;
  };
  running_at: string | null;
  wait_expires_at: string | null;
  lock_at: string | null;
  settled_at: string | null;
  created_at: string;
  server_timestamp: string;
  history_item: LiveBallHistoryItem | null;
}

export interface LiveBallHistoryItem {
  id: string;
  round_id: string;
  self_sectors: number[];
  self_stake_nanotons: string;
  winning_sector: number | null;
  jackpot_in_nanotons: string;
  new_bets_nanotons: string;
  fee_nanotons: string;
  prize_nanotons: string;
  jackpot_out_nanotons: string;
  payout_nanotons: string;
  net_nanotons: string;
  outcome: string;
  players_count: number;
  commit_hash: string;
  secret_seed: string | null;
  created_at: string;
}

export interface LiveRoundFairness {
  round_id: string;
  game: string;
  commit_hash: string;
  round_nonce: string;
  rules_version: string;
  rules_title: string;
  secret_seed: string | null;
  crash_elapsed_ms: number | null;
  crash_multiplier_milli: string | null;
  winning_sector: number | null;
  verified: boolean;
}

function requireGameSession(): string {
  const token = getStoredSessionToken();
  if (!token) {
    throw new ApiRequestError(401, 'UNAUTHORIZED', 'Нужна авторизация Telegram, чтобы играть.');
  }
  return token;
}

export async function fetchRocketCurrent(): Promise<LiveRocketRound> {
  const result = await apiRequest<LiveRocketRound>('/games/rocket/rounds/current', {
    method: 'GET',
    token: requireGameSession(),
  });
  return result.data;
}

export async function fetchRocketRound(roundId: string): Promise<LiveRocketRound> {
  const result = await apiRequest<LiveRocketRound>(`/games/rocket/rounds/${roundId}`, {
    method: 'GET',
    token: requireGameSession(),
  });
  return result.data;
}

export async function fetchRocketHistory(): Promise<LiveRocketHistoryItem[]> {
  const result = await apiRequest<LiveRocketHistoryItem[]>('/games/rocket/history?limit=50', {
    method: 'GET',
    token: requireGameSession(),
  });
  return result.data;
}

export async function placeLiveRocketStake(
  roundId: string,
  stakeNanotons: string,
  idempotencyKey: string,
): Promise<LiveRocketRound> {
  const result = await apiRequest<LiveRocketRound>(`/games/rocket/rounds/${roundId}/stakes`, {
    method: 'POST',
    token: requireGameSession(),
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ stake_nanotons: stakeNanotons }),
  });
  return result.data;
}

export async function cancelLiveRocketStake(roundId: string, idempotencyKey: string): Promise<LiveRocketRound> {
  const result = await apiRequest<LiveRocketRound>(`/games/rocket/rounds/${roundId}/stakes/cancel`, {
    method: 'POST',
    token: requireGameSession(),
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return result.data;
}

export async function cashoutLiveRocket(roundId: string, idempotencyKey: string): Promise<LiveRocketRound> {
  const result = await apiRequest<LiveRocketRound>(`/games/rocket/rounds/${roundId}/cashout`, {
    method: 'POST',
    token: requireGameSession(),
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return result.data;
}

export async function fetchBallCurrent(): Promise<{ jackpot_nanotons: string; round: LiveBallRound }> {
  const result = await apiRequest<{ jackpot_nanotons: string; round: LiveBallRound }>(
    '/games/ball/rounds/current',
    {
      method: 'GET',
      token: requireGameSession(),
    },
  );
  return result.data;
}

export async function fetchBallRound(roundId: string): Promise<LiveBallRound> {
  const result = await apiRequest<LiveBallRound>(`/games/ball/rounds/${roundId}`, {
    method: 'GET',
    token: requireGameSession(),
  });
  return result.data;
}

export async function fetchBallHistory(): Promise<LiveBallHistoryItem[]> {
  const result = await apiRequest<LiveBallHistoryItem[]>('/games/ball/history?limit=50', {
    method: 'GET',
    token: requireGameSession(),
  });
  return result.data;
}

export async function placeLiveBallStake(
  roundId: string,
  sectors: number[],
  stakePerSectorNanotons: string,
  idempotencyKey: string,
): Promise<LiveBallRound> {
  const result = await apiRequest<LiveBallRound>(`/games/ball/rounds/${roundId}/stakes`, {
    method: 'POST',
    token: requireGameSession(),
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({
      sectors,
      stake_per_sector_nanotons: stakePerSectorNanotons,
    }),
  });
  return result.data;
}

export async function cancelLiveBallStake(roundId: string, idempotencyKey: string): Promise<LiveBallRound> {
  const result = await apiRequest<LiveBallRound>(`/games/ball/rounds/${roundId}/stakes/cancel`, {
    method: 'POST',
    token: requireGameSession(),
    headers: { 'Idempotency-Key': idempotencyKey },
  });
  return result.data;
}

export async function fetchLiveRoundFairness(roundId: string): Promise<LiveRoundFairness> {
  const result = await apiRequest<LiveRoundFairness>(`/rounds/${roundId}/fairness`, {
    method: 'GET',
    token: requireGameSession(),
  });
  return result.data;
}

export function getRealtimeUrl(): string {
  const api = getApiBaseUrl();
  if (api.startsWith('http')) {
    return `${api.replace(/^http/, 'ws').replace(/\/$/, '')}/realtime`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}${api.replace(/\/$/, '')}/realtime`;
}

export async function fetchTonOperations(options: {
  cursor?: string | null;
  limit?: number;
  kind?: string | null;
} = {}): Promise<{ items: TonWalletOperation[]; next_cursor: string | null }> {
  const params = new URLSearchParams();
  if (options.cursor) params.set('cursor', options.cursor);
  if (options.limit) params.set('limit', String(options.limit));
  if (options.kind && options.kind !== 'all') params.set('kind', options.kind);
  const query = params.toString();
  const result = await apiRequest<TonWalletOperation[]>(
    `/wallet/operations${query ? `?${query}` : ''}`,
    {
      method: 'GET',
      token: requireWalletSession(),
    },
  );
  return {
    items: result.data,
    next_cursor: typeof result.meta.next_cursor === 'string' ? result.meta.next_cursor : null,
  };
}

function requireGiftsSession(): string {
  const token = getStoredSessionToken();
  if (!token) {
    throw new ApiRequestError(401, 'UNAUTHORIZED', 'Нужна авторизация Telegram, чтобы открыть Gifts.');
  }
  return token;
}

export interface LiveGift {
  id: string;
  telegram_unique_id: string;
  title: string;
  slug: string;
  rarity: string;
  collectible: boolean;
  limited: boolean;
  image_url: string | null;
  owner_user_id: string | null;
  mine: boolean;
  custody_status: string;
}

export interface LiveGiftListing {
  id: string;
  gift_id: string;
  seller_user_id: string;
  seller_name: string;
  price_nanotons: string;
  status: string;
  views: number;
  created_at: string;
}

export interface LiveGiftOffer {
  id: string;
  listing_id: string;
  from_user_id: string;
  from_display_name: string;
  amount_nanotons: string;
  status: string;
  created_at: string;
  listing_seller_user_id?: string;
}

export interface LiveGiftSwap {
  id: string;
  from_user_id: string;
  to_user_id: string;
  from_display_name: string;
  offered_gift_id: string;
  requested_gift_id: string;
  extra_nanotons?: string;
  status: string;
  created_at: string;
}

export interface LiveGiftAuction {
  id: string;
  gift_id: string;
  seller_user_id: string;
  seller_name: string;
  current_bid_nanotons: string;
  min_step_nanotons: string;
  ends_at: string;
  status: string;
  highest_bidder_id: string | null;
  highest_bidder_name: string | null;
  my_bid_nanotons: string | null;
}

export interface LiveGiftsMarket {
  me_user_id: string;
  gifts: LiveGift[];
  inventory: LiveGift[];
  listings: LiveGiftListing[];
  my_listings: LiveGiftListing[];
  offers: LiveGiftOffer[];
  swaps: LiveGiftSwap[];
  auctions: LiveGiftAuction[];
  custody: {
    custody_available: boolean;
    deposit_instruction: string;
    custodian_username: string | null;
    manual_review_required: boolean;
  };
}

export async function fetchGiftsMarket(): Promise<LiveGiftsMarket> {
  const result = await apiRequest<LiveGiftsMarket>('/gifts/market', {
    method: 'GET',
    token: requireGiftsSession(),
  });
  return result.data;
}

export async function createGiftDeposit(telegramUniqueId: string) {
  const result = await apiRequest<{ id: string; status: string; last_error: string | null }>(
    '/gifts/deposits',
    {
      method: 'POST',
      token: requireGiftsSession(),
      headers: { 'Idempotency-Key': createIdempotencyKey() },
      body: JSON.stringify({ telegram_unique_id: telegramUniqueId }),
    },
  );
  return result.data;
}

export async function cancelGiftDeposit(depositId: string) {
  const result = await apiRequest<{ id: string; status: string; last_error: string | null }>(
    `/gifts/deposits/${depositId}/cancel`,
    {
      method: 'POST',
      token: requireGiftsSession(),
      headers: { 'Idempotency-Key': createIdempotencyKey() },
      body: JSON.stringify({}),
    },
  );
  return result.data;
}

export async function withdrawGift(giftId: string) {
  const result = await apiRequest<{
    id: string;
    gift_id: string;
    status: string;
    last_error: string | null;
    transfer_attempted: boolean;
  }>(`/gifts/${giftId}/withdrawals`, {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({}),
  });
  return result.data;
}

export async function fetchGiftWithdrawals() {
  const result = await apiRequest<
    Array<{
      id: string;
      gift_id: string;
      status: string;
      last_error: string | null;
      transfer_attempted: boolean;
    }>
  >('/gifts/withdrawals', {
    method: 'GET',
    token: requireGiftsSession(),
  });
  return result.data;
}

export async function cancelGiftWithdrawal(withdrawalId: string) {
  const result = await apiRequest<{
    id: string;
    gift_id: string;
    status: string;
    last_error: string | null;
    transfer_attempted: boolean;
  }>(`/gifts/withdrawals/${withdrawalId}/cancel`, {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({}),
  });
  return result.data;
}

export async function createGiftListing(giftId: string, priceNanotons: string) {
  const result = await apiRequest<LiveGiftListing>('/market/listings', {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({ gift_id: giftId, price_nanotons: priceNanotons }),
  });
  return result.data;
}

export async function buyGiftListing(listingId: string) {
  const result = await apiRequest<LiveGiftListing>(`/market/listings/${listingId}/buy`, {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({}),
  });
  return result.data;
}

export async function cancelGiftListing(listingId: string) {
  const result = await apiRequest<LiveGiftListing>(`/market/listings/${listingId}/cancel`, {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({}),
  });
  return result.data;
}

export async function createGiftOffer(listingId: string, amountNanotons: string) {
  const result = await apiRequest<LiveGiftOffer>('/market/offers', {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({ listing_id: listingId, amount_nanotons: amountNanotons }),
  });
  return result.data;
}

export async function acceptGiftOffer(offerId: string) {
  const result = await apiRequest<LiveGiftOffer>(`/market/offers/${offerId}/accept`, {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({}),
  });
  return result.data;
}

export async function declineGiftOffer(offerId: string) {
  const result = await apiRequest<LiveGiftOffer>(`/market/offers/${offerId}/decline`, {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({}),
  });
  return result.data;
}

export async function acceptGiftSwap(swapId: string) {
  const result = await apiRequest<LiveGiftSwap>(`/market/swaps/${swapId}/accept`, {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({}),
  });
  return result.data;
}

export async function declineGiftSwap(swapId: string) {
  const result = await apiRequest<LiveGiftSwap>(`/market/swaps/${swapId}/decline`, {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({}),
  });
  return result.data;
}

export async function createGiftSwap(
  offeredGiftId: string,
  requestedGiftId: string,
  extraNanotons?: string,
) {
  const result = await apiRequest<LiveGiftSwap>('/market/swaps', {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({
      offered_gift_id: offeredGiftId,
      requested_gift_id: requestedGiftId,
      extra_nanotons: extraNanotons,
    }),
  });
  return result.data;
}

export async function createGiftAuction(giftId: string, startBidNanotons: string) {
  const result = await apiRequest<LiveGiftAuction>('/market/auctions', {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({ gift_id: giftId, start_bid_nanotons: startBidNanotons, duration_hours: 24 }),
  });
  return result.data;
}

export async function bidGiftAuction(auctionId: string, amountNanotons: string) {
  const result = await apiRequest<LiveGiftAuction>(`/market/auctions/${auctionId}/bids`, {
    method: 'POST',
    token: requireGiftsSession(),
    headers: { 'Idempotency-Key': createIdempotencyKey() },
    body: JSON.stringify({ amount_nanotons: amountNanotons }),
  });
  return result.data;
}

export interface LiveNotification {
  id: string;
  kind: 'game' | 'wallet' | 'gift' | 'system';
  title: string;
  preview: string;
  body: string;
  meta_label: string | null;
  deep_link: Record<string, unknown>;
  read: boolean;
  created_at: string;
}

export async function fetchNotifications(): Promise<{ items: LiveNotification[]; unread_count: number }> {
  const items: LiveNotification[] = [];
  let cursor: string | null = null;
  let unreadCount = 0;
  for (let page = 0; page < 20; page += 1) {
    const params = new URLSearchParams({ limit: '100' });
    if (cursor) params.set('cursor', cursor);
    const result = await apiRequest<LiveNotification[]>(`/notifications?${params.toString()}`, {
      method: 'GET',
      token: requireSessionToken(),
    });
    items.push(...result.data);
    unreadCount = Number(result.meta.unread_count ?? 0);
    cursor = typeof result.meta.next_cursor === 'string' ? result.meta.next_cursor : null;
    if (!cursor) break;
  }
  return {
    items,
    unread_count: unreadCount,
  };
}

export async function fetchNotification(id: string): Promise<LiveNotification> {
  const result = await apiRequest<LiveNotification>(`/notifications/${id}`, {
    method: 'GET',
    token: requireSessionToken(),
  });
  return result.data;
}

export async function markLiveNotificationRead(id: string): Promise<LiveNotification> {
  const result = await apiRequest<LiveNotification>(`/notifications/${id}/read`, {
    method: 'POST',
    token: requireSessionToken(),
  });
  return result.data;
}

export async function markAllLiveNotificationsRead(): Promise<void> {
  await apiRequest<{ ok: boolean }>('/notifications/read-all', {
    method: 'POST',
    token: requireSessionToken(),
  });
}

export interface LiveProfileStats {
  rank: number;
  wins: number;
  losses: number;
  games_played: number;
  win_rate_percent: number;
  best_win_streak: number;
  current_win_streak: number;
  games_today: number;
  personal_volume_nanotons: string;
  best_personal_win_nanotons: string;
  max_personal_stake_nanotons: string;
  activity_7: number[];
  activity_30: number[];
}

export interface LiveLeaderboard {
  period: 'day' | 'week' | 'month' | 'all';
  items: Array<{ rank: number; name: string; wins: number; points: number }>;
  me: { rank: number; wins: number; points: number };
}

export async function fetchProfileStats(): Promise<LiveProfileStats> {
  const result = await apiRequest<LiveProfileStats>('/profile/stats', {
    method: 'GET',
    token: requireSessionToken(),
  });
  return result.data;
}

export async function fetchProfileLeaderboard(
  period: 'day' | 'week' | 'month' | 'all',
): Promise<LiveLeaderboard> {
  const result = await apiRequest<LiveLeaderboard>(`/profile/leaderboard?period=${period}`, {
    method: 'GET',
    token: requireSessionToken(),
  });
  return result.data;
}
