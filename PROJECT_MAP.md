# Digital Playground (`Gaming & Gifts`) — Карта проекта

> Единый справочник по архитектуре, бизнес-логике, дизайн-системе, 63 экранам, API-контрактам и открытым вопросам. Заменяет повторное чтение исходных PDF-спецификаций при разработке.
>
> **Версия ТЗ:** 1.0 (10.12.2026)

---

## 1. Навигация по документам, ассетам и репозиторию

### Исходные спецификации
- **Backend ТЗ:** [`Gaming_Gifts_Backend_TZ_v1.pdf`](./Gaming_Gifts_Backend_TZ_v1.pdf) — архитектура, денежная модель, игровая математика, TON, Telegram Gifts, SPARK/Stars, БД, API/WS, безопасность, этапы A–F.
- **Design ТЗ:** [`Gaming_Gifts_Design_TZ_Digital_Playground_v1.pdf`](./Gaming_Gifts_Design_TZ_Digital_Playground_v1.pdf) — визуальная система, токены, UI Kit, полная карта 63 экранов, адаптив, критерии приёмки.
- **Утверждённые визуальные референсы (17 PNG):** [`Gaming_Gifts_Approved_Design_References/`](./Gaming_Gifts_Approved_Design_References/)

### Структура монорепозитория
- [`README.md`](./README.md) — запуск Compose/backend/бота/Mini App/Admin, список env без секретов, тесты и известные ограничения.
- [`docs/API.md`](./docs/API.md) — маршруты SPARK/Stars/TON/Gifts/Admin. [`docs/ADMIN.md`](./docs/ADMIN.md) — роли и разделы админки. [`docs/E2E_ACCEPTANCE.md`](./docs/E2E_ACCEPTANCE.md) — результаты сценариев А–Д и live-приёмки. [`docs/GIFTS_SPIKE.md`](./docs/GIFTS_SPIKE.md) — проверка Telegram Gifts API и ограничения custody. [`docs/GIFTS_MANUAL_REVIEW.md`](./docs/GIFTS_MANUAL_REVIEW.md) — операционная схема ручного ввода/вывода unique gifts. [`docs/DEPLOY.md`](./docs/DEPLOY.md) — CI, HTTPS-контур, бэкапы, recovery и mainnet gate.
- `apps/mini-app` — Telegram Mini App (Vite + React + TypeScript + Tailwind CSS + Telegram WebApp SDK). После серверной сессии кошелёк TON (`38–42`), шапка, Дуэль (`13–20`), Ракета (`6–12`), Игра с шаром (`21–28`), Gift Marketplace (`29–37`) и центр уведомлений (`3–4`) читают backend; локальный браузер без `initData` оставляет demo-кошелёк, demo-игры, demo-Gifts и demo-уведомления. SPARK (`43–48`) читает только серверный API. `start_param` вида `duel_…` открывает ту же приватную комнату; `n_wallet` / `n_gifts` / `n_rocket` / `n_duel` / `n_ball` / `n_spark` / `n_profile` открывают соответствующий раздел. История, статистика, рейтинг, достижения и уведомления Mini App после сессии читают серверные исходы игр, кошелька, Stars и Gifts.
- `apps/bot` — Telegram-бот (`grammY`, TypeScript): `/start`, запуск Mini App (fullscreen), Menu Button, `pre_checkout_query`, `successful_payment`, `/paysupport`. `/start duel_…` открывает Mini App с приглашением в Дуэль. `/start n_…` и outbox DM открывают нужный раздел Mini App. Исходящие уведомления уходят worker-ом `notification_outbox`.
- `apps/backend` — серверная платформа (NestJS, TypeScript, Drizzle ORM, PostgreSQL, Redis). Реализованы `POST /v1/auth/telegram` (HMAC `initData`), сессии, `GET /v1/me` (SPK + TON), SPK wallet/ledger, TON ledger на `bigint` nanotons, wallet API, testnet deposit intent + индексатор, вывод с резервом и подписью вне публичного API, каталог пакетов и косметики, покупка улучшений и equipment, Stars-заказы/`XTR` invoice, идемпотентное начисление, refund и `stars_payment_reconcile`. Живая Дуэль: комнаты, ставки TON, commit-reveal, WebSocket `/v1/realtime`, таймауты. Живые Ракета и Шар: общие раунды, TON-ставки, cashout, jackpot `Jackpot.escrow`, commit-reveal, WS. Уведомления: `GET/POST /v1/notifications`, таблица `notifications` и outbox DM через Telegram Bot API. Admin API: `/v1/admin/*` с RBAC, серверными сессиями и TOTP. Finance читает живые `deposits`/`withdrawals` и реестр несопоставленных входящих TON; Games — живые дуэли, Ракету и Шар. TON Connect manifest в production/staging собирается только из боевого HTTPS `PUBLIC_ORIGIN`. Backend до отдельного решения работает одной репликой: WS без Redis Pub/Sub. Расследование: раунд, связанные проводки, статусы gift и ошибки workers; demo-строки `admin_game_rounds` / `admin_gift_items` открываются тем же click-through. Custody Gifts: инвентарь по `telegram_unique_id`, депозит/вывод, marketplace через `Marketplace.escrow`. Без business connection кастодиана депозит и вывод уходят в `MANUAL_REVIEW`; автозачисление требует совпадения `sender_user` с автором заявки. Системный seed отделён от demo (`SEED_DEMO` / `npm run db:seed-demo`, только local/dev). `CORS_ORIGIN` обязателен при любом запуске. Каноническая математика Дуэли, Ракеты и Шара — серверный модуль `src/games/math` на `bigint` nanotons. Автотесты: `npm test`. CI на PR: GitHub Actions. Local Compose: `docker compose up -d` (Postgres `localhost:5437`, Redis `localhost:6381`). Production-контур: `docker-compose.prod.yml` + Caddy HTTPS, Postgres/Redis без публикации портов, Redis с паролем, `TRUST_PROXY=2`. Mini App разрешено встраивать только с origin Telegram Web. `TON_NETWORK=mainnet` стартует только после `MAINNET_GATE=open`, `MAINNET_LEGAL_APPROVED=1` и `MAINNET_CUSTODY_VERIFIED=1`.
- `apps/admin` — Admin Panel (Vite + React + TypeScript + Tailwind). Основной вход: Mini App, пункт «Админ-панель» в Профиле только для Telegram ID из `ADMIN_TELEGRAM_IDS`; дальше тот же логин/пароль и TOTP. Desktop на порту `5175` сохранён. Разделы `56–63` плюс Stars/каталог/аудит/настройки. Finance читает живой TON ledger и несопоставленные входящие переводы; Games показывает живые дуэли, Ракету и Шар; Gifts читает живой custody inventory, demo-строки только если живых подарков ещё нет. Клик по раунду, TON-операции или gift открывает связанные проводки и статусы. Сводка показывает ошибки outbox/workers, заявки `requires_review` и расхождения ledger reconcile. Победителя назначить нельзя, Stars нельзя вручную перевести в `paid`. Успешный transfer Gift админка не имитирует.

### Приоритет источников истины при конфликте
1. Официальные технические ограничения (Telegram / TON API)
2. Математические и финансовые инварианты
3. Утверждённые бизнес-правила
4. Визуальный макет (PNG-референсы — эталон стиля, **не** источник расчёта комиссий, цен или текстов)

