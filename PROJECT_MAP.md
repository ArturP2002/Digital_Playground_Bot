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
- [`docs/API.md`](./docs/API.md) — маршруты SPARK/Stars/Admin. [`docs/ADMIN.md`](./docs/ADMIN.md) — роли и разделы админки. [`docs/E2E_ACCEPTANCE.md`](./docs/E2E_ACCEPTANCE.md) — результаты сценариев А–Д.
- `apps/mini-app` — Telegram Mini App (Vite + React + TypeScript + Tailwind CSS + Telegram WebApp SDK); **frontend-first демо** кошелька, трёх игр и Gift Marketplace на локальных stores (целочисленные `nanotons`), с сохранением демо-состояния в `localStorage` между перезагрузками. SPARK (`43–48`) читает только серверный API.
- `apps/bot` — Telegram-бот (`grammY`, TypeScript): `/start`, запуск Mini App (fullscreen), Menu Button, `pre_checkout_query`, `successful_payment`, `/paysupport`.
- `apps/backend` — серверная платформа (NestJS, TypeScript, Drizzle ORM, PostgreSQL, Redis). Реализованы `POST /v1/auth/telegram` (HMAC `initData`), сессии, `GET /v1/me`, SPK wallet/ledger, каталог пакетов и косметики, покупка улучшений и equipment, Stars-заказы/`XTR` invoice, идемпотентное начисление, refund и `stars_payment_reconcile`. Admin API: `/v1/admin/*` с RBAC, серверными сессиями и TOTP. Автотесты: `npm test`. TON-ledger, игры и WebSocket — следующие этапы. Compose: `docker compose up -d` (Postgres `localhost:5437`, Redis `localhost:6381`).
- `apps/admin` — Admin Panel (Vite + React + TypeScript + Tailwind). Основной вход: Mini App, пункт «Админ-панель» в Профиле только для Telegram ID из `ADMIN_TELEGRAM_IDS`; дальше тот же логин/пароль и TOTP. Desktop на порту `5175` сохранён. Разделы `56–63` плюс Stars/каталог/аудит/настройки. Игры, TON и Gifts — read-адаптеры + seed, без назначения победителя.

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
  - `marketplace_fee_bps = TBD`, `auction_fee_bps = TBD`, `withdrawal_network_fee_policy = TBD`, `gift_transfer_stars_policy = TBD`.

