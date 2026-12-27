# API SPARK, Stars, TON, Дуэль, Ракета, Шар, Gifts и Admin

Базовый префикс: `/v1`. Успех: `{ data, meta, request_id }`. Ошибка: `{ error: { code, message, details }, request_id }`.

Пользовательская сессия: `Authorization: Bearer <token>` после `POST /v1/auth/telegram` с полем `initData`.

Финансовые `POST` требуют `Idempotency-Key`.

Полный перечень маршрутов: [`PROJECT_MAP.md`](../PROJECT_MAP.md) §5. Ограничения Telegram custody: [`GIFTS_SPIKE.md`](./GIFTS_SPIKE.md). Деплой, бэкапы и mainnet gate: [`DEPLOY.md`](./DEPLOY.md).

Служебные маршруты: `GET /v1/health`, `GET /v1/health/live`, `GET /v1/health/ready`, `GET /v1/metrics`.

## Пользователь

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/v1/auth/telegram` | HMAC `initData`, сессия |
| GET | `/v1/me` | Профиль, `spk_balance` и TON `available`/`locked` |
| GET | `/v1/profile/stats` | Личная статистика по серверным `round_settlements` |
| GET | `/v1/profile/history` | Сводная история игр текущего пользователя |
| GET | `/v1/profile/leaderboard` | Таблица лидеров, query `period=day|week|month|all` |
| GET | `/v1/wallet/balances` | Баланс TON/SPK, адрес депозита, лимиты |
| PUT | `/v1/wallet/ton-connect` | Сохранить адрес TON Connect |
| DELETE | `/v1/wallet/ton-connect` | Отвязать адрес |
| POST | `/v1/wallet/deposits` | Deposit intent с memo; зачисление только индексатором |
| GET | `/v1/wallet/deposits/{id}` | Статус заявки на пополнение |
| POST | `/v1/wallet/withdrawals` | Резерв и заявка на вывод |
| GET | `/v1/wallet/withdrawals/{id}` | Статус вывода |
| GET | `/v1/wallet/operations` | История операций, курсор |
| GET | `/v1/notifications` | Серверные уведомления текущего пользователя, курсор и `unread_count` |
| GET | `/v1/notifications/{id}` | Карточка уведомления |
| POST | `/v1/notifications/{id}/read` | Отметить уведомление прочитанным |
| POST | `/v1/notifications/read-all` | Отметить все уведомления прочитанными |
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
| GET | `/v1/duels` | Публичные открытые комнаты Дуэли |
| GET | `/v1/duels/mine` | Активные дуэли текущего игрока |
| GET | `/v1/duels/history` | История завершённых дуэлей |
| GET | `/v1/duels/invite/{token}` | Предпросмотр приватной комнаты по token или `start_param` |
| GET | `/v1/duels/{id}` | Снимок комнаты |
| POST | `/v1/duels` | Создать комнату и зарезервировать ставку. Нужен `Idempotency-Key` |
| POST | `/v1/duels/{id}/join` | Войти со своей ставкой. Для private нужен `invitation_token`. Нужен `Idempotency-Key` |
| POST | `/v1/duels/{id}/confirm` | Подтвердить параметры. Нужен `Idempotency-Key` |
| POST | `/v1/duels/{id}/cancel` | Отмена до `LOCKED` с возвратом без комиссии. Нужен `Idempotency-Key` |
| GET | `/v1/games/rocket/rounds/current` | Текущий общий раунд Ракеты |
| GET | `/v1/games/rocket/rounds/{id}` | Снимок раунда Ракеты |
| GET | `/v1/games/rocket/history` | История Ракеты |
| POST | `/v1/games/rocket/rounds/{id}/stakes` | Ставка. Нужен `Idempotency-Key` |
| POST | `/v1/games/rocket/rounds/{id}/stakes/cancel` | Отмена до `LOCKED`. Нужен `Idempotency-Key` |
| POST | `/v1/games/rocket/rounds/{id}/cashout` | Однократная фиксация. Нужен `Idempotency-Key` |
| GET | `/v1/games/ball/rounds/current` | Текущий раунд Шара и jackpot |
| GET | `/v1/games/ball/rounds/{id}` | Снимок раунда Шара |
| GET | `/v1/games/ball/history` | История Шара |
| POST | `/v1/games/ball/rounds/{id}/stakes` | Ставка на сектора. Нужен `Idempotency-Key` |
| POST | `/v1/games/ball/rounds/{id}/stakes/cancel` | Отмена до `LOCKED`; jackpot сохраняется. Нужен `Idempotency-Key` |
| GET | `/v1/rounds/{id}/fairness` | Commit-reveal: hash до фиксации, seed после settle. Для Ракеты crash скрыт до settle; сектор Шара раскрывается на `RUNNING`. Отменённый раунд seed не раскрывает |
| WS | `/v1/realtime` | Auth токеном сессии, затем `subscribe` на `user:{id}`, `duel:{roomId}`, `game:rocket:{id}`, `game:ball:{id}`, `game:rocket:current`, `game:ball:current` или `auction:{id}`. При разрыве — reconnect и REST-снимок |
| GET | `/v1/gifts/custody` | Доступность кастодиана, инструкция депозита, нужен ли `MANUAL_REVIEW` |
| GET | `/v1/gifts` | Каталог лотов `LISTED`/`AUCTION`, курсор. Свободный чужой инвентарь не отдаётся |
| GET | `/v1/gifts/inventory` | Инвентарь текущего пользователя, unique ID без стака |
| GET | `/v1/gifts/market` | Снимок маркета: gifts, listings, offers, swaps, auctions, custody |
| GET | `/v1/gifts/{id}` | Карточка Gift без `owned_gift_id` |
| POST | `/v1/gifts/deposits` | Intent депозита по `telegram_unique_id`. Без business custody или без совпадения отправителя — `manual_review`. Нужен `Idempotency-Key` |
| GET | `/v1/gifts/deposits/{id}` | Статус депозита Gift |
| POST | `/v1/gifts/deposits/{id}/cancel` | Отмена `pending`/`manual_review` депозита. Нужен `Idempotency-Key` |
| POST | `/v1/gifts/{id}/withdrawals` | Блокировка Gift и заявка на вывод. Неуспешный transfer — `manual_review`. Нужен `Idempotency-Key` |
| GET | `/v1/gifts/withdrawals` | Заявки на вывод текущего пользователя |
| GET | `/v1/gifts/withdrawals/{id}` | Статус вывода Gift |
| POST | `/v1/gifts/withdrawals/{id}/cancel` | Отмена вывода, если Telegram transfer ещё не запускался. Нужен `Idempotency-Key` |
| GET | `/v1/market/listings` | Активные лоты |
| POST | `/v1/market/listings` | Выставить Gift. Нужен `Idempotency-Key` |
| POST | `/v1/market/listings/{id}/buy` | Купить лот: резерв TON в `Marketplace.escrow`, смена владельца. Нужен `Idempotency-Key` |
| POST | `/v1/market/listings/{id}/cancel` | Снять лот. Нужен `Idempotency-Key` |
| POST | `/v1/market/offers` | Оффер с резервом TON и TTL. Нужен `Idempotency-Key` |
| POST | `/v1/market/offers/{id}/accept` | Принять оффер. Нужен `Idempotency-Key` |
| POST | `/v1/market/offers/{id}/decline` | Отклонить оффер и освободить резерв. Нужен `Idempotency-Key` |
| POST | `/v1/market/swaps` | Предложить обмен двух unique gifts. Нужен `Idempotency-Key` |
| POST | `/v1/market/swaps/{id}/accept` | Принять обмен. Нужен `Idempotency-Key` |
| POST | `/v1/market/swaps/{id}/decline` | Отклонить обмен. Нужен `Idempotency-Key` |
| POST | `/v1/market/auctions` | Создать аукцион. Нужен `Idempotency-Key` |
| POST | `/v1/market/auctions/{id}/bids` | Ставка с резервом TON. Нужен `Idempotency-Key` |

Открытие invoice и callback Mini App баланс не меняют. Ставки Дуэли, Ракеты, Шара и сделки Gifts списываются только сервером. Параллельная продажа и вывод одного Gift блокируются `gift_locks`. Комиссии `marketplace_fee_bps` / `auction_fee_bps` пока `0` (TBD). После набора минимума раунд переходит в `LOCKED`, ставки закрываются. Таймаут набора отменяет раунд только если состав всё ещё ниже минимума. Crash Ракеты и `ROCKET_TICK` не сообщают момент остановки до расчёта. `GET /v1/games/ball/rounds/current` во время `LOCKED`/`RUNNING` показывает jackpot раунда, а не обнулённый `Jackpot.escrow`. Общие WS-события несут `round_id`; снимок раунда клиент читает через REST.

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

Ключевые операции: `/v1/admin/spk/adjustments`, `/v1/admin/spk/packages`, `/v1/admin/cosmetics`, `/v1/admin/stars/orders/{id}/refund`, `/v1/admin/finance/ton/unmatched`, `/v1/admin/audit`.

Расследование: `/v1/admin/games/rounds/{id}` (ставки, settle, ledger), `/v1/admin/finance/ton/operations/{id}`, `/v1/admin/gifts/{id}` (custody events), `/v1/admin/ops/errors` (outbox, Stars, TON/Gifts review, расхождения `ledger_daily_reconcile`). Победителя назначить и gift transfer имитировать нельзя.

Несопоставленные входящие TON: `GET /v1/admin/finance/ton/unmatched`. Ручное зачисление — `POST /v1/admin/finance/ton/unmatched/{id}/credit`, пометка к возврату — `POST /v1/admin/finance/ton/unmatched/{id}/refund-mark`. Оба POST требуют `finance.write` и `Idempotency-Key`. Bounced-перевод зачислять нельзя. Повтор по тому же memo автоматически не кредитуется.
