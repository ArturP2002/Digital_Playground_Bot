# Digital Playground (`Gaming & Gifts`)

Telegram Mini App с играми, Gift Marketplace, кошельком TON, внутренней валютой SPARK (покупка только за Telegram Stars) и админ-панелью: вход из Mini App по Telegram ID, плюс desktop на `5175`.

Карта архитектуры, экранов и API: [`PROJECT_MAP.md`](./PROJECT_MAP.md). Production-контур, бэкапы и mainnet gate: [`docs/DEPLOY.md`](./docs/DEPLOY.md).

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
| `BOT_USERNAME` | backend | Username бота без `@` для `t.me`-ссылки приватной дуэли |
| `MINI_APP_URL` | bot | HTTPS URL Mini App для кнопки и Menu Button |
| `BACKEND_URL` | bot | Базовый URL backend |
| `INTERNAL_API_TOKEN` | bot, backend | Защита `/v1/internal/stars/*` |
| `BACKEND_TIMEOUT_MS` | bot | Таймаут запросов бота к backend |
| `BACKEND_PORT` | backend | Порт API, по умолчанию `3000` |
| `CORS_ORIGIN` | backend | Allowlist origin Mini App и Admin. Обязателен при любом запуске |
| `SEED_DEMO` | backend | `1` включает demo-seed админки только в local/dev (`NODE_ENV` пустой, `development` или `test`) |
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
| `TON_NETWORK` | backend | `testnet` или `mainnet`; mainnet стартует только при `MAINNET_GATE=open`, `MAINNET_LEGAL_APPROVED=1` и `MAINNET_CUSTODY_VERIFIED=1` |
| `LEDGER_RECONCILE_ENABLED` | backend | `1` включает `ledger_daily_reconcile`; в local по умолчанию выключен |
| `METRICS_TOKEN` | backend | Если задан, `GET /v1/metrics` требует `X-Metrics-Token` |
| `THROTTLE_LIMIT` | backend | Лимит запросов в минуту, по умолчанию `120` |
| `TRUST_PROXY` | backend | число hop reverse proxy; в production Compose `2` (Caddy + nginx) |
| `REDIS_PASSWORD` | backend, Redis | пароль Redis в staging/production |
| `TON_API_URL` | backend | Toncenter API v2 |
| `TON_API_KEY` | backend | Ключ Toncenter, если требуется |
| `TON_DEPOSIT_ADDRESS` | backend | Адрес приёма депозитов |
| `TON_HOT_WALLET_MNEMONIC` | backend | Мнемоника hot wallet для подписи вывода; только на сервере |
| `TON_WORKERS_ENABLED` | backend | `1` включает `ton_deposit_scan` и `ton_withdraw_confirm` |
| `TON_SCAN_INTERVAL_MS` | backend | Интервал индексатора и подтверждения выводов |
| `TON_SCAN_MAX_PAGES` | backend | Обычное окно индексатора при известном курсоре (по 50 tx). Если курсор не найден, скан продолжается до `TON_SCAN_HISTORICAL_MAX_PAGES` |
| `TON_SCAN_HISTORICAL_MAX_PAGES` | backend | Потолок одного tick исторической сверки; незакрытая дыра остаётся gap и дочитывается следующими tick |
| `TON_WITHDRAW_STALE_MS` | backend | Таймаут ручной сверки зависшего вывода без повторной отправки |
| `GAME_WORKERS_ENABLED` | backend | `0` выключает tick Ракеты и Шара; по умолчанию включён |
| `GAME_TICK_INTERVAL_MS` | backend | Интервал серверного tick Ракеты/Шара, по умолчанию `100` |
| `GIFT_WORKERS_ENABLED` | backend | `0` выключает worker депозитов, выводов, expiry офферов и закрытия аукционов |
| `GIFT_BUSINESS_CONNECTION_ID` | backend | Business connection кастодиана для `getBusinessAccountGifts` / `transferGift` |
| `GIFT_CUSTODIAN_USERNAME` | backend | Username кастодиана для инструкции депозита |
| `GIFT_CUSTODIAN_TELEGRAM_ID` | backend | Telegram ID кастодиана |
| `GIFT_TRANSFER_STARS_ENABLED` | backend | `1` разрешает платную передачу Stars; иначе вывод уходит в `MANUAL_REVIEW` |
| `GIFT_WORKERS_INTERVAL_MS` | backend | Интервал gift worker, по умолчанию `15000` |
| `DUEL_WORKERS_ENABLED` | backend | `0` выключает таймауты Дуэли; по умолчанию включён |
| `DUEL_TIMEOUT_INTERVAL_MS` | backend | Интервал проверки таймаутов Дуэли, по умолчанию `2000` |
| `NOTIFICATION_WORKERS_ENABLED` | backend | `0` выключает worker исходящих DM; по умолчанию включён |
| `NOTIFICATION_OUTBOX_INTERVAL_MS` | backend | Интервал `notification_outbox`, по умолчанию `5000` |
| `LEDGER_RECONCILE_INTERVAL_MS` | backend | Интервал `ledger_daily_reconcile`, по умолчанию сутки |

