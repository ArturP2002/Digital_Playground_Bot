# Digital Playground (`Gaming & Gifts`)

Telegram Mini App с играми, Gift Marketplace, кошельком TON, внутренней валютой SPARK (покупка только за Telegram Stars) и админ-панелью: вход из Mini App по Telegram ID, плюс desktop на `5175`.

Карта архитектуры, экранов и API: [`PROJECT_MAP.md`](./PROJECT_MAP.md).

## Состав

| Приложение | Назначение | Dev-адрес |
|---|---|---|
| `apps/mini-app` | Telegram Mini App | http://localhost:5173 |
| `apps/admin` | Admin Panel (desktop; тот же UI в Mini App) | http://localhost:5175 |
| `apps/backend` | NestJS API `/v1` | http://localhost:3000/v1 |
| `apps/bot` | grammY: `/start`, Stars checkout, `/paysupport` | long polling |

Инфраструктура: PostgreSQL `localhost:5437`, Redis `localhost:6381` (`docker compose`).

## Требования

- Node.js 22+
- Docker Desktop (Compose)
- Telegram Bot Token
- Для Mini App внутри Telegram: публичный HTTPS (`MINI_APP_URL`) через ngrok/cloudflared

## Переменные окружения

Скопируйте [`.env.example`](./.env.example) в `.env` и заполните значения. Секреты в git не попадают.

| Переменная | Где используется | Назначение |
|---|---|---|
| `BOT_TOKEN` | bot, backend | Токен бота, HMAC `initData`, Stars invoice/refund |
| `MINI_APP_URL` | bot | HTTPS URL Mini App для кнопки и Menu Button |
| `BACKEND_URL` | bot | Базовый URL backend |
| `INTERNAL_API_TOKEN` | bot, backend | Защита `/v1/internal/stars/*` |
| `BACKEND_TIMEOUT_MS` | bot | Таймаут запросов бота к backend |
| `BACKEND_PORT` | backend | Порт API, по умолчанию `3000` |
| `CORS_ORIGIN` | backend | Разрешённые origin Mini App и Admin |
| `DATABASE_URL` | backend | PostgreSQL |
| `REDIS_URL` | backend | Redis / BullMQ для `stars_payment_reconcile` |
| `AUTH_INITDATA_MAX_AGE_SEC` | backend | Срок жизни `initData` |
| `SESSION_TTL_SEC` | backend | Срок пользовательской сессии |
| `STARS_ORDER_TTL_SEC` | backend | Срок неоплаченного Stars-заказа |
| `STARS_RECONCILE_ENABLED` | backend | `1` включает worker сверки, `0` выключает |
| `STARS_RECONCILE_INTERVAL_MS` | backend | Интервал сверки |
| `STARS_REFUND_TOKEN` | backend | Заголовок `X-Stars-Refund-Token` для внутреннего refund |
| `ADMIN_TOTP_KEY` | backend | Ключ шифрования TOTP-секретов |
| `ADMIN_CHALLENGE_SECRET` | backend | Подпись challenge логина Super Admin / Finance |
| `ADMIN_SEED_PASSWORD` | backend | Пароль seed-админов при `npm run db:migrate` |
| `ADMIN_IDLE_TIMEOUT_SEC` | backend | Idle timeout админ-сессии |
| `ADMIN_SESSION_TTL_SEC` | backend | TTL админ-сессии |
| `ADMIN_TELEGRAM_IDS` | backend | Telegram ID через запятую, которым видна админка в Mini App |
| `VITE_API_URL` | mini-app | Базовый путь API, обычно `/v1` |

## Запуск

```bash
cp .env.example .env
# заполните BOT_TOKEN и секреты

npm install
npm run infra:up
npm run db:migrate

npm run dev:backend
npm run dev:mini-app
npm run dev:admin
npm run dev:bot
```

Проверка API: `GET http://localhost:3000/v1/health`.

Mini App в браузере без Telegram `initData` остаётся в demo-режиме TON/игр/Gifts. SPARK читается только после серверной сессии.

Для живой оплаты Stars:

1. Поднимите HTTPS-туннель на Mini App (`5173`) и пропишите URL в `MINI_APP_URL`.
2. Перезапустите бота.
3. Откройте бота в Telegram, Mini App → SPARK → пакет → `openInvoice`.
4. SPK начисляются только после `successful_payment`. Закрытие окна оплаты баланс не меняет.

Админка в Mini App: откройте приложение из Telegram аккаунтом с ID из `ADMIN_TELEGRAM_IDS` → Профиль → Админ-панель → логин/пароль (и TOTP для Super Admin / Finance). Desktop по-прежнему на http://localhost:5175.

Seed-админы (пароль = `ADMIN_SEED_PASSWORD`):

| Email | Роль | 2FA |
|---|---|---|
| `superadmin@digital-playground.local` | Super Admin | TOTP |
| `finance@digital-playground.local` | Finance | TOTP |
| `finance2@digital-playground.local` | Finance | TOTP |
| `moderator@digital-playground.local` | Moderator | нет |
| `support@digital-playground.local` | Support | нет |

Подробности по разделам админки: [`docs/ADMIN.md`](./docs/ADMIN.md).

## Тесты

Нужны запущенные Postgres/Redis и заполненный `.env`.

```bash
npm test
```

Покрытие:

- HMAC `initData`
- покупка косметики: гонка, идемпотентность, нехватка баланса
- Stars: успех, отмена, повтор webhook, неверная сумма, неизвестный заказ, два charge на один заказ, оплата после expiry/cancel, refund один раз, ошибка БД после оплаты
- Admin RBAC `401/403`
- сквозные сценарии ТЗ А–Д по HTTP

Живая проверка текущего backend (создаёт реальный Stars invoice через Telegram API):

```bash
npm run test:e2e:live
```

Отчёт приёмки: [`docs/E2E_ACCEPTANCE.md`](./docs/E2E_ACCEPTANCE.md).

## Известные ограничения

- Игры Rocket / Duel / Ball, TON-кошелёк и Gift Marketplace в Mini App остаются frontend-demo; состояние сохраняется в `localStorage` браузера/WebView.
- Admin-разделы игр, TON и Gifts читают seed/read-model. Победителя назначить нельзя, Stars-заказ нельзя вручную перевести в `paid`.
- Покупка SPK за TON запрещена. SPARK тратится только на косметику.
- WebSocket игровых раундов, реальный TON Connect / testnet и custody Gifts ещё не перенесены на backend.
- Политика refund при уже потраченных SPK: `requires_review`, баланс в минус не уходит.
- Финальные тарифы пакетов, полный каталог, лимиты admin credit и состав админов — TBD, сейчас seed + settings.
- Живое нажатие Pay в Telegram требует запущенного бота и HTTPS Mini App.

## Полезные команды

```bash
npm run infra:up
npm run db:migrate
npm test
npm run build
```