### Маркеры статуса решений
| Маркер | Состав |
|---|---|
| **УТВЕРЖДЕНО** | 3 игры (`Ракета`, `Дуэль`, `Игра с шаром`); P2P-модель; игровая комиссия `4%`; `TON` для ставок; `Stars → SPARK` для косметики; 6 секторов; накопительный банк; публичные/приватные дуэли; платформенное хранение Gifts. |
| **ПРОЕКТНОЕ РЕШЕНИЕ** | TypeScript/NestJS, PostgreSQL, Redis/BullMQ, WebSocket; двойная бухгалтерская запись; проверяемая случайность (commit-reveal); серверный расчёт. |
| **ТРЕБУЕТ СОГЛАСОВАНИЯ (TBD)** | Мин. ставки и лимиты, длительность игр и таймаутов, комиссии маркетплейса и аукционов, процедура вывода Gifts и оплата Stars, тарифы SPK, правила закрытия накопленного jackpot. |
| **НЕ ДЕМОНСТРИРУЕТСЯ КАК ГОТОВОЕ** | Подтверждённая совместимость всех сценариев Telegram Gifts, безопасность хранения реальных активов, юридическое разрешение на запуск ставок. |

---

## 2. Бизнес-правила, денежная модель и математика

Все финансово значимые действия выполняются и проверяются **только на сервере**; frontend не считается доверенной стороной.

### 2.1 Валюты и двойная бухгалтерская запись (Ledger)
- **`TON`**: хранится в целочисленных `nanotons` (`1 TON = 1 000 000 000 nanotons`), без `float`.
- **`SPARK (SPK)`**: целые единицы с фиксированной точностью. Покупается **только за Telegram Stars (`XTR`)**. Тратится только на нефинансовую косметику (рамки, эффекты, значки, оформление профиля). **Запрещено**: использовать как ставку, выводить, конвертировать в TON/Gifts, покупать за TON.
- **Счета Ledger:**
  - `User.available` / `User.locked` — доступные и зарезервированные TON пользователя.
  - `Round.escrow` / `Jackpot.escrow` — банк раунда и переносимый банк «Игры с шаром».
  - `Marketplace.escrow` — резерв под покупку, оффер или аукцион.
  - `Platform.fee` / `Platform.treasury` — комиссионный доход (отдельно от клиентских обязательств).
  - `Network.fees` / `Pending.external` — сетевые комиссии и внешние расчёты.
  - `SPK.user` / `SPK.liability` — баланс внутренней валюты.
- **Инварианты:**
  - Для каждой проводки `Σ дебет = Σ кредит` в одной валюте; один `ledger transaction` с уникальным `external/business reference`.
  - Доступный баланс `≥ 0`. Резервирование выполняется в транзакции (`FOR UPDATE` / optimistic version).
  - Ставка/покупка/вывод: сначала резерв (`available → locked`), затем окончательное списание или освобождение.
  - Пополнение TON: от `1 TON`, через `deposit intent` (unique memo/invoice ID) + TON Connect + подтверждение серверным индексатором (callback клиента не доверенный).
  - Вывод TON: от `1 TON`, `Idempotency-Key`, риск-проверки, подпись транзакции вне публичного API.
- **Fee policy (хранить раздельно, фиксировать snapshot в каждой ставке/сделке):**
  - `game_fee_bps = 400` (`4%`, только с суммарных **новых** ставок завершённого раунда).
  - `marketplace_fee_bps` и `auction_fee_bps` на время разработки = `0` (TBD, не копия игровых `4%`). Snapshot комиссии пишется в сделку. `withdrawal_network_fee_policy = TBD`, `gift_transfer_stars_policy = TBD`.

### 2.2 Общий игровой движок
- **Жизненный цикл раунда:** `CREATED / OPEN` → `LOCKED` → `RUNNING` → `SETTLING` → `SETTLED` (или `CANCELLED / FAILED`).
- **Таймаут набора Ракеты/Шара:** отмена `wait_timeout` выполняется только если под блокировкой строки раунд всё ещё `OPEN`, дедлайн истёк и состав ниже минимума. Если минимум уже набран, раунд блокируется и стартует.
- **Честность (Commit-Reveal):** `hash(secret_seed, round_nonce, rules_version)` публикуется до `LOCKED`, раскрывается после `SETTLED`. Администратор **не может** вручную изменить исход завершённого раунда.
- Изменения правил применяются только к будущим раундам.
- Канонический расчёт Дуэли, Ракеты и Шара — серверный модуль `apps/backend/src/games/math` (`bigint` nanotons). Mini App может считать только demo и оценку выплаты.

### 2.3 Ракета (P2P без гарантированного множителя)
- Старт при достижении минимума участников (предложено `3`, настраивается).
- До `LOCKED` ставки формируют банк `B = Σ s_i`. После `LOCKED` изменять/добавлять ставки запрещено.
- Сервер генерирует `crash_time` заранее (commit-reveal) и транслирует общий коэффициент `m(t)`.
- Успешная фиксация (`cashout_received_before_crash`) даёт вес `w_i = s_i · m_i` (однократно, с `Idempotency-Key`).
- Призовой фонд: `P = B − floor(B · 0.04)`.
- Выплата каждому успешному игроку `i ∈ S`: `payout_i = floor(P · w_i / Σ_{j∈S} w_j)`. Остаток округления распределяется детерминированно без потерь. Неуспешным выплат нет.
- Если `S = ∅` (никто не успел зафиксироваться): проектное правило — отмена раунда и полный возврат ставок без комиссии (подтвердить в правилах).
- *Пример:* 4 ставки по 1 TON (`B = 4`), 3 фиксации на ×1.5, ×2, ×3 → `P = 3.84 TON`, веса `1.5 : 2 : 3` → выплаты `~0.886 / 1.182 / 1.772 TON` (а не `1.5 / 2 / 3 TON`).

### 2.4 Дуэль (PvP, 1 случайный исход)
- Публичные (видны в лобби) и приватные (по защищённому `invitation token`) комнаты.
- Ставки создателя `A > 0` и соперника `B > 0` могут отличаться; `self-duel` запрещён.
- Вероятности победы: `A / (A + B)` и `B / (A + B)` (unbiased серверный draw из `[0, A + B)`).
- Призовой фонд: `P = A + B − floor((A + B) · 0.04)`.
- Оба игрока подтверждают параметры до дедлайна → `LOCKED → RUNNING → SETTLED`. При таймауте/отмене до `LOCKED` — возврат обеих ставок без комиссии.
- *Пример:* `A = 2 TON`, `B = 1 TON` → банк `3 TON`, комиссия `0.12 TON`, выплата победителю `2.88 TON`, шансы `66.67% / 33.33%`.

### 2.5 Игра с шаром (6 секторов + накопительный Jackpot)
- 6 равновероятных секторов `{1..6}` (`p = 1/6` на каждый). Исход определяется сервером заранее; анимация колеса и шара строго соответствует исходу.
- Игрок может ставить на несколько секторов одновременно (до `LOCKED`).
- Новые ставки `B_t`, перенесённый фонд `J_{t-1}`:
  - Комиссия: `F_t = floor(0.04 · B_t)` (**на `J_{t-1}` комиссия повторно НЕ начисляется**).
  - Призовой фонд: `P_t = J_{t-1} + B_t − F_t`.
  - Если суммарная ставка на выпавший сектор `W > 0`: `payout_i = floor(P_t · stake_i / W)`, `J_t = 0`.
  - Если `W = 0`: выплат нет, `J_t = P_t` (переносится в `Jackpot.escrow`).