### 2.2 Общий игровой движок
- **Жизненный цикл раунда:** `CREATED / OPEN` → `LOCKED` → `RUNNING` → `SETTLING` → `SETTLED` (или `CANCELLED / FAILED`).
- **Честность (Commit-Reveal):** `hash(secret_seed, round_nonce, rules_version)` публикуется до `LOCKED`, раскрывается после `SETTLED`. Администратор **не может** вручную изменить исход завершённого раунда.
- Изменения правил применяются только к будущим раундам.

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
- Если автоматический transfer-in/out недоступен в Telegram API — используется адаптер с `MANUAL_REVIEW` (без имитации успеха).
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
| **1. Главная и навигация** | `1` Главная, `2` Каталог игр, `3` Центр уведомлений, `4` Детали уведомления, `5` Поиск | `a_highly_detailed_glossy_neon_digital_playground.png` (Главная); `a_photorealistic_glossy_neon_mobile_app_ui_screens.png` (Игры) | `1`–`4` готовы (уведомления — frontend-демо); `5` отложен |
| **2. Ракета** | `6` Лобби, `7` Ожидание, `8` Ставка принята, `9` Активный раунд, `10` Результат, `11` История, `12` Честность | `неоновая_игра_ракета_в_telegram.png`; `Rocket_collage_01_three_screens.png`; `Rocket_collage_02_two_screens.png` | Готово (frontend-демо, этап `0.5`) |
| **3. Дуэль** | `13` Лобби, `14` Создание, `15` Приватная комната, `16` Ожидание, `17` Подтверждение, `18` Игра, `19` Результат, `20` История / Fairness | `неоновая_дуэль_астронавтов_в_telegram.png`; `a_wide_high_contrast_neon_dark_purple_ui_design_c.png` | Готово (frontend-демо, этап `0.4`) |
| **4. Игра с шаром** | `21` Лобби, `22` Выбор секторов, `23` Сбор ставок, `24` Вращение, `25` Победа, `26` Никто не угадал (перенос jackpot), `27` История, `28` Fairness | `a_vibrant_high_detail_neon_ui_screen_in_the_same.png`; `игра_с_шаром_сбор_ставок.png`; `неоновая_игра_с_шаром_в_telegram.png` | Готово (frontend-демо, этап `0.6`) |
| **5–6. Gifts и Marketplace** | `29` Каталог, `30` Фильтры, `31` Карточка Gift, `32` Покупка, `33` Продажа, `34` Мои объявления, `35` Оффер / Обмен, `36` Аукционы, `37` Инвентарь | `неоновый_каталог_gift_marketplace.png` (каталог/покупка); `неоновая_галерея_gift_marketplace.png` (торги/аукционы/обмены) | Готово (frontend-демо, этап `0.7`; комиссия маркетплейса TBD) |
| **7. TON Кошелёк** | `38` Главный баланс, `39` Подключение TON Connect, `40` Пополнение, `41` Вывод, `42` История операций | `неоновый_ton_кошелёк_баланс_и_операции.png` | Готово (frontend-демо, этапы `0.2`–`0.3`; без реального блокчейна) |
| **8. SPARK и Stars** | `43` SPARK home, `44` Пакеты (Stars XTR), `45` Подтверждение XTR invoice, `46` Магазин косметики, `47` Карточка предмета, `48` Мои предметы | `цифровая_витрина_spark_и_stars.png` | Mini App UI готово: вход с Главной и Профиля, `openInvoice`, статус заказа с сервера. Магазин — витрина с балансом SPK, редкостью и карточками без чёрной подложки; на карточке предмета есть примерка на профиле. Экипированные рамка, бейдж, аура, корона и крылья садятся по слоту аватара в шапке Главной и на карточке Профиля |
| **9. Профиль и рейтинг** | `49` Профиль, `50` Статистика, `51` История игр, `52` Достижения, `53` Рейтинг, `54` Профиль другого игрока, `55` Настройки | `неоновый_профиль_и_рейтинг_игроков.png` | `49`–`53`, `55` готовы; `54` отложен |
| **10. Системные состояния** | Onboarding, Skeleton/Splash, Empty state, No internet/Retry, Maintenance, Insufficient TON, Pending transfer, Success/Failure, Unavailable Gift/round, Confirm/Cancel | `неоновые_служебные_экраны_digital_playground.png` | Частично (Splash + состояния кошелька/игр в демо-потоках) |
| **11. Telegram-бот и поддержка** | Нативные команды `/start`, кнопка «Открыть Gaming & Gifts», уведомления, форма/чат поддержки (ticket ID, вложения) | Нативный Telegram UI в едином tone of voice | Частично: запуск Mini App, Stars checkout и `/paysupport` (тикет с order/payment). Полный support UI отложен |
| **12. Admin** | `56` Dashboard, `57` Users, `58` Games, `59` Finance, `60` Gifts, `61` SPARK, `62` Support, `63` Security | `неоновая_админ_панель_digital_playground.png` | Готово: UI в Mini App для разрешённых Telegram ID + desktop `apps/admin` на `5175` + `/v1/admin/*`. Игры/TON/Gifts — read-model; нельзя назначить победителя или вручную поставить Stars `paid` |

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
| `GET` | `/v1/me` | Профиль текущего пользователя и `spk_balance`. Требует `Authorization: Bearer`. **Реализовано.** |
| `GET` | `/v1/spk/wallet` | Баланс SPK текущего пользователя. **Реализовано.** |
| `GET` | `/v1/spk/transactions` | История SPK: фильтр `type`, курсор `cursor`/`limit`. **Реализовано.** |
| `GET` | `/v1/spk/packages` | Опубликованные пакеты SPK (цены только с сервера). **Реализовано.** |
| `GET` | `/v1/cosmetics` | Каталог опубликованной косметики, фильтр `slot`, флаги `owned`/`equipped`. **Реализовано.** |
| `GET` | `/v1/cosmetics/{id}` | Карточка предмета. **Реализовано.** |
| `GET` | `/v1/cosmetics/my` | Инвентарь и текущая экипировка по слотам. **Реализовано.** |
| `POST` | `/v1/cosmetics/{id}/purchase` | Покупка за SPK в одной DB-транзакции. Обязателен `Idempotency-Key`. **Реализовано.** |
| `PUT` | `/v1/cosmetics/equipment/{slot}` | Применить (`item_id`) или снять (`item_id: null`) улучшение. **Реализовано.** |
| `GET` | `/v1/wallet/balances` | `TON` / `SPK` (`available` + `locked`) |
| `POST` | `/v1/wallet/deposits` | Создание `deposit intent` |
| `POST` | `/v1/wallet/withdrawals` | Создание заявки на вывод TON |
| `GET` | `/v1/wallet/operations` | История операций (курсорная пагинация) |
| `GET` | `/v1/games/{type}/rounds/current` | Снимок текущего раунда |
| `POST` | `/v1/games/{type}/rounds/{id}/stakes` | Резерв ставки в раунде |
| `POST` | `/v1/games/rocket/rounds/{id}/cashout` | Однократная фиксация в Ракете |
| `POST` | `/v1/duels` | Создание комнаты Дуэли |
| `POST` | `/v1/duels/{id}/join` | Присоединение к Дуэли |
| `POST` | `/v1/duels/{id}/confirm` | Подтверждение параметров Дуэли |
| `GET` | `/v1/rounds/{id}/fairness` | Данные commit-reveal для проверки |
| `GET` | `/v1/gifts` / `/v1/gifts/{id}` | Каталог и карточка Gift |
| `POST` | `/v1/market/listings` / `offers` / `swaps` / `auctions` | Торговые операции Marketplace |
| `POST` | `/v1/stars/orders` | Создание заказа SPK: snapshot цены пакета и Telegram Stars (`XTR`) invoice. Обязателен `Idempotency-Key`. **Реализовано.** Алиас: `POST /v1/stars/invoices`. |
| `GET` | `/v1/stars/orders` | Список заказов Stars текущего пользователя (курсор). Статус читается с сервера, не из callback Mini App. **Реализовано.** |
| `GET` | `/v1/stars/orders/{id}` | Статус заказа Stars. **Реализовано.** |
| `POST` | `/v1/stars/orders/{id}/cancel` | Отмена неоплаченного заказа. Обязателен `Idempotency-Key`. **Реализовано.** |
| `GET` | `/v1/profile/history` / `leaderboard` | История игр и таблица лидеров |
| `POST` | `/v1/internal/stars/pre-checkout` | Внутренний контракт бота: проверка `pre_checkout_query` (пользователь, `XTR`, сумма, статус). Не начисляет SPK. **Реализовано.** |
| `POST` | `/v1/internal/stars/successful-payment` | Внутренний контракт бота: unique `telegram_payment_charge_id`, атомарно `paid` + `purchase_credit`. Повтор webhook не начисляет второй раз. **Реализовано.** |
| `POST` | `/v1/internal/stars/paysupport` | Создание support-тикета, связанного с пользователем/заказом/платежом. **Реализовано.** |
| `POST` | `/v1/internal/stars/orders/{id}/refund` | Сначала `refund_reversal` SPK, затем `refundStarPayment`. Заголовок `X-Stars-Refund-Token`. При потраченных SPK — `requires_review`. Если Telegram вернул только часть charge, SPK остаются в hold до повторного refund. **Реализовано.** Admin UI использует RBAC-обёртку `POST /v1/admin/stars/orders/{id}/refund`. |
| `GET` | `/v1/admin/access` | Проверка, что Telegram ID текущей пользовательской сессии есть в `ADMIN_TELEGRAM_IDS`. **Реализовано.** |
| `POST` | `/v1/admin/auth/login` | Логин администратора. Super Admin / Finance без сессии до TOTP. Из Mini App дополнительно нужны пользовательская сессия и разрешённый Telegram ID. **Реализовано.** |
| `POST` | `/v1/admin/auth/totp` | Подтверждение или первичная привязка TOTP. **Реализовано.** |
| `GET` | `/v1/admin/auth/me` | Текущий администратор, роли и permissions. **Реализовано.** |
| `GET` | `/v1/admin/dashboard` `/users` `/games` `/finance/ton` `/gifts` `/spk/*` `/stars/*` `/support/tickets` `/settings` `/audit` | Разделы админки. Права проверяются на каждом endpoint, не флагом `is_admin`. **Реализовано.** |
| `POST` | `/v1/admin/spk/adjustments` | Компенсационный credit/debit SPK: сумма, тип, reason, confirm, audit. Суммы ≥ порога ждут второго администратора. **Реализовано.** |
| `POST` | `/v1/admin/stars/orders/{id}/refund` | Refund Stars только Finance/Super Admin. Ручной `paid` с автоначислением отсутствует. **Реализовано.** |

