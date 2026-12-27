import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { Bot, InlineKeyboard } from 'grammy';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

const BOT_TOKEN = process.env.BOT_TOKEN;
const MINI_APP_URL = process.env.MINI_APP_URL || 'https://example.com';
const BACKEND_URL = (process.env.BACKEND_URL || 'http://localhost:3000').replace(/\/$/, '');
const INTERNAL_API_TOKEN = process.env.INTERNAL_API_TOKEN;
const BACKEND_TIMEOUT_MS = Number(process.env.BACKEND_TIMEOUT_MS || 8000);

if (!BOT_TOKEN) {
  console.error('Не задан BOT_TOKEN. Скопируйте .env.example в .env и укажите BOT_TOKEN.');
  process.exit(1);
}

if (!INTERNAL_API_TOKEN) {
  console.error('Не задан INTERNAL_API_TOKEN. Без него бот не сможет подтверждать оплату Stars.');
  process.exit(1);
}

const bot = new Bot(BOT_TOKEN);

function miniAppUrlWithStartParam(startParam?: string): string {
  if (!startParam) return MINI_APP_URL;
  try {
    const url = new URL(MINI_APP_URL);
    url.searchParams.set('tgWebAppStartParam', startParam);
    return url.toString();
  } catch {
    const join = MINI_APP_URL.includes('?') ? '&' : '?';
    return `${MINI_APP_URL}${join}tgWebAppStartParam=${encodeURIComponent(startParam)}`;
  }
}

function resolveStartParam(payload: string): string {
  if (payload.startsWith('duel_') || payload.startsWith('n_')) return payload;
  return '';
}

function startButtonText(startParam: string): string {
  if (startParam.startsWith('duel_')) return 'Открыть приглашение в Дуэль';
  return 'Открыть Gaming & Gifts';
}

function startGreeting(startParam: string): string {
  if (startParam.startsWith('duel_')) {
    return 'Вас пригласили в приватную Дуэль. Откройте Mini App, чтобы войти в ту же комнату.';
  }
  if (startParam.startsWith('n_')) {
    return 'Откройте Mini App, чтобы перейти в нужный раздел.';
  }
  return 'Добро пожаловать в Digital Playground (Gaming & Gifts)!';
}

bot.command('start', async (ctx) => {
  const payload = typeof ctx.match === 'string' ? ctx.match.trim() : '';
  const startParam = resolveStartParam(payload);
  const keyboard = new InlineKeyboard().webApp(
    startButtonText(startParam),
    miniAppUrlWithStartParam(startParam || undefined),
  );

  await ctx.reply(
    [
      startGreeting(startParam),
      '',
      'Играй в Ракету, Дуэль и Игру с шаром, собирай и обменивай подарки Telegram прямо в мини-приложении.',
      'Вопросы по оплате Stars: /paysupport',
    ].join('\n'),
    {
      reply_markup: keyboard,
    },
  );
});

bot.command('paysupport', async (ctx) => {
  const from = ctx.from;
  if (!from) return;

  const text = ctx.message?.text ?? '';
  const orderRef = text.split(/\s+/).slice(1).join(' ').trim() || undefined;

  try {
    const result = await callBackend<{
      data: { ticket_id: string; order_id: string | null };
    }>('/v1/internal/stars/paysupport', {
      telegram_user_id: from.id,
      username: from.username,
      first_name: from.first_name,
      message: text,
      order_ref: orderRef,
    });

    await ctx.reply(
      [
        'Заявка по оплате Stars принята.',
        `Номер обращения: ${result.data.ticket_id}`,
        result.data.order_id ? `Заказ: ${result.data.order_id}` : 'Если знаете номер заказа, пришлите /paysupport и номер заказа.',
        'Поддержка платформы разберёт обращение. Поддержка Telegram не обрабатывает покупки SPARK.',
      ].join('\n'),
    );
  } catch (error) {
    console.error('paysupport failed:', error);
    await ctx.reply('Не удалось создать заявку. Попробуйте позже или напишите ещё раз.');
  }
});