- При отмене текущего раунда возвращаются только новые ставки `B_t`; `J_{t-1}` сохраняется.
- *Пример:* Раунд 1: `10 TON` → фонд `9.60` (нет победителей). Раунд 2: `+5 TON` → `14.40` (нет победителей). Раунд 3: `+8 TON` → `22.08 TON` делится между победителями.

### 2.6 Telegram Gifts & Marketplace
- Платформа ведёт `custody inventory` только для реально контролируемых collectible Gifts. Каждый Gift учитывается по уникальному `telegram_unique_id` (не стакать одинаковые предметы как `x2`).
- Если автоматический transfer-in/out недоступен в Telegram API — используется адаптер с `MANUAL_REVIEW` (без имитации успеха). Spike 27.12.2026: текущий бот `can_connect_to_business=false`, business-методы недоступны; детали в [`docs/GIFTS_SPIKE.md`](./docs/GIFTS_SPIKE.md).
- Автозачисление депозита требует, чтобы `sender_user` подарка у кастодиана совпадал с Telegram ID владельца заявки. Blockchain Gift и скрытый отправитель создают заявку `MANUAL_REVIEW`, без автозачисления. Пользователь может отменить `pending`/`manual_review` депозит и вывод, если Telegram transfer ещё не запускался. `MANUAL_REVIEW` депозита истекает по TTL и больше не блокирует unique ID навсегда.
- Пользовательский API не отдаёт `owned_gift_id`. `GET /v1/gifts` показывает только `LISTED`/`AUCTION`, без чужого свободного инвентаря.
- Операции: **Депозит** (`Intent → обнаружение у кастодиана → ACTIVE`), **Вывод** (`проверка → LOCK → перевод → DONE`), **Фиксированная продажа** (`ACTIVE → LISTED → buyer reserve → TRANSFERRING → смена владельца + выплата`), **Оффер** (с expiry и TTL резерва TON), **Обмен** (два Gift + опциональная доплата TON, атомарная смена владельцев), **Аукцион** (резерв ставки, освобождение предыдущей лучшей, однократный finalize).
- На активный лот (`LISTED / AUCTION / SWAP`) накладывается `UNIQUE` блокировка — параллельные сделки и вывод запрещены.
- Плата Telegram в Stars (например, `25 Stars`) — не константа, а отдельная конфигурируемая статья.

---

## 3. Дизайн-система Digital Playground

### 3.1 Токены
| Токен | Значение | Назначение |
|---|---|---|
| `Background / canvas` | `#0B0F24` (блоки `#11132F` / `#151338`) | Основной фон |
| `Surface 1 / 2` | `#171B3E` / `#21204D` | Карточки, glassy-поверхности |
| `Purple primary` | `#7A4DFF` | Интерактивные акценты, активный таб |
| `Magenta secondary` | `#FF4DCE` | Дуэли, праздничные акценты |
| `Cyan action` | `#00D1FF` | TON, подключение, активные состояния |
| `Light blue` | `#AEE1FF` | Нейтральное свечение |
| `Text primary / muted` | `#F8F9FF` / `#ADB2D5` | Основной и вторичный текст |
| `Success / Danger` | Бирюзово-зелёный / розово-красный | Семантические статусы |
| `Gradient A` | `linear-gradient(120deg, #00D1FF, #7A4DFF, #FF4DCE)` | Primary CTA, ключевые акценты |
| `Gradient B` | `linear-gradient(120deg, #7024EB, #DE36EC)` | Вторичные неоновые акценты |
| `Radius` | Карточки `16–24 px`; кнопки pill `18–28 px` | Единая геометрия |
| `Borders` | `1 px` полупрозрачный фиолетовый или cyan | Контуры карточек |
| `Shadows / Glow` | 2 слоя: мягкий blur + узкое цветное свечение | Не засвечивать контент |
| `Typography` | `Manrope` / `Inter` (Cyrillic), `tabular-nums` для сумм | Заголовки `22–32`, секции `18–22`, текст `13–16`, подписи `11–13` |
| `Grid / Touch` | Сетка `4/8 px`, padding `16–20 px`, touch targets `≥ 44×44 px` | Мобильная эргономика |

### 3.2 Адаптивность и UI Kit
- **Mobile Mini App:** опорная ширина `390 × 844 CSS px`, обязательная проверка `320 / 360 / 430 px`, iOS/Android safe-area-insets, реальная вертикальная прокрутка, без горизонтального скролла.
- **Desktop Admin:** `1440 × 900` (минимум `1024 px`), ослабленный glow ради читаемости таблиц. В Mini App та же панель открывается на мобильной ширине: горизонтальная навигация и прокрутка таблиц.
- **Анимации:** `180–280 ms` для UI-переходов, поддержка `prefers-reduced-motion`, 60 fps.
- **Базовые компоненты UI Kit:** `PrimaryButton` (`h 48–56`, press `scale 0.98`, disabled `40%`), `SecondaryButton`, `GameCard`, `BalanceTile`, `SectorChip`, `GiftCard`, `PlayerAvatar` (`32–64 px` + SPK-рамка), `StatusBadge` (иконка + текст), `BottomTab` (5 вкладок: `Главная`, `Игры`, `Gifts`, `Баланс`, `Профиль`), `NotificationRow`, `Skeleton`, `Toast/Dialog`.
- **Реализовано в Mini App (этапы `0`–`0.7` + уведомления + SPARK):** `PrimaryButton`, `SecondaryButton`, `GlassCard`, `ScreenHeader`, `BalanceTile`, `TonBalancePill`, `SectorChip`, `GiftCard`, `PlayerAvatar` (SPK-рамка), `StatusBadge`, `BottomNav`, `NotificationRow`, `VisualAsset`, `CosmeticArt`, `CosmeticShopCard`, `CosmeticPreview`. Ещё не выделены как отдельные компоненты: `GameCard`, `Skeleton`, универсальный `Toast/Dialog`.

### 3.3 Жёсткие запреты (критичные правки к генеративным макетам)
1. **Никакого фальшивого Telegram status bar** в production — использовать нативный WebApp viewport и `safeArea` / `contentSafeArea`.
2. **Никаких «раунд 3 из 5» в Дуэли** — по утверждённым правилам ровно один случайный исход; шансы не равны `50/50` при неравных ставках.
3. **Никаких «SPK за TON»** — SPARK покупается исключительно за Telegram Stars (`XTR`).
4. **Никакого обещания «ставка × множитель = гарантированный выигрыш» в Ракете** — писать «коэффициент веса», «оценка выплаты (не окончательная)» и «итоговая выплата»; кнопка новой ставки отключена во время `RUNNING`.
5. **Шар в «Игре с шаром» движется по явной внешней круговой дорожке**, а не парит над колесом.
6. **Не стакать уникальные Gifts (`Golden Crown x2`)** — каждый экземпляр имеет отдельный `unique ID`.
7. **Не экспортировать экраны как плоские картинки** и не вводить вторую палитру/стиль для технических экранов.

---

## 4. Полная карта 63 экранов и привязка к PNG-референсам

