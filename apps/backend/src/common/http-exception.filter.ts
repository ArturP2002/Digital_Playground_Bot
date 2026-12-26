import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Response } from 'express';
import { ApiException } from './api';
import { getRequestId } from './request-context';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const requestId = getRequestId();

    if (exception instanceof ApiException) {
      response.status(exception.status).json({
        error: {
          code: exception.code,
          message: exception.message,
          details: exception.details,
        },
        request_id: requestId,
      });
      return;
    }

    if (exception instanceof ThrottlerException) {
      response.status(HttpStatus.TOO_MANY_REQUESTS).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Слишком много запросов. Повторите позже.',
        },
        request_id: requestId,
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      const rawMessage =
        typeof payload === 'string'
          ? payload
          : typeof payload === 'object' && payload && 'message' in payload
            ? (payload as { message: unknown }).message
            : exception.message;
      const message = translateHttpMessage(rawMessage);
      const code =
        status === HttpStatus.UNAUTHORIZED
          ? 'UNAUTHORIZED'
          : status === HttpStatus.FORBIDDEN
            ? 'FORBIDDEN'
            : status === HttpStatus.TOO_MANY_REQUESTS
              ? 'RATE_LIMITED'
              : 'HTTP_ERROR';

      response.status(status).json({
        error: { code, message },
        request_id: requestId,
      });
      return;
    }

    console.error('Необработанная ошибка backend:', exception);
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Внутренняя ошибка сервера.',
      },
      request_id: requestId,
    });
  }
}

function translateHttpMessage(raw: unknown): string {
  const parts = Array.isArray(raw) ? raw.map(String) : [String(raw ?? '')];
  return parts.map(translateValidationMessage).join(' ');
}

function translateValidationMessage(message: string): string {
  const replacements: Array<[RegExp, string]> = [
    [/^email must be an email$/i, 'Укажите корректную почту.'],
    [/^(.+) must be an email$/i, 'Поле «$1» должно быть корректной почтой.'],
    [/^(.+) must be a UUID$/i, 'Поле «$1» должно быть корректным идентификатором.'],
    [/^(.+) must be a string$/i, 'Поле «$1» должно быть строкой.'],
    [/^(.+) must be a boolean value$/i, 'Поле «$1» должно быть логическим значением.'],
    [/^(.+) must be an integer number$/i, 'Поле «$1» должно быть целым числом.'],
    [/^(.+) must not be less than (\d+)$/i, 'Поле «$1» не должно быть меньше $2.'],
    [/^(.+) must not be greater than (\d+)$/i, 'Поле «$1» не должно быть больше $2.'],
    [/^(.+) must be a number conforming to the specified constraints$/i, 'Поле «$1» должно быть числом.'],
    [/^(.+) must be a positive number$/i, 'Поле «$1» должно быть положительным числом.'],
    [/^property (.+) should not exist$/i, 'Поле «$1» не допускается.'],
    [/^(.+) must match .+ regular expression$/i, 'Поле «$1» имеет неверный формат.'],
    [/^Not Found$/i, 'Не найдено.'],
    [/^Internal Server Error$/i, 'Внутренняя ошибка сервера.'],
    [/^(.+) must be longer than or equal to (\d+) characters$/i, 'Поле «$1» должно содержать не меньше $2 символов.'],
    [/^(.+) must be shorter than or equal to (\d+) characters$/i, 'Поле «$1» должно содержать не больше $2 символов.'],
    [/^(.+) must be one of the following values: (.+)$/i, 'Поле «$1» должно быть одним из значений: $2.'],
    [/^(.+) should not be empty$/i, 'Поле «$1» обязательно.'],
    [/^(.+) should not be null or undefined$/i, 'Поле «$1» обязательно.'],
    [/^(.+) must be a boolean$/i, 'Поле «$1» должно быть логическим значением.'],
    [/^(.+) must be an object$/i, 'Поле «$1» должно быть объектом.'],
    [/^(.+) must be a valid enum value$/i, 'Поле «$1» содержит недопустимое значение.'],
    [/^(.+) must be a number$/i, 'Поле «$1» должно быть числом.'],
    [/^Bad Request$/i, 'Некорректный запрос.'],
    [/^Unauthorized$/i, 'Требуется авторизация.'],
    [/^Forbidden$/i, 'Недостаточно прав.'],
  ];
  for (const [pattern, replacement] of replacements) {
    if (pattern.test(message)) {
      return translateEnumValues(translateFieldNames(message.replace(pattern, replacement)));
    }
  }
  if (/[A-Za-z]/.test(message) && !/[А-Яа-яЁё]/.test(message)) {
    return 'Некорректный запрос.';
  }
  return message;
}

const FIELD_LABELS: Record<string, string> = {
  email: 'почта',
  password: 'пароль',
  code: 'код',
  challenge_token: 'код сессии подтверждения',
  user_id: 'пользователь',
  amount: 'сумма',
  reason: 'причина',
  direction: 'направление',
  confirm: 'подтверждение',
  status: 'статус',
  sku: 'артикул',
  title: 'название',
  slug: 'код',
  slot: 'ячейка',
  price_spk: 'цена в SPARK',
  spk_amount: 'количество SPARK',
  stars_price: 'цена в Stars',
  enabled: 'включение',
  stop_new_rounds: 'остановка новых раундов',
  value: 'значение',
  item_id: 'предмет',
  package_id: 'пакет',
  invoice_payload: 'данные счёта',
  telegram_user_id: 'пользователь Telegram',
  telegram_payment_charge_id: 'платёж Telegram',
  total_amount: 'сумма',
  currency: 'валюта',
  initData: 'данные Telegram',
  role: 'роль',
  disabled: 'отключение',
  username: 'имя пользователя',
  first_name: 'имя',
  message: 'сообщение',
  order_ref: 'номер заказа',
  description: 'описание',
  image_url: 'ссылка на изображение',
  is_featured: 'избранный',
  sort_order: 'порядок',
  asset_url: 'ссылка на оформление',
  pre_checkout_query_id: 'предварительная проверка оплаты',
  provider_payment_charge_id: 'платёж провайдера',
  raw_payload: 'исходные данные платежа',
  actor: 'исполнитель',
};

const ENUM_VALUE_LABELS: Record<string, string> = {
  active: 'активен',
  restricted: 'ограничен',
  credit: 'начисление',
  debit: 'списание',
  draft: 'черновик',
  published: 'опубликован',
  archived: 'в архиве',
  avatar_frame: 'рамка аватара',
  badge: 'значок',
  profile_effect: 'эффект профиля',
  animated_decoration: 'анимированное украшение',
  open: 'открыт',
  pending: 'ожидает',
  closed: 'закрыт',
  super_admin: 'супер-админ',
  finance_admin: 'финансовый админ',
  moderator: 'модератор',
  support: 'поддержка',
};

function translateFieldNames(message: string): string {
  return message.replace(/«([^»]+)»/g, (full, field: string) => {
    const label = FIELD_LABELS[field];
    return label ? `«${label}»` : full;
  });
}

function translateEnumValues(message: string): string {
  if (!message.includes('одним из значений')) return message;
  return message.replace(/\b([a-z_]+)\b/g, (token) => ENUM_VALUE_LABELS[token] ?? token);
}