### 5.2 WebSocket-каналы и события
- **Каналы (авторизация до `subscribe`):** `game:{game}:{roundId}`, `duel:{roomId}`, `user:{id}`, `auction:{id}`.
- **Формат сообщения:** `{ event_id, seq, server_timestamp, schema_version, payload }`. При разрыве — reconnect + REST snapshot.
- **События:** `ROUND_OPENED`, `BET_ACCEPTED`, `ROUND_LOCKED`, `ROCKET_TICK`, `CASHOUT_CONFIRMED`, `ROUND_SETTLED`, `DUEL_JOINED`, `DUEL_CONFIRMED`, `BALL_SPINNING`, `AUCTION_OUTBID`, `BALANCE_CHANGED`, `GIFT_TRANSFERRED`.

### 5.3 Ключевые таблицы PostgreSQL и фоновые Workers
- **Таблицы (созданы миграцией этапа платформы):** `users` (`status` active/restricted), `sessions`, `ledger_accounts` (`SPK.user` / `SPK.liability`), `ledger_transactions`, `ledger_entries`, `spk_wallets` (`balance >= 0`), `spk_packages`, `cosmetics`, `user_cosmetics` (unique `(user_id, item_id)`), `user_equipment`, `stars_orders` (unique invoice payload), `star_payments` (unique `telegram_payment_charge_id`), `payment_events`, `tickets`, `idempotency_keys`, `admin_users`, `admin_roles`, `admin_permissions`, `admin_role_permissions`, `admin_user_roles`, `admin_sessions`, `admin_login_log`, `admin_audit_log` (append-only), `platform_settings`, `admin_spk_adjustments`, read-model `admin_game_rounds` / `admin_ton_operations` / `admin_gift_items`.
- **Таблицы (ещё не перенесены, TON/игры/Gifts):** `wallet_accounts`, `deposits`, `withdrawals`, `game_rules_versions`, `rounds`, `game_stakes`, `cashouts`, `round_settlements`, `jackpot_accounts`, `duels`, `duel_invites`, `duel_confirmations`, `gifts`, `gift_custody_events`, `listings`, `offers`, `auctions`, `bids`, `swaps`, `swap_assets`, `leaderboards`, `stats_snapshots`, `notifications`, `outbox`.
- **Workers (BullMQ / Redis):** `round_open/lock/settle`, `ton_deposit_scan`, `ton_withdraw_confirm`, `gift_custody_verify`, `gift_transfer`, `auction_close`, `offer_expire`, `stars_payment_reconcile` (**реализован**: expiry неоплаченных заказов, доначисление paid без ledger, постраничная сверка `getStarTransactions` с сохранением offset), `notification_outbox`, `ledger_daily_reconcile`.