| Раздел | Экраны (№№) | Утверждённые PNG-референсы (`Gaming_Gifts_Approved_Design_References/`) | Статус демо Mini App |
|---|---|---|---|
| **1. Главная и навигация** | `1` Главная, `2` Каталог игр, `3` Центр уведомлений, `4` Детали уведомления, `5` Поиск | `a_highly_detailed_glossy_neon_digital_playground.png` (Главная); `a_photorealistic_glossy_neon_mobile_app_ui_screens.png` (Игры) | `1`–`4` готовы; после Telegram-сессии центр читает все страницы `GET /v1/notifications` и серверный `unread_count`, ошибка загрузки показывается отдельно от пустого списка; локальный браузер без `initData` остаётся demo; `5` отложен |
| **2. Ракета** | `6` Лобби, `7` Ожидание, `8` Ставка принята, `9` Активный раунд, `10` Результат, `11` История, `12` Честность | `неоновая_игра_ракета_в_telegram.png`; `Rocket_collage_01_three_screens.png`; `Rocket_collage_02_two_screens.png` | В Telegram после сессии экраны `6–12` читают серверный раунд, cashout, WS и commit-reveal; локальный браузер без `initData` остаётся demo с ботами |
| **3. Дуэль** | `13` Лобби, `14` Создание, `15` Приватная комната, `16` Ожидание, `17` Подтверждение, `18` Игра, `19` Результат, `20` История / Fairness | `неоновая_дуэль_астронавтов_в_telegram.png`; `a_wide_high_contrast_neon_dark_purple_ui_design_c.png` | В Telegram после сессии экраны `13–20` читают серверные комнаты, ставки TON, WS и commit-reveal; локальный браузер без `initData` остаётся demo с локальным соперником |
| **4. Игра с шаром** | `21` Лобби, `22` Выбор секторов, `23` Сбор ставок, `24` Вращение, `25` Победа, `26` Никто не угадал (перенос jackpot), `27` История, `28` Fairness | `a_vibrant_high_detail_neon_ui_screen_in_the_same.png`; `игра_с_шаром_сбор_ставок.png`; `неоновая_игра_с_шаром_в_telegram.png` | В Telegram после сессии экраны `21–28` читают серверный раунд, jackpot и commit-reveal; анимация следует серверному сектору, шар по внешней дорожке. Локальный браузер без `initData` остаётся demo |
| **5–6. Gifts и Marketplace** | `29` Каталог, `30` Фильтры, `31` Карточка Gift, `32` Покупка, `33` Продажа, `34` Мои объявления, `35` Оффер / Обмен, `36` Аукционы, `37` Инвентарь | `неоновый_каталог_gift_marketplace.png` (каталог/покупка); `неоновая_галерея_gift_marketplace.png` (торги/аукционы/обмены) | В Telegram после сессии экраны `29–37` читают серверный inventory/market; депозит/вывод без business custody уходят в `MANUAL_REVIEW`, заявку можно отменить до Telegram transfer. Обмен предлагается с карточки чужого свободного Gift. Локальный браузер без `initData` остаётся demo. Комиссия маркетплейса TBD (`0` на время разработки) |
| **7. TON Кошелёк** | `38` Главный баланс, `39` Подключение TON Connect, `40` Пополнение, `41` Вывод, `42` История операций | `неоновый_ton_кошелёк_баланс_и_операции.png` | В Telegram после сессии экраны `38–42` читают серверный TON ledger и живой TON Connect; локальный браузер без `initData` остаётся в demo |
| **8. SPARK и Stars** | `43` SPARK home, `44` Пакеты (Stars XTR), `45` Подтверждение XTR invoice, `46` Магазин косметики, `47` Карточка предмета, `48` Мои предметы | `цифровая_витрина_spark_и_stars.png` | Mini App UI готово: вход с Главной и Профиля, `openInvoice`, статус заказа с сервера. Магазин — витрина с балансом SPK, редкостью и карточками без чёрной подложки; на карточке предмета есть примерка на профиле. Экипированные рамка, бейдж, аура, корона и крылья садятся по слоту аватара в шапке Главной и на карточке Профиля |
| **9. Профиль и рейтинг** | `49` Профиль, `50` Статистика, `51` История игр, `52` Достижения, `53` Рейтинг, `54` Профиль другого игрока, `55` Настройки | `неоновый_профиль_и_рейтинг_игроков.png` | `49`–`53`, `55` готовы; `51` после Telegram-сессии читает серверную историю Дуэли, Ракеты и Шара; `54` отложен |
| **10. Системные состояния** | Onboarding, Skeleton/Splash, Empty state, No internet/Retry, Maintenance, Insufficient TON, Pending transfer, Success/Failure, Unavailable Gift/round, Confirm/Cancel | `неоновые_служебные_экраны_digital_playground.png` | Частично (Splash + состояния кошелька/игр в демо-потоках) |
| **11. Telegram-бот и поддержка** | Нативные команды `/start`, кнопка «Открыть Gaming & Gifts», уведомления, форма/чат поддержки (ticket ID, вложения) | Нативный Telegram UI в едином tone of voice | Запуск Mini App, Stars checkout, `/paysupport`, `/start duel_…` и `/start n_…`. Исходящие DM идут через `notifications` + `notification_outbox` с retry и остановкой при блокировке бота. Полный support UI Mini App отложен |
| **12. Admin** | `56` Dashboard, `57` Users, `58` Games, `59` Finance, `60` Gifts, `61` SPARK, `62` Support, `63` Security | `неоновая_админ_панель_digital_playground.png` | Готово: UI в Mini App для разрешённых Telegram ID + desktop `apps/admin` на `5175` + `/v1/admin/*`. Finance читает живой TON ledger; Games — живые дуэли, Ракета и Шар; Gifts — живой custody. Клик открывает расследование раунда, проводок, gift-статусов и ошибок workers, включая demo-строки read-model. Нельзя назначить победителя, вручную поставить Stars `paid` или имитировать успешный gift transfer |

---

## 5. API-контракты, WebSocket и модель данных

### 5.1 REST API (`/v1/*`)
- **Формат ответа:** `{ data, meta, request_id }` или `{ error: { code, message, details }, request_id }`.
- **Идемпотентность:** заголовок `Idempotency-Key` обязателен для всех финансовых/активных `POST`.
- **Пагинация:** `cursor`, `limit`. Все timestamps в `UTC`.
- **Коды ошибок:** `INSUFFICIENT_FUNDS`, `INSUFFICIENT_SPK`, `SPK_BALANCE_LIMIT`, `ROUND_CLOSED`, `DUPLICATE_REQUEST`, `ITEM_LOCKED`, `ITEM_ALREADY_OWNED`, `PAYMENT_PENDING`, `INVALID_SIGNATURE`, `FORBIDDEN`, `RATE_LIMITED`.

