export interface TelegramUniqueGiftInfo {
  telegramUniqueId: string;
  title: string;
  baseName: string | null;
  number: number | null;
  fromBlockchain: boolean;
}

export interface CustodianOwnedUniqueGift {
  telegramUniqueId: string;
  ownedGiftId: string | null;
  title: string;
  baseName: string | null;
  number: number | null;
  senderTelegramId: number | null;
  canBeTransferred: boolean;
  transferStarCount: number | null;
  nextTransferDate: number | null;
  fromBlockchain: boolean;
}

export interface GiftTransferResult {
  ok: boolean;
  manualReview: boolean;
  reason: string | null;
}

export class TelegramGiftsUnavailableError extends Error {
  constructor(message = 'Telegram Gifts API сейчас недоступен.') {
    super(message);
    this.name = 'TelegramGiftsUnavailableError';
  }
}

export function isGiftNotFoundMessage(message: string): boolean {
  return /not found|gift_invalid|stargift_invalid|invalid gift|gift not found/i.test(message);
}

export interface TelegramGiftsClient {
  probe(): Promise<{
    botUsername: string | null;
    canConnectToBusiness: boolean;
    businessConnectionConfigured: boolean;
    availableGiftsCount: number;
  }>;
  getUniqueGift(name: string): Promise<TelegramUniqueGiftInfo | null>;
  listCustodianUniqueGifts(): Promise<CustodianOwnedUniqueGift[]>;
  transferUniqueGift(input: {
    ownedGiftId: string;
    telegramUniqueId: string;
    newOwnerTelegramId: number;
    starCount?: number;
  }): Promise<GiftTransferResult>;
  custodyAvailable(): boolean;
}

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

interface UniqueGiftRaw {
  name?: string;
  base_name?: string;
  number?: number;
  is_from_blockchain?: boolean;
}

interface OwnedGiftRaw {
  type?: string;
  owned_gift_id?: string;
  can_be_transferred?: boolean;
  transfer_star_count?: number;
  next_transfer_date?: number;
  sender_user?: { id?: number };
  gift?: UniqueGiftRaw & { star_count?: number };
}

export class FakeTelegramGiftsClient implements TelegramGiftsClient {
  connected = true;
  failTransfer = false;
  readonly gifts = new Map<string, CustodianOwnedUniqueGift>();
  readonly transfers: Array<{ telegramUniqueId: string; newOwnerTelegramId: number }> = [];

  custodyAvailable(): boolean {
    return this.connected;
  }

  async probe() {
    return {
      botUsername: 'fake-gifts-bot',
      canConnectToBusiness: this.connected,
      businessConnectionConfigured: this.connected,
      availableGiftsCount: 0,
    };
  }

  async getUniqueGift(name: string): Promise<TelegramUniqueGiftInfo | null> {
    const owned = this.gifts.get(name);
    if (owned) {
      return {
        telegramUniqueId: owned.telegramUniqueId,
        title: owned.title,
        baseName: owned.baseName,
        number: owned.number,
        fromBlockchain: owned.fromBlockchain,
      };
    }
    return {
      telegramUniqueId: name,
      title: name,
      baseName: name.split('-')[0] ?? name,
      number: Number(name.split('-').at(-1)) || null,
      fromBlockchain: false,
    };
  }

  async listCustodianUniqueGifts(): Promise<CustodianOwnedUniqueGift[]> {
    return [...this.gifts.values()];
  }

  async transferUniqueGift(input: {
    ownedGiftId: string;
    telegramUniqueId: string;
    newOwnerTelegramId: number;
    starCount?: number;
  }): Promise<GiftTransferResult> {
    if (!this.connected) {
      return { ok: false, manualReview: true, reason: 'business connection not found' };
    }
    if (this.failTransfer) {
      return { ok: false, manualReview: true, reason: 'transfer failed' };
    }
    const current = this.gifts.get(input.telegramUniqueId);
    if (!current) {
      return { ok: false, manualReview: true, reason: 'gift is not on custodian' };
    }
    this.gifts.delete(input.telegramUniqueId);
    this.transfers.push({
      telegramUniqueId: input.telegramUniqueId,
      newOwnerTelegramId: input.newOwnerTelegramId,
    });
    return { ok: true, manualReview: false, reason: null };
  }

  receive(gift: CustodianOwnedUniqueGift) {
    this.gifts.set(gift.telegramUniqueId, gift);
  }
}

let sharedFake: FakeTelegramGiftsClient | null = null;

export function sharedFakeGiftsClient(): FakeTelegramGiftsClient {
  if (!sharedFake) {
    sharedFake = new FakeTelegramGiftsClient();
  }
  return sharedFake;
}