---

## 6. Открытые вопросы (TBD — решить до запуска с реальными активами)

1. **Минимальные ставки и лимиты** для каждой игры, депозитов и выводов TON.
2. **Параметры Ракеты:** кривая роста `m(t)`, reveal-процедура, минимальное число игроков, правило при `0` фиксаций (по умолчанию — полный возврат без комиссии).
3. **Таймауты Дуэли:** длительность ожидания соперника, подтверждения и правила отмены.
4. **Комиссия при отмене/ошибке:** по умолчанию не удерживать — формально закрепить.
5. **Комиссии Gift Marketplace и аукционов:** утвердить отдельно (не копировать `4%` автоматически).
6. **Custody Telegram Gifts:** выбор аккаунта/connected business bot, проверка актуальных методов Telegram API и ограничений передачи.
7. **Оплата Stars-комиссий при передаче Gifts** и требуемый операционный резерв.
8. **Тарифы и пакеты SPARK (SPK):** курс `XTR → SPK` и каталог косметических предметов. Тестовый seed: Starter 100/50 … Ultra 1500/1 (пакет Ultra для проверки оплаты Stars); цены живут на сервере, редактируются в админке и снимаются snapshot в заказе. Политика refund при уже потраченных SPK: по умолчанию `requires_review`, без тихого минуса. Порог второго подтверждения admin credit/debit: `spk.admin_adjust_second_confirm_threshold` (seed `5000`). Лимиты бесплатной выдачи SPK, список сотрудников админки и срок хранения логов остаются TBD.
9. **Урегулирование `Jackpot.escrow`** при постоянном закрытии «Игры с шаром».
10. **Политика custody, KYC/AML и юридическая допустимость** операций с реальными ставками в целевых юрисдикциях.

---

## 7. Дорожная карта (Этапы A–F)