| Метод | Endpoint | Назначение |
|---|---|---|
| `POST` | `/v1/auth/telegram` | Серверная HMAC-валидация `initData` (не `initDataUnsafe`), upsert пользователя, выдача Bearer-сессии. **Реализовано.** |
| `GET` | `/v1/me` | Профиль текущего пользователя, `spk_balance` и TON `available`/`locked` в nanotons-строках. Требует `Authorization: Bearer`. **Реализовано.** |
| `GET` | `/v1/spk/wallet` | Баланс SPK текущего пользователя. **Реализовано.** |
| `GET` | `/v1/spk/transactions` | История SPK: фильтр `type`, курсор `cursor`/`limit`. **Реализовано.** |
| `GET` | `/v1/spk/packages` | Опубликованные пакеты SPK (цены только с сервера). **Реализовано.** |
| `GET` | `/v1/cosmetics` | Каталог опубликованной косметики, фильтр `slot`, флаги `owned`/`equipped`. **Реализовано.** |
| `GET` | `/v1/cosmetics/{id}` | Карточка предмета. **Реализовано.** |
| `GET` | `/v1/cosmetics/my` | Инвентарь и текущая экипировка по слотам. **Реализовано.** |
| `POST` | `/v1/cosmetics/{id}/purchase` | Покупка за SPK в одной DB-транзакции. Обязателен `Idempotency-Key`. **Реализовано.** |
| `PUT` | `/v1/cosmetics/equipment/{slot}` | Применить (`item_id`) или снять (`item_id: null`) улучшение. **Реализовано.** |
| `GET` | `/v1/wallet/balances` | `TON` / `SPK` (`available` + `locked`). **Реализовано.** |
| `POST` | `/v1/wallet/deposits` | Создание `deposit intent` с уникальным memo. Зачисление только индексатором, в том числе если платёж пришёл после `expired`. Bounce и повтор `tx_hash` не кредитуют. Обязателен `Idempotency-Key`. **Реализовано.** |
| `POST` | `/v1/wallet/withdrawals` | Резерв `available → locked` и заявка на вывод. Обязателен `Idempotency-Key`. Отправка claim-ится атомарно; подтверждение сверяет comment, сумму и адрес. **Реализовано.** |
| `GET` | `/v1/wallet/operations` | История операций (курсорная пагинация). **Реализовано.** |
| `GET` | `/v1/notifications` | Серверные уведомления текущего пользователя, курсор и `unread_count`. **Реализовано.** |
| `GET` | `/v1/notifications/{id}` | Карточка уведомления. **Реализовано.** |
| `POST` | `/v1/notifications/{id}/read` | Отметить уведомление прочитанным. **Реализовано.** |
| `POST` | `/v1/notifications/read-all` | Отметить все уведомления прочитанными. **Реализовано.** |
| `GET` | `/v1/games/rocket/rounds/current` | Снимок текущего раунда Ракеты. **Реализовано.** |
| `GET` | `/v1/games/rocket/rounds/{id}` | Снимок раунда Ракеты. **Реализовано.** |
| `GET` | `/v1/games/rocket/history` | История Ракеты. **Реализовано.** |
| `POST` | `/v1/games/rocket/rounds/{id}/stakes` | Резерв ставки Ракеты. Обязателен `Idempotency-Key`. **Реализовано.** |
| `POST` | `/v1/games/rocket/rounds/{id}/stakes/cancel` | Отмена ставки до `LOCKED` с возвратом без комиссии. Обязателен `Idempotency-Key`. **Реализовано.** |
| `POST` | `/v1/games/rocket/rounds/{id}/cashout` | Однократная фиксация в Ракете по серверным часам. Обязателен `Idempotency-Key`. **Реализовано.** |
| `GET` | `/v1/games/ball/rounds/current` | Снимок текущего раунда Шара и `jackpot_nanotons`. **Реализовано.** |
| `GET` | `/v1/games/ball/rounds/{id}` | Снимок раунда Шара. **Реализовано.** |
| `GET` | `/v1/games/ball/history` | История Шара. **Реализовано.** |
| `POST` | `/v1/games/ball/rounds/{id}/stakes` | Ставка на один или несколько секторов. Обязателен `Idempotency-Key`. **Реализовано.** |
| `POST` | `/v1/games/ball/rounds/{id}/stakes/cancel` | Отмена ставки до `LOCKED` с возвратом новых ставок; jackpot сохраняется. Обязателен `Idempotency-Key`. **Реализовано.** |
| `GET` | `/v1/duels` | Публичное лобби Дуэли. **Реализовано.** |
| `GET` | `/v1/duels/mine` | Активные дуэли текущего игрока. **Реализовано.** |
| `GET` | `/v1/duels/history` | История дуэлей. **Реализовано.** |
| `GET` | `/v1/duels/invite/{token}` | Предпросмотр приватной комнаты по token / `start_param`. **Реализовано.** |
| `GET` | `/v1/duels/{id}` | Снимок комнаты. **Реализовано.** |
| `POST` | `/v1/duels` | Создание комнаты Дуэли, резерв `available → locked`. Обязателен `Idempotency-Key`. **Реализовано.** |
| `POST` | `/v1/duels/{id}/join` | Присоединение к Дуэли. Для private нужен invitation token. Обязателен `Idempotency-Key`. **Реализовано.** |
| `POST` | `/v1/duels/{id}/confirm` | Подтверждение параметров Дуэли. Обязателен `Idempotency-Key`. **Реализовано.** |
| `POST` | `/v1/duels/{id}/cancel` | Отмена до `LOCKED` с возвратом без комиссии. Обязателен `Idempotency-Key`. **Реализовано.** |
| `GET` | `/v1/rounds/{id}/fairness` | Данные commit-reveal для проверки. **Реализовано для Дуэли, Ракеты и Шара.** |
| `WS` | `/v1/realtime` | Auth до `subscribe`; каналы `user:{id}`, `duel:{roomId}`, `game:rocket:{id}`, `game:ball:{id}`, `game:rocket:current`, `game:ball:current`; reconnect + REST snapshot. **Реализовано.** |
| `GET` | `/v1/gifts` / `/v1/gifts/{id}` / `/v1/gifts/inventory` / `/v1/gifts/market` / `/v1/gifts/custody` | Каталог только `LISTED`/`AUCTION`, карточка, инвентарь, снимок маркета и статус custody. `owned_gift_id` в пользовательский ответ не входит. **Реализовано.** |
| `POST` | `/v1/gifts/deposits` / `/v1/gifts/{id}/withdrawals` | Заявка на депозит и вывод Gift. Без business custody — `MANUAL_REVIEW`. Обязателен `Idempotency-Key`. **Реализовано.** |
| `POST` | `/v1/gifts/deposits/{id}/cancel` / `/v1/gifts/withdrawals/{id}/cancel` | Отмена открытой заявки. Вывод отменяется только если Telegram transfer ещё не запускался. Обязателен `Idempotency-Key`. **Реализовано.** |
| `GET` | `/v1/gifts/withdrawals` | Список заявок на вывод текущего пользователя. **Реализовано.** |
| `POST` | `/v1/market/listings` / `offers` / `swaps` / `auctions` | Торговые операции Marketplace: buy/cancel, accept/decline, bid. TON через `Marketplace.escrow`. Обязателен `Idempotency-Key`. **Реализовано.** |
| `POST` | `/v1/stars/orders` | Создание заказа SPK: snapshot цены пакета и Telegram Stars (`XTR`) invoice. Обязателен `Idempotency-Key`. **Реализовано.** Алиас: `POST /v1/stars/invoices`. |
| `GET` | `/v1/stars/orders` | Список заказов Stars текущего пользователя (курсор). Статус читается с сервера, не из callback Mini App. **Реализовано.** |
| `GET` | `/v1/stars/orders/{id}` | Статус заказа Stars. **Реализовано.** |
| `POST` | `/v1/stars/orders/{id}/cancel` | Отмена неоплаченного заказа. Обязателен `Idempotency-Key`. **Реализовано.** |
| `GET` | `/v1/profile/stats` / `history` / `leaderboard` | Статистика, история игр и таблица лидеров. **Реализовано.** |
| `POST` | `/v1/internal/stars/pre-checkout` | Внутренний контракт бота: проверка `pre_checkout_query` (пользователь, `XTR`, сумма, статус). Не начисляет SPK. **Реализовано.** |
| `POST` | `/v1/internal/stars/successful-payment` | Внутренний контракт бота: unique `telegram_payment_charge_id`, атомарно `paid` + `purchase_credit`. Повтор webhook не начисляет второй раз. **Реализовано.** |
| `POST` | `/v1/internal/stars/paysupport` | Создание support-тикета, связанного с пользователем/заказом/платежом. **Реализовано.** |
| `POST` | `/v1/internal/stars/orders/{id}/refund` | Сначала `refund_reversal` SPK, затем `refundStarPayment`. Заголовок `X-Stars-Refund-Token`. При потраченных SPK — `requires_review`. Если Telegram вернул только часть charge, SPK остаются в hold до повторного refund. **Реализовано.** Admin UI использует RBAC-обёртку `POST /v1/admin/stars/orders/{id}/refund`. |
| `GET` | `/v1/admin/access` | Проверка, что Telegram ID текущей пользовательской сессии есть в `ADMIN_TELEGRAM_IDS`. **Реализовано.** |
| `POST` | `/v1/admin/auth/login` | Логин администратора. Super Admin / Finance без сессии до TOTP. Из Mini App дополнительно нужны пользовательская сессия и разрешённый Telegram ID. **Реализовано.** |
| `POST` | `/v1/admin/auth/totp` | Подтверждение или первичная привязка TOTP. **Реализовано.** |
| `GET` | `/v1/admin/auth/me` | Текущий администратор, роли и permissions. **Реализовано.** |
| `GET` | `/v1/admin/dashboard` `/users` `/games` `/finance/ton` `/gifts` `/spk/*` `/stars/*` `/support/tickets` `/settings` `/audit` | Разделы админки. Права проверяются на каждом endpoint, не флагом `is_admin`. **Реализовано.** |
| `GET` | `/v1/admin/games/rounds/{id}` | Расследование раунда: ставки, settle, cashout и связанные проводки. Победителя назначить нельзя. **Реализовано.** |
| `GET` | `/v1/admin/finance/ton/operations/{id}` | Расследование депозита или вывода и связанных проводок. Ручной `paid` отсутствует. **Реализовано.** |
| `GET` | `/v1/admin/finance/ton/unmatched` | Несопоставленные входящие TON: повторный memo, пустой memo, неизвестный memo, расхождение суммы/адреса. **Реализовано.** |
| `POST` | `/v1/admin/finance/ton/unmatched/{id}/credit` | Ручное зачисление после проверки. `finance.write` + `Idempotency-Key`. Второй автоматический кредит не делается. **Реализовано.** |
| `POST` | `/v1/admin/finance/ton/unmatched/{id}/refund-mark` | Пометка к возврату без автозачисления. `finance.write` + `Idempotency-Key`. **Реализовано.** |
| `GET` | `/v1/admin/gifts/{id}` | Custody events, депозиты, выводы и лоты unique Gift. Имитация transfer отсутствует. **Реализовано.** |
| `GET` | `/v1/admin/ops/errors` | Ошибки outbox, Stars reconcile/refund, TON `requires_review`, Gifts `MANUAL_REVIEW`, расхождения ledger reconcile. **Реализовано.** |
| `GET` | `/v1/health` `/v1/health/live` `/v1/health/ready` `/v1/metrics` | Liveness, readiness (Postgres/Redis/последняя сверка ledger) и Prometheus-метрики. **Реализовано.** |
| `POST` | `/v1/admin/spk/adjustments` | Компенсационный credit/debit SPK: сумма, тип, reason, confirm, audit. Суммы ≥ порога ждут второго администратора. **Реализовано.** |
| `POST` | `/v1/admin/stars/orders/{id}/refund` | Refund Stars только Finance/Super Admin. Ручной `paid` с автоначислением отсутствует. **Реализовано.** |

