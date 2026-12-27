export interface TelegramDmMessage {
  telegramId: number;
  text: string;
  buttonText?: string;
  miniAppUrl?: string;
}

export interface TelegramDmResult {
  messageId: number | null;
}

export class TelegramDmBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TelegramDmBlockedError';
  }
}

export class TelegramDmRetryError extends Error {
  constructor(
    message: string,
    public readonly retryAfterSec: number | null = null,
  ) {
    super(message);
    this.name = 'TelegramDmRetryError';
  }
}

export interface TelegramDmClient {
  send(message: TelegramDmMessage): Promise<TelegramDmResult>;
}

interface TelegramApiResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number };
}

export class HttpTelegramDmClient implements TelegramDmClient {
  async send(message: TelegramDmMessage): Promise<TelegramDmResult> {
    const token = process.env.BOT_TOKEN?.trim();
    if (!token) {
      throw new TelegramDmRetryError('BOT_TOKEN не задан');
    }

    const payload: Record<string, unknown> = {
      chat_id: message.telegramId,
      text: message.text,
    };
    if (message.miniAppUrl && message.buttonText) {
      payload.reply_markup = {
        inline_keyboard: [[{ text: message.buttonText, web_app: { url: message.miniAppUrl } }]],
      };
    }

    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    const body = (await response.json()) as TelegramApiResponse<{ message_id?: number }>;
    if (body.ok) {
      return { messageId: body.result?.message_id ?? null };
    }

    const description = body.description || `telegram_${response.status}`;
    if (classifyTelegramDmFailure(body.error_code, description) === 'blocked') {
      throw new TelegramDmBlockedError(description);
    }
    throw new TelegramDmRetryError(description, body.parameters?.retry_after ?? null);
  }
}

export function classifyTelegramDmFailure(
  errorCode: number | undefined,
  description: string,
): 'blocked' | 'retry' {
  const lowered = description.toLowerCase();
  if (
    lowered.includes('chat not found') ||
    lowered.includes("bot can't initiate conversation")
  ) {
    return 'retry';
  }
  if (
    errorCode === 403 ||
    lowered.includes('bot was blocked') ||
    lowered.includes('user is deactivated')
  ) {
    return 'blocked';
  }
  return 'retry';
}

export class FakeTelegramDmClient implements TelegramDmClient {
  readonly sent: TelegramDmMessage[] = [];
  blockedIds = new Set<number>();
  missingChatIds = new Set<number>();
  failNext = 0;

  async send(message: TelegramDmMessage): Promise<TelegramDmResult> {
    if (this.blockedIds.has(message.telegramId)) {
      throw new TelegramDmBlockedError('Forbidden: bot was blocked by the user');
    }
    if (this.missingChatIds.has(message.telegramId)) {
      throw new TelegramDmRetryError('Bad Request: chat not found');
    }
    if (this.failNext > 0) {
      this.failNext -= 1;
      throw new TelegramDmRetryError('temporary telegram error', 1);
    }
    this.sent.push(message);
    return { messageId: this.sent.length };
  }
}

export function createTelegramDmClient(): TelegramDmClient {
  if (process.env.NOTIFICATION_FAKE_DM === '1') {
    return sharedFakeTelegramDmClient;
  }
  return new HttpTelegramDmClient();
}

export const sharedFakeTelegramDmClient = new FakeTelegramDmClient();