> **Милестон frontend-first (`0`–`0.7`) закрыт.** Пользователь проходит демо-цепочку: пополнение TON → Дуэль / Ракета / Шар → результат → обновление баланса → история; отдельно — Gift Marketplace на демо-инвентаре (`unique ID`, без custody API). Общий `demoWallet` (целочисленные nanotons) питает кошелёк и игры; nested screens + Telegram BackButton. Демо-баланс, история игр, Gifts и уведомления сохраняются в `localStorage`; Профиль → История игр читает живые demo-stores Ракеты, Дуэли и Шара. Демо-центр уведомлений (`3`–`4`): `demoNotifications`, список/детали, бейдж на колокольчике, deep link в разделы; живые события игр, кошелька, Gifts и SPARK пишутся в тот же store. Mini App в Telegram проходит `POST /v1/auth/telegram` и читает профиль из `GET /v1/me`; в локальном браузере без `initData` остаётся demo-fallback. SPARK/Stars UI (`43–48`) читает баланс, пакеты, магазин и инвентарь только с API; `openInvoice` не начисляет SPK — статус заказа поллится с backend. Магазин SPARK показывает баланс, редкость и примерку предмета на профиле до покупки; экипированные рамка, бейдж, эффект, корона и крылья отображаются в шапке Главной и на карточке Профиля. Backend принимает Stars `XTR` invoice и начисляет SPK только после `successful_payment`. Admin Panel (`56–63`) открывается из Mini App (Профиль → Админ-панель) после проверки Telegram ID, логина и TOTP; desktop на `http://localhost:5175` сохранён. Автотесты финансовых сценариев и HTTP E2E А–Д: `npm test` (отчёт [`docs/E2E_ACCEPTANCE.md`](./docs/E2E_ACCEPTANCE.md)). Запуск: [`README.md`](./README.md). Реальный TON Connect / игровой ledger / WS / custody / outbox — этапы **A–D**. **Отложено:** поиск (`5`), профиль другого игрока (`54`), полный support UI Mini App, ручная оплата Stars в клиенте Telegram на текущем стенде без бота и HTTPS-туннеля.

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
| **0.8 — Демо центр уведомлений** | Экраны `3`–`4`: список с фильтрами, детали, mark-read / mark-all, unread badge на колокольчике Главной, deep link в кошелёк/игры/gifts/профиль/SPARK; `NotificationRow` + `demoNotifications` с живой записью исходов игр, депозитов/выводов, сделок Gifts и SPARK (контракт под будущий outbox) | Готово (frontend-демо) |
| **A — Платформа** | Auth (`initData`), PostgreSQL schema & migrations, ledger sandbox, WebSocket skeleton | Частично: Compose + Drizzle-схема, HMAC-auth, `/v1/me`, SPK ledger/wallet. WS skeleton ещё нет |
| **B — Игры** | Автотесты математики трёх игр; серверные раунды и WS поверх UI-демо `0.4`–`0.6` | Запланировано (UI-демо готово) |
| **C — TON + SPK** | Депозит/вывод TON (testnet) поверх демо `0.2`–`0.3`, Stars `XTR` sandbox, магазин косметики SPK (`43–48`) | Частично: серверный SPK ledger, пакеты, каталог, покупка, equipment, Stars orders/invoice/`pre_checkout`/`successful_payment`/refund/reconcile, Mini App UI `43–48`, автотесты идемпотентности Stars. Реальный TON Connect / testnet ещё нет |
| **D — Gifts** | Custody inventory + реальный Marketplace поверх UI-демо `0.7`, интеграционный spike Telegram Gifts | Запланировано (UI-демо готово) |
| **E — Администрирование** | RBAC (Super Admin / Finance / Moderator / Support), TOTP, аудит, SPARK adjustments, Stars refund, read-адаптеры игр/TON/Gifts, support tickets | Готово: `apps/admin` + `/v1/admin/*`, RBAC-тесты `401/403`. Live-движки игр/TON/Gifts по-прежнему demo/read-model |
| **F — Испытания** | Контрактные, нагрузочные и security-тесты, recovery drills, документация деплоя | Частично: `npm test` (SPK/Stars/RBAC/E2E А–Д), live invoice check, README/ADMIN/API. Нагрузка, security scan и recovery drills ещё нет |

---

## 8. Официальные источники
- [Telegram Bot API (Gifts)](https://core.telegram.org/bots/api)
- [Telegram Gifts API](https://core.telegram.org/api/gifts)
- [Telegram Stars Payments](https://core.telegram.org/bots/payments-stars)
- [TON Connect Overview](https://docs.ton.org/applications/ton-connect/overview)
- [Telegram Mini Apps `initData`](https://docs.telegram-mini-apps.com/platform/init-data)