## Запуск

```bash
cp .env.example .env
# заполните BOT_TOKEN и секреты

npm install
npm run infra:up
npm run db:migrate
# опционально для локальной админки: фейковые раунды, TON и Gifts
# npm run db:seed-demo

npm run dev:backend
npm run dev:mini-app
npm run dev:admin
npm run dev:bot
```

Проверка API: `GET http://localhost:3000/v1/health`. Готовность: `GET /v1/health/ready`.

Mini App в браузере без Telegram `initData` остаётся в demo-режиме TON/игр/Gifts. После серверной сессии кошелёк `38–42`, шапка, Дуэль, Ракета, Шар и Gift Marketplace `29–37` читают только сервер. SPARK читается только после серверной сессии.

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
- серверная математика Дуэли, Ракеты и Шара (bigint nanotons, комиссия 4%)
- системный seed без фейковых TON-операций; CORS без отражения Origin
- TON ledger: нулевой баланс, идемпотентный депозит, зачисление только индексатором (включая поздний платёж после expiry), резерв/вывод, атомарная отправка и разблокировка при ошибке подписи
- живая Дуэль: два пользователя, self-duel, commit-reveal, приватный invite, возврат при отмене, WebSocket auth
- живые Ракета и Шар: серверный cashout и пропорциональная выплата, полный возврат при 0 фиксаций, jackpot carry без повторной комиссии, persist jackpot
- Gifts: unique ID без стака, запрет параллельной продажи и вывода, покупка/оффер/аукцион через ledger, `MANUAL_REVIEW` если custody/transfer недоступны
- уведомления: серверный список, outbox DM, retry и остановка при блокировке бота
- production ops: сверка ledger, health/ready/metrics, параллельные ставки и выводы, recovery после рестарта соединения, закрытый mainnet gate

Живая проверка текущего backend (создаёт реальный Stars invoice через Telegram API):

```bash
npm run test:e2e:live
```

Отчёт приёмки: [`docs/E2E_ACCEPTANCE.md`](./docs/E2E_ACCEPTANCE.md).

## Известные ограничения

- Дуэль, Ракета, Шар и Gift Marketplace в Telegram после входа идут через сервер. Локальный браузер без `initData` оставляет игры и Gifts в demo, включая локального соперника Дуэли и demo-ботов Ракеты/Шара. Demo-Gifts сохраняются в `localStorage`.
- TON-кошелёк в Telegram после входа читает серверный ledger. Локальный браузер без `initData` остаётся demo. Зачисление депозита делает только индексатор; поздний платёж по той же memo может зачислиться после `expired`.
- Admin Finance читает живые депозиты/выводы. Games показывает живые дуэли, Ракету и Шар. Gifts читает живой custody, demo-строки только если живых подарков ещё нет. Demo-seed (`npm run db:seed-demo` или `SEED_DEMO=1`) только для local/dev; migrate на чистой БД фейковые финансовые операции не создаёт. Победителя назначить нельзя, Stars-заказ нельзя вручную перевести в `paid`, gift transfer нельзя имитировать как успешный.
- Каноническая математика игр живёт в backend (`apps/backend/src/games/math`). Mini App считает только demo и оценку выплаты.
- Покупка SPK за TON запрещена. SPARK тратится только на косметику.
- Для testnet задайте `TON_DEPOSIT_ADDRESS` и `TON_HOT_WALLET_MNEMONIC`. Mainnet и реальные ставки закрыты, пока нет `MAINNET_GATE=open`, `MAINNET_LEGAL_APPROVED=1` и `MAINNET_CUSTODY_VERIFIED=1`. Правовой режим и KYC/AML этим не закрываются.
- Автоматический Telegram transfer unique gifts недоступен текущему боту: `can_connect_to_business=false`. Пока нет `GIFT_BUSINESS_CONNECTION_ID`, депозит и вывод уходят в `MANUAL_REVIEW`. Spike: [`docs/GIFTS_SPIKE.md`](./docs/GIFTS_SPIKE.md). Для шаринга приватной дуэли задайте `BOT_USERNAME`.
- Политика refund при уже потраченных SPK: `requires_review`, баланс в минус не уходит.
- Финальные тарифы пакетов, полный каталог, лимиты admin credit и состав админов — TBD, сейчас seed + settings.
- Живое нажатие Pay в Telegram требует запущенного бота и HTTPS Mini App.
- После Telegram-сессии центр уведомлений Mini App читает `GET /v1/notifications`. Исходящие DM уходят через outbox; `chat not found` повторяется, а при реальной блокировке бота повторные отправки останавливаются.

## Полезные команды

```bash
npm run infra:up
npm run db:migrate
npm run db:seed-demo
npm test
npm run test:load
npm run ops:reconcile
npm run ops:recovery-drill
npm run build
```
