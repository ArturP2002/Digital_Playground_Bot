export interface TelegramInvoiceInput {
  title: string;
  description: string;
  payload: string;
  starsAmount: number;
}

export interface TelegramStarTransaction {
  id: string;
  amount: number;
  date: number;
  invoicePayload: string | null;
  telegramUserId: number | null;
  incoming: boolean;
  refund: boolean;
}

export interface TelegramStarsClient {
  createInvoiceLink(input: TelegramInvoiceInput): Promise<string>;
  refundStarPayment(telegramUserId: number, telegramPaymentChargeId: string): Promise<void>;
  getStarTransactions(offset?: number, limit?: number): Promise<TelegramStarTransaction[]>;
}

export const TELEGRAM_STARS_CLIENT = Symbol('TELEGRAM_STARS_CLIENT');

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

interface StarTransactionRaw {
  id: string;
  amount: number;
  date: number;
  source?: {
    type?: string;
    transaction_type?: string;
    invoice_payload?: string;
    user?: { id?: number };
  };
  receiver?: {
    type?: string;
    user?: { id?: number };
  };
}

export class HttpTelegramStarsClient implements TelegramStarsClient {
  constructor(private readonly botToken = process.env.BOT_TOKEN) {}

  async createInvoiceLink(input: TelegramInvoiceInput): Promise<string> {
    const title = clip(input.title, 32);
    const description = clip(input.description, 255);
    const result = await this.call<string>('createInvoiceLink', {
      title,
      description,
      payload: input.payload,
      provider_token: '',
      currency: 'XTR',
      prices: [{ label: title, amount: input.starsAmount }],
    });
    if (!result) {
      throw new Error('Telegram не вернул ссылку на счёт.');
    }
    return result;
  }

  async refundStarPayment(telegramUserId: number, telegramPaymentChargeId: string): Promise<void> {
    await this.call<boolean>('refundStarPayment', {
      user_id: telegramUserId,
      telegram_payment_charge_id: telegramPaymentChargeId,
    });
  }

  async getStarTransactions(offset = 0, limit = 100): Promise<TelegramStarTransaction[]> {
    const result = await this.call<{ transactions?: StarTransactionRaw[] }>('getStarTransactions', {
      offset,
      limit,
    });
    return (result?.transactions ?? []).map((row) => {
      const incoming = Boolean(row.source);
      const refund = Boolean(row.receiver?.type === 'user' && !row.source);
      return {
        id: row.id,
        amount: row.amount,
        date: row.date,
        invoicePayload: row.source?.invoice_payload ?? null,
        telegramUserId: row.source?.user?.id ?? row.receiver?.user?.id ?? null,
        incoming,
        refund,
      };
    });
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
      const description = payload.description || 'Запрос Telegram не выполнен.';
      const userMessage = /[А-Яа-яЁё]/.test(description)
        ? description
        : 'Запрос Telegram не выполнен.';
      const error = new Error(userMessage) as Error & { telegramDescription?: string };
      error.telegramDescription = description;
      throw error;
    }
    return payload.result;
  }
}

export function isTelegramAlreadyRefunded(error: unknown): boolean {
  const text =
    error instanceof Error
      ? `${error.message} ${(error as { telegramDescription?: string }).telegramDescription ?? ''}`
      : String(error);
  return /already refunded|CHARGE_ALREADY_REFUNDED/i.test(text);
}

function clip(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed || 'SPARK';
  return trimmed.slice(0, max);
}
