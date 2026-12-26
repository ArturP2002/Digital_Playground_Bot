# API SPARK, Stars и Admin

Базовый префикс: `/v1`. Успех: `{ data, meta, request_id }`. Ошибка: `{ error: { code, message, details }, request_id }`.

Пользовательская сессия: `Authorization: Bearer <token>` после `POST /v1/auth/telegram` с полем `initData`.

Финансовые `POST` требуют `Idempotency-Key`.

Полный перечень маршрутов, включая ещё не реализованные TON/игры/Gifts: [`PROJECT_MAP.md`](../PROJECT_MAP.md) §5.

## Пользователь

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/v1/auth/telegram` | HMAC `initData`, сессия |
| GET | `/v1/me` | Профиль и `spk_balance` |
| GET | `/v1/spk/wallet` | Баланс SPK |
| GET | `/v1/spk/transactions` | История, фильтр `type`, курсор |
| GET | `/v1/spk/packages` | Опубликованные пакеты |
| GET | `/v1/cosmetics` | Каталог |
| GET | `/v1/cosmetics/my` | Инвентарь и экипировка текущей сессии |
| POST | `/v1/cosmetics/{id}/purchase` | Покупка за SPK |
| PUT | `/v1/cosmetics/equipment/{slot}` | Надеть или снять |
| POST | `/v1/stars/orders` | Заказ + invoice `XTR` |
| GET | `/v1/stars/orders/{id}` | Статус заказа с сервера |
| POST | `/v1/stars/orders/{id}/cancel` | Отмена неоплаченного заказа |

Открытие invoice и callback Mini App баланс не меняют.

## Бот / внутренние

Заголовок `X-Internal-Token`.

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/v1/internal/stars/pre-checkout` | Проверка суммы, валюты, пользователя, статуса |
| POST | `/v1/internal/stars/successful-payment` | Идемпотентное начисление по `telegram_payment_charge_id` |
| POST | `/v1/internal/stars/paysupport` | Тикет поддержки оплаты |

## Admin

Доступ из Mini App: `GET /v1/admin/access` с пользовательской сессией; ID должен быть в `ADMIN_TELEGRAM_IDS`.

Логин: `POST /v1/admin/auth/login`, для Super Admin и Finance далее `POST /v1/admin/auth/totp`. Из Mini App эти запросы дополнительно требуют `X-Dp-Client: mini-app` и `X-Dp-User-Token`.

Дальше `Authorization: Bearer <admin token>`. Права проверяются по permission, не по флагу `is_admin`.

Ключевые операции: `/v1/admin/spk/adjustments`, `/v1/admin/spk/packages`, `/v1/admin/cosmetics`, `/v1/admin/stars/orders/{id}/refund`, `/v1/admin/audit`.