### 5.2 WebSocket-каналы и события
- **Каналы (авторизация до `subscribe`):** `game:{game}:{roundId}`, `game:rocket:current`, `game:ball:current`, `duel:{roomId}`, `user:{id}`, `auction:{id}`. `/v1/realtime` обслуживает `user:{id}`, `duel:{roomId}`, общие каналы Ракеты/Шара и `auction:{id}`.
- **Формат сообщения:** `{ event_id, seq, server_timestamp, schema_version, payload }`. При разрыве — reconnect + REST snapshot. События, записанные внутри DB-транзакции, уходят клиенту только после commit.
- **События:** `ROUND_OPENED`, `BET_ACCEPTED`, `ROUND_LOCKED`, `ROCKET_TICK`, `CASHOUT_CONFIRMED`, `ROUND_SETTLED`, `DUEL_JOINED`, `DUEL_CONFIRMED`, `BALL_SPINNING`, `AUCTION_OUTBID`, `BALANCE_CHANGED`, `GIFT_TRANSFERRED`. Для Дуэли публикуются `ROUND_OPENED`, `DUEL_JOINED`, `DUEL_CONFIRMED`, `ROUND_LOCKED`, `ROUND_SETTLED`, `BALANCE_CHANGED`. Для Ракеты — `ROUND_OPENED`, `BET_ACCEPTED`, `ROUND_LOCKED`, `ROCKET_TICK` (без crash/`crashed`), `CASHOUT_CONFIRMED`, `ROUND_SETTLED`. Для Шара — `ROUND_OPENED`, `BET_ACCEPTED`, `ROUND_LOCKED`, `BALL_SPINNING`, `ROUND_SETTLED`. Общие каналы несут `round_id` без персонального снимка; клиент перечитывает REST. После минимума игроков общий раунд переходит в `LOCKED`, затем в `RUNNING`.