bot.on('pre_checkout_query', async (ctx) => {
  const query = ctx.preCheckoutQuery;
  try {
    const result = await callBackend<{ data: { ok: boolean; error_message: string | null } }>(
      '/v1/internal/stars/pre-checkout',
      {
        telegram_user_id: query.from.id,
        currency: query.currency,
        total_amount: query.total_amount,
        invoice_payload: query.invoice_payload,
        pre_checkout_query_id: query.id,
      },
    );

    if (result.data.ok) {
      await ctx.answerPreCheckoutQuery(true);
      return;
    }

    await ctx.answerPreCheckoutQuery(false, result.data.error_message || 'Оплату сейчас нельзя подтвердить.');
  } catch (error) {
    console.error('pre_checkout_query failed:', error);
    try {
      await ctx.answerPreCheckoutQuery(false, 'Платёж временно недоступен. Попробуйте ещё раз.');
    } catch (answerError) {
      console.error('answerPreCheckoutQuery failed:', answerError);
    }
  }
});

bot.on('message:successful_payment', async (ctx) => {
  const payment = ctx.message.successful_payment;
  const from = ctx.from;
  if (!payment || !from) return;

  try {
    const result = await callBackend<{
      data: { status: string; credited: boolean; replayed: boolean };
    }>('/v1/internal/stars/successful-payment', {
      telegram_user_id: from.id,
      currency: payment.currency,
      total_amount: payment.total_amount,
      invoice_payload: payment.invoice_payload,
      telegram_payment_charge_id: payment.telegram_payment_charge_id,
      provider_payment_charge_id: payment.provider_payment_charge_id,
      raw_payload: payment,
    });

    if (result.data.credited && !result.data.replayed) {
      await ctx.reply('Оплата Stars прошла. SPARK зачислены на баланс.');
      return;
    }
    if (result.data.credited && result.data.replayed) {
      return;
    }
    if (result.data.status === 'requires_review' || result.data.status === 'unknown_order') {
      await ctx.reply('Платёж получен и передан на проверку. Если SPARK не появились, напишите /paysupport.');
    }
  } catch (error) {
    console.error('successful_payment failed:', error);
    await ctx.reply(
      'Платёж получен Telegram, но зачисление SPARK ещё не подтверждено. Мы сверим оплату автоматически. Если баланс не обновится, напишите /paysupport.',
    );
  }
});

async function callBackend<T>(path: string, body: unknown): Promise<T> {
  if (!INTERNAL_API_TOKEN) {
    throw new Error('Внутренний токен API не задан');
  }

  const response = await fetch(`${BACKEND_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Internal-Token': INTERNAL_API_TOKEN,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS),
  });
  const payload = (await response.json()) as T & { error?: { message?: string } };
  if (!response.ok) {
    throw new Error(payload.error?.message || `Сервер не выполнил запрос (${response.status})`);
  }
  return payload;
}

async function bootstrap() {
  try {
    await bot.api.setChatMenuButton({
      menu_button: {
        type: 'web_app',
        text: 'Gaming & Gifts',
        web_app: { url: MINI_APP_URL },
      },
    });
  } catch (error) {
    console.warn('Не удалось настроить Menu Button (проверьте, что MINI_APP_URL — корректный HTTPS):', error);
  }

  try {
    await bot.api.setMyCommands([
      { command: 'start', description: 'Открыть Gaming & Gifts' },
      { command: 'paysupport', description: 'Помощь по оплате Stars' },
    ]);
  } catch (error) {
    console.warn('Не удалось обновить список команд бота:', error);
  }

  console.log('Запуск Telegram-бота Digital Playground...');
  await bot.start({
    onStart: (botInfo) => {
      console.log(`Бот @${botInfo.username} успешно запущен.`);
    },
  });
}

process.once('SIGINT', () => bot.stop());
process.once('SIGTERM', () => bot.stop());

bootstrap().catch((err) => {
  console.error('Критическая ошибка бота:', err);
  process.exit(1);
});