export class HttpTelegramGiftsClient implements TelegramGiftsClient {
  constructor(
    private readonly botToken = process.env.BOT_TOKEN,
    private readonly businessConnectionId = process.env.GIFT_BUSINESS_CONNECTION_ID?.trim() || '',
  ) {}

  custodyAvailable(): boolean {
    return Boolean(this.botToken && this.businessConnectionId);
  }

  async probe() {
    const me = await this.call<{ username?: string; can_connect_to_business?: boolean }>('getMe', {});
    let availableGiftsCount = 0;
    try {
      const available = await this.call<{ gifts?: unknown[] }>('getAvailableGifts', {});
      availableGiftsCount = available.gifts?.length ?? 0;
    } catch {
      availableGiftsCount = 0;
    }
    return {
      botUsername: me.username ?? null,
      canConnectToBusiness: Boolean(me.can_connect_to_business),
      businessConnectionConfigured: Boolean(this.businessConnectionId),
      availableGiftsCount,
    };
  }

  async getUniqueGift(name: string): Promise<TelegramUniqueGiftInfo | null> {
    try {
      const gift = await this.call<UniqueGiftRaw>('getUniqueGift', { name });
      if (!gift.name) return null;
      return {
        telegramUniqueId: gift.name,
        title: gift.base_name ? `${gift.base_name} #${gift.number ?? ''}`.trim() : gift.name,
        baseName: gift.base_name ?? null,
        number: gift.number ?? null,
        fromBlockchain: Boolean(gift.is_from_blockchain),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (isGiftNotFoundMessage(message)) return null;
      throw new TelegramGiftsUnavailableError(message || 'Telegram Gifts API сейчас недоступен.');
    }
  }

  async listCustodianUniqueGifts(): Promise<CustodianOwnedUniqueGift[]> {
    if (!this.businessConnectionId) {
      throw new Error('business connection not found');
    }
    const items: CustodianOwnedUniqueGift[] = [];
    let offset = '';
    for (let page = 0; page < 20; page += 1) {
      const result = await this.call<{ gifts?: OwnedGiftRaw[]; next_offset?: string }>(
        'getBusinessAccountGifts',
        {
          business_connection_id: this.businessConnectionId,
          exclude_unlimited: true,
          exclude_limited_upgradable: true,
          exclude_limited_non_upgradable: true,
          exclude_from_blockchain: false,
          offset,
          limit: 100,
        },
      );
      for (const row of result.gifts ?? []) {
        if (row.type !== 'unique' || !row.gift?.name) continue;
        items.push({
          telegramUniqueId: row.gift.name,
          ownedGiftId: row.owned_gift_id ?? null,
          title: row.gift.base_name
            ? `${row.gift.base_name} #${row.gift.number ?? ''}`.trim()
            : row.gift.name,
          baseName: row.gift.base_name ?? null,
          number: row.gift.number ?? null,
          senderTelegramId: row.sender_user?.id ?? null,
          canBeTransferred: Boolean(row.can_be_transferred),
          transferStarCount: row.transfer_star_count ?? null,
          nextTransferDate: row.next_transfer_date ?? null,
          fromBlockchain: Boolean(row.gift.is_from_blockchain),
        });
      }
      if (!result.next_offset) break;
      offset = result.next_offset;
    }
    return items;
  }

  async transferUniqueGift(input: {
    ownedGiftId: string;
    telegramUniqueId: string;
    newOwnerTelegramId: number;
    starCount?: number;
  }): Promise<GiftTransferResult> {
    if (!this.businessConnectionId) {
      return { ok: false, manualReview: true, reason: 'business connection not found' };
    }
    try {
      await this.call<boolean>('transferGift', {
        business_connection_id: this.businessConnectionId,
        owned_gift_id: input.ownedGiftId,
        new_owner_chat_id: input.newOwnerTelegramId,
        ...(input.starCount && input.starCount > 0 ? { star_count: input.starCount } : {}),
      });
      return { ok: true, manualReview: false, reason: null };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'transfer failed';
      return { ok: false, manualReview: true, reason };
    }
  }

  private async call<T>(method: string, body: Record<string, unknown>): Promise<T> {
    if (!this.botToken) {
      throw new Error('Токен бота не задан на сервере.');
    }
    const response = await fetch(`https://api.telegram.org/bot${this.botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = (await response.json()) as TelegramApiResponse<T>;
    if (!response.ok || !payload.ok || payload.result === undefined) {
      throw new Error(payload.description || 'Запрос Telegram не выполнен.');
    }
    return payload.result;
  }
}

export function createTelegramGiftsClient(): TelegramGiftsClient {
  if (process.env.GIFT_FAKE_CUSTODY === '1') {
    return sharedFakeGiftsClient();
  }
  return new HttpTelegramGiftsClient();
}