### 5.3 Ключевые таблицы PostgreSQL и фоновые Workers
- **Таблицы (созданы миграцией этапа платформы):** `users` (`status` active/restricted), `sessions`, `ledger_accounts` (`SPK.user` / `SPK.liability`), `ledger_transactions`, `ledger_entries`, `spk_wallets` (`balance >= 0`), `ton_ledger_accounts` (включая `Round.escrow` / `Jackpot.escrow` / `Marketplace.escrow` / `Platform.fee`), `ton_ledger_transactions`, `ton_ledger_entries` (`bigint` nanotons), `wallet_accounts`, `deposits`, `withdrawals`, `wallet_operations`, `ton_incoming_transfers` (unique `tx_hash`), `ton_scan_cursors` (PK `address+kind`), `spk_packages`, `cosmetics`, `user_cosmetics` (unique `(user_id, item_id)`), `user_equipment`, `stars_orders` (unique invoice payload), `star_payments` (unique `telegram_payment_charge_id`), `payment_events`, `tickets`, `idempotency_keys`, `admin_users`, `admin_roles`, `admin_permissions`, `admin_role_permissions`, `admin_user_roles`, `admin_sessions`, `admin_login_log`, `admin_audit_log` (append-only), `platform_settings`, `admin_spk_adjustments`, `game_rules_versions`, `game_rounds`, `game_stakes`, `round_settlements`, `duels`, `duel_invites`, `duel_confirmations`, `game_cashouts`, `ball_stake_legs`, `jackpot_accounts`, `realtime_events`, `gifts` (unique `telegram_unique_id`), `gift_custody_events`, `gift_locks` (UNIQUE на активный Gift), `gift_deposits`, `gift_withdrawals`, `gift_listings`, `gift_offers`, `gift_swaps`, `gift_auctions`, `gift_bids`, `notifications` (unique `business_ref`), `notification_outbox`, `ledger_reconcile_runs`, read-model `admin_game_rounds` / `admin_ton_operations` / `admin_gift_items`.
- **Таблицы (ещё не перенесены):** `leaderboards`, `stats_snapshots`.
- **Workers (BullMQ / Redis):** `round_open/lock/settle` (Дуэль — interval worker таймаутов и settle; Ракета/Шар — `GAME_WORKERS_ENABLED` tick: lock, cashout clock, crash/spin settle), `ton_deposit_scan` (**реализован**: раздельные курсоры incoming/outgoing `lt`/`hash`, gap сохраняется даже без предыдущей строки, исторический backfill дыры, реестр входящих tx, Toncenter `ok:false` не считается пустой историей), `ton_withdraw_confirm` (**реализован**: продлеваемый lock hot wallet, последовательный `seqno`, bounce ищется и во входящих hot wallet, без повторной отправки зависших выводов), `gift_custody_verify` / `gift_transfer` / `auction_close` / `offer_expire` (**реализованы** interval worker `GIFT_WORKERS_ENABLED`), `stars_payment_reconcile` (**реализован**: expiry неоплаченных заказов, доначисление paid без ledger, постраничная сверка `getStarTransactions` с сохранением offset), `notification_outbox` (**реализован**: DM через Bot API, retry при `chat not found` / нельзя начать диалог, `blocked` только при реальной блокировке бота или деактивации пользователя), `ledger_daily_reconcile` (**реализован**: сверка при старте и по интервалу; двойная запись TON/SPK, пустые транзакции, кэш кошельков и jackpot; результат в `ledger_reconcile_runs` и `/v1/admin/ops/errors`).

---

## 6. Открытые вопросы (TBD — решить до запуска с реальными активами)

1. **Минимальные ставки и лимиты** для каждой игры, депозитов и выводов TON. На время разработки: мин. ставка/депозит/вывод `1 TON` в `platform_settings`. Финальные лимиты закрываются до mainnet.
2. **Параметры Ракеты:** на время разработки в `platform_settings`: мин. игроков `3`, wait `120` с, lock delay, crash range. При `0` фиксаций — полный возврат без комиссии. Финальные значения закрываются отдельно.
3. **Таймауты Дуэли:** на время разработки в `platform_settings`: `duel.wait_timeout_sec = 600`, `duel.confirm_timeout_sec = 120`, `duel.running_ms = 3200`, мин. ставка `1 TON`. Отмена до `LOCKED` возвращает ставки без комиссии. Финальные значения закрываются отдельно.
4. **Комиссия при отмене/ошибке:** по умолчанию не удерживать — формально закрепить.
5. **Комиссии Gift Marketplace и аукционов:** утвердить отдельно (не копировать `4%` автоматически). На время разработки `marketplace_fee_bps = 0`, `auction_fee_bps = 0`.
6. **Custody Telegram Gifts:** spike 27.12.2026 показал, что текущий бот не может подключаться к business-аккаунту. Для автоматического deposit/transfer нужен кастодиан с `can_connect_to_business` и `GIFT_BUSINESS_CONNECTION_ID`. До этого ввод/вывод — `MANUAL_REVIEW`. См. [`docs/GIFTS_SPIKE.md`](./docs/GIFTS_SPIKE.md).
7. **Оплата Stars-комиссий при передаче Gifts** и требуемый операционный резерв. Пока `gift_transfer_stars_policy = TBD`; платная передача уходит в `MANUAL_REVIEW`.
8. **Тарифы и пакеты SPARK (SPK):** курс `XTR → SPK` и каталог косметических предметов. Тестовый seed: Starter 100/50 … Ultra 1500/1 (пакет Ultra для проверки оплаты Stars); цены живут на сервере, редактируются в админке и снимаются snapshot в заказе. Политика refund при уже потраченных SPK: по умолчанию `requires_review`, без тихого минуса. Порог второго подтверждения admin credit/debit: `spk.admin_adjust_second_confirm_threshold` (seed `5000`). Лимиты бесплатной выдачи SPK, список сотрудников админки и срок хранения логов остаются TBD.
9. **Урегулирование `Jackpot.escrow`** при постоянном закрытии «Игры с шаром».
10. **Политика custody, KYC/AML и юридическая допустимость** операций с реальными ставками в целевых юрисдикциях. Software gate закрывает `TON_NETWORK=mainnet` до `MAINNET_GATE=open` + `MAINNET_LEGAL_APPROVED=1` + `MAINNET_CUSTODY_VERIFIED=1`; сами правовые решения этим не утверждаются.

### Чеклист согласования TBD (цифры не менять без письменного решения)

Код и seed оставляют текущие значения. До запуска с реальными активами нужно письменно закрыть:

- [ ] пакеты SPK и каталог косметики (сейчас тестовый seed Starter 100/50 … Ultra 1500/1);
- [ ] лимиты admin credit/debit SPK и состав админов / `ADMIN_TELEGRAM_IDS`;
- [ ] `marketplace_fee_bps` / `auction_fee_bps` сейчас `0`;
- [ ] платная передача Gifts / Stars (`gift_transfer_stars_policy = TBD`);
- [ ] правила закрытия `Jackpot.escrow`;
- [ ] `MAINNET_LEGAL_APPROVED` / `MAINNET_CUSTODY_VERIFIED` — только технический gate, не юридическое разрешение.

Отдельно остаются внешний security review и восстановление из бэкапа на staging.

---

## 7. Дорожная карта (Этапы A–F)

> **Милестон frontend-first (`0`–`0.7`) закрыт.** Пользователь проходит демо-цепочку: пополнение TON → Дуэль / Ракета / Шар → результат → обновление баланса → история; отдельно — Gift Marketplace на демо-инвентаре (`unique ID`). Общий `demoWallet` (целочисленные nanotons) питает кошелёк и игры в локальном браузере; nested screens + Telegram BackButton. Демо-баланс, история игр, Gifts и уведомления сохраняются в `localStorage`. Mini App в Telegram проходит `POST /v1/auth/telegram` и читает профиль из `GET /v1/me`; в локальном браузере без `initData` остаётся demo-fallback. После сессии Профиль → История игр читает серверные исходы Дуэли, Ракеты и Шара, а центр уведомлений читает `GET /v1/notifications`. SPARK/Stars UI (`43–48`) читает баланс, пакеты, магазин и инвентарь только с API; `openInvoice` не начисляет SPK — статус заказа поллится с backend. Магазин SPARK показывает баланс, редкость и примерку предмета на профиле до покупки; экипированные рамка, бейдж, эффект, корона и крылья отображаются в шапке Главной и на карточке Профиля. Backend принимает Stars `XTR` invoice и начисляет SPK только после `successful_payment`. Admin Panel (`56–63`) открывается из Mini App (Профиль → Админ-панель) после проверки Telegram ID, логина и TOTP; desktop на `http://localhost:5175` сохранён. Автотесты финансовых сценариев и HTTP E2E А–Д: `npm test` (отчёт [`docs/E2E_ACCEPTANCE.md`](./docs/E2E_ACCEPTANCE.md)). Запуск: [`README.md`](./README.md). Живые Дуэль, Ракета и Шар, WS, серверные TON-ставки, Gift custody/marketplace, Stars invoice и outbox-уведомления уже на backend. Автоматический Telegram transfer unique gifts закрыт до business connection кастодиана. TON Connect и testnet ledger уже на backend. **Отложено:** поиск (`5`), профиль другого игрока (`54`), полный support UI Mini App. Ручное нажатие Pay в клиенте Telegram остаётся отдельным шагом приёмки, даже когда бот и HTTPS Mini App подняты.

| Этап | Объём работ | Статус |
|---|---|---|
| **0 — Стартовый каркас** | Карта проекта (`PROJECT_MAP.md`), монорепозиторий, дизайн-токены, Fullscreen Mini App, Splash и Дашборд | Готово |
| **0.1 — Демо экранов Игры и Профиль** | Каталог игр (`2`), профиль и внутренние разделы (`49–53`, `55`) на frontend-демоданных | Готово (frontend-демо) |
| **0.2 — Демо TON Баланс** | Экран баланса (`38`), общий demo-store `available`/`locked` nanotons, `BalanceTile`, nested router вкладки «Баланс» | Готово (frontend-демо) |
| **0.3 — Демо кошелёк ops** | TON Connect мок (`39`), пополнение/вывод/история (`40–42`) на тестовых балансах, cursor-пагинация, `StatusBadge`; интерфейсы под будущие `POST /v1/wallet/deposits` и `withdrawals` | Готово (frontend-демо) |
| **0.4 — Демо Дуэль** | Полный сценарий `13–20`: лобби/создание/приват/ожидание/confirm/матч/результат/история+fairness; резерв ставки; settle с `game_fee_bps = 400`; один исход; шансы `A/(A+B)` | Готово (frontend-демо) |
| **0.5 — Демо Ракета** | Полный сценарий `6–12`: лобби/ожидание/ставка принята/активный раунд+cashout/результат/история+fairness; `m(t)`; `P = B − floor(B·0.04)`; веса `s·m`; копирайт без «ставка × множитель» | Готово (frontend-демо) |
| **0.6 — Демо Игра с шаром** | Полный сценарий `21–28`: лобби/выбор секторов/сбор ставок/вращение (шар по внешней дорожке)/победа или jackpot carry/история+fairness; комиссия 4% только с `B_t`; `SectorChip` | Готово (frontend-демо) |
| **0.7 — Демо Gift Marketplace** | Экраны `29–37`: каталог/фильтры/карточка/покупка/продажа/объявления/оффер·обмен/аукционы/инвентарь; unique ID без стака `x2`; `GiftCard`; demo listings/offers/swaps/auctions; комиссия маркетплейса TBD | Готово (frontend-демо) |
| **0.8 — Демо центр уведомлений** | Экраны `3`–`4`: список с фильтрами, детали, mark-read / mark-all, unread badge на колокольчике Главной, deep link в кошелёк/игры/gifts/профиль/SPARK; `NotificationRow` + `demoNotifications` с записью demo-исходов. После Telegram-сессии тот же UI читает серверный outbox | Готово (frontend-демо + live API после сессии) |
| **A — Платформа** | Auth (`initData`), PostgreSQL schema & migrations, ledger sandbox, WebSocket skeleton | Готово для testnet-контура: Compose + Drizzle-схема, HMAC-auth, `/v1/me`, SPK ledger/wallet, TON ledger `bigint` nanotons, системный seed без demo TON/раундов/Gifts, CORS allowlist, WS `/v1/realtime` с auth до subscribe, health/ready/metrics |
| **B — Игры** | Автотесты математики трёх игр; серверные раунды и WS поверх UI-демо `0.4`–`0.6` | Готово: серверная математика трёх игр; живая Дуэль; живые Ракета и Шар (общие раунды, cashout, jackpot, commit-reveal, WS). Mini App после Telegram-сессии читает сервер; demo остаётся без `initData` |
| **C — TON + SPK** | Депозит/вывод TON (testnet) поверх демо `0.2`–`0.3`, Stars `XTR` sandbox, магазин косметики SPK (`43–48`) | Частично: серверный SPK и TON ledger (`Pending.external` / `Network.fees` / `Round.escrow` / `Jackpot.escrow` / `Platform.fee`), deposit intent + индексатор с курсором и реестром входящих tx, вывод с lock hot wallet, Mini App TON Connect и экраны `38–42` на серверном балансе после Telegram-сессии, Stars orders/invoice/`pre_checkout`/`successful_payment`/refund/reconcile. Повторный memo не зачисляется автоматически. Живой invoice и `getStarTransactions` проверяются на стенде; SPK начисляется только после `successful_payment`. Дуэль, Ракета и Шар списывают серверный TON. Живой testnet-депозит/вывод ждёт пополнения кошелька |
| **D — Gifts** | Custody inventory + реальный Marketplace поверх UI-демо `0.7`, интеграционный spike Telegram Gifts | Частично: spike зафиксирован; серверный inventory по `telegram_unique_id`, UNIQUE lock, listings/offers/swaps/auctions, TON через `Marketplace.escrow`, Mini App после сессии читает API, админка читает живой custody. Автоматический Telegram transfer unique gifts недоступен текущему боту — ввод/вывод в `MANUAL_REVIEW`. Комиссии маркетплейса TBD (`0` на разработке) |
| **E — Администрирование** | RBAC (Super Admin / Finance / Moderator / Support), TOTP, аудит, SPARK adjustments, Stars refund, read-адаптеры игр/TON/Gifts, support tickets | Готово: `apps/admin` + `/v1/admin/*`, RBAC-тесты `401/403`. Finance читает живые депозиты/выводы TON. Games показывает живые дуэли, Ракету и Шар без назначения победителя; Gifts читает живой custody inventory. Расследование раунда, проводок, gift-статусов и ошибок workers. Исходящие DM: `notifications` + `notification_outbox` |
| **F — Испытания** | Контрактные, нагрузочные и security-тесты, recovery drills, документация деплоя | Частично: CI `npm test` + проверка TON Connect manifest без localhost, `npm run test:load`, `ledger_daily_reconcile` при старте, backup/restore с пересозданием БД, recovery drill с restore в отдельную базу, HTTPS Compose+Caddy, health/metrics, mainnet software gate. Живая testnet/Telegram-приёмка записана в [`docs/E2E_ACCEPTANCE.md`](./docs/E2E_ACCEPTANCE.md); непополненный testnet-кошелёк и ручные Telegram-шаги остаются открытыми. Security scan сторонним аудитом, правовой режим, KYC/AML и mainnet остаются отдельным gate. Документация: [`docs/DEPLOY.md`](./docs/DEPLOY.md) |

---

## 8. Официальные источники
- [Telegram Bot API (Gifts)](https://core.telegram.org/bots/api)
- [Telegram Gifts API](https://core.telegram.org/api/gifts)
- [Telegram Stars Payments](https://core.telegram.org/bots/payments-stars)
- [TON Connect Overview](https://docs.ton.org/applications/ton-connect/overview)
- [Telegram Mini Apps `initData`](https://docs.telegram-mini-apps.com/platform/init-data)
