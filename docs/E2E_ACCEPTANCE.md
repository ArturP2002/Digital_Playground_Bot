# Приёмка SPARK, Stars, Admin Panel, уведомлений и release hardening

Дата прогона: 27.12.2026.

Автотесты: `npm test` — 132/132 успешно.

Живой стенд: `npm run test:e2e:live` на `http://localhost:3000` — 15/15 успешно. Backend создал реальный Telegram Stars invoice (`https://t.me/$…`). Начисление выполнено через тот же внутренний контракт, которым пользуется бот после `successful_payment`. `getStarTransactions` вернул живые транзакции бота. После оплаты появилось серверное уведомление `SPARK начислены`. Админка показала заказ `paid`, ошибки outbox и расследование раунда, TON-операции и gift.

`npm run build` собрал Mini App, Admin, backend и бота. Проверка `scripts/check-tonconnect-manifest.mjs` прошла: опубликованный manifest без `localhost`. `npm run ops:reconcile` — `status=ok`, `mismatch_count=0`.

## Автотесты backend

| Проверка | Результат |
|---|---|
| SPK: гонка покупки, идемпотентность, нехватка баланса | успешно |
| Stars: успех, отмена, повтор webhook, неверная сумма, неизвестный заказ | успешно |
| Stars: два charge на один заказ, оплата после expiry/cancel, refund один раз | успешно |
| Stars: ошибка БД после платежа, reconcile, `/paysupport` | успешно |
| Notifications: список, mark-read, SPARK только после `successful_payment` | успешно |
| Outbox: retry временной ошибки Telegram и остановка при блокировке бота | успешно |
| Admin RBAC `401/403`, TOTP Finance | успешно |
| HTTP-сценарии А–Д | успешно |
| Toncenter HTTP 200 + `ok:false` и невалидный `result` не считаются пустой историей | успешно |
| Повторный indexer той же tx не двоит; вторая tx с тем же memo уходит в review | успешно |
| Индексатор после простоя больше окна скана обрабатывает каждый перевод один раз | успешно |
| Gap индексатора сохраняется и дочитывается backfill, в том числе на первом проходе | успешно |
| Ручное зачисление bounce запрещено; mismatch-депозит закрывается после ручного кредита | успешно |
| Bounce вывода, вернувшийся входящим на hot wallet, оставляет резерв в review | успешно |
| Параллельный broadcast вывода, bounce и stale `requires_review` без повторной отправки | успешно |
| WS-событие внутри транзакции не уходит клиенту при rollback | успешно |

## Сквозные сценарии ТЗ

| Сценарий | Что проверялось | Результат |
|---|---|---|
| **А** | Пакет Stars → invoice без начисления → `pre_checkout` без начисления → подтверждение оплаты → кошелёк → заказ `paid` в админке | успешно (HTTP E2E + live invoice) |
| **Б** | Нехватка SPK, покупка рамки, списание, инвентарь, экипировка, чужой инвентарь пуст, повторный вход сохраняет покупку | успешно |
| **В** | Админ создаёт и публикует пакет и товар → они видны в Mini App API → покупка → snapshot цены → история и аудит | успешно |
| **Г** | Повторный `successful_payment` с тем же `telegram_payment_charge_id` не начисляет второй раз | успешно |
| **Д** | Refund один раз, `refund_reversal` в истории, баланс `≥ 0`; при потраченных SPK — `requires_review` | успешно |

Отмена неоплаченного заказа SPARK не начисляет. Открытие invoice в Mini App без Telegram Pay баланс SPK не меняет.

## Release hardening: что закрыто кодом

- Production/staging TON Connect manifest собирается только из боевого HTTPS `PUBLIC_ORIGIN`. Пустой или localhost origin не стартует web-контейнер.
- Toncenter `ok !== true` или не-массив `result` бросает ошибку; worker повторяет tick.
- Все входящие TON tx пишутся в `ton_incoming_transfers` с unique `tx_hash`. Повтор memo, пустой memo, неизвестный memo и расхождение суммы/адреса идут в review без автозачисления.
- Исходящие выводы сериализуются lock hot wallet. Зависшие `submitted`/`requires_review` не переотправляются. Bounce не разблокирует резерв.
- Индексатор хранит раздельные курсоры incoming/outgoing. Gap пишется даже на первом проходе; дыра дочитывается backfill. Курсор не двигается вперёд молча.
- WS-события из транзакции публикуются после commit. Backend остаётся одной репликой: Redis Pub/Sub не включён.
- Gifts: `MANUAL_REVIEW` без фейкового успеха. Операционная схема: [`GIFTS_MANUAL_REVIEW.md`](./GIFTS_MANUAL_REVIEW.md).

## Живая приёмка testnet / Telegram

| Проверка | Результат |
|---|---|
| `/v1/health` и `/v1/health/ready` | ok, Postgres/Redis/ledger reconcile ok, `TON_NETWORK=testnet` |
| Dev manifest Mini App на `:5174` | Vite отдал origin текущего Host |
| HTTPS ngrok Mini App | `https://6693-131-123-42-174.ngrok-free.app/tonconnect-manifest.json` без localhost, HTTPS origin туннеля |
| TON Connect внутри Telegram на реальном HTTPS-домене | не закрыто этим прогоном: нужен ручной вход из клиента Telegram |
| Индексатор депозитов | курсор записан, `gap=false`, `dp_ton_scan_gap=0` |
| Баланс testnet deposit-адреса | `0` nanotons. Кошелёк не пополнен faucet/ручным переводом |
| Testnet-депозит зачисляется один раз; повтор memo в review | покрыто автотестами на fake chain; живой платёж не отправлялся из-за нулевого баланса |
| Testnet-вывод: отправка, подтверждение, сверка баланса | не выполнялся: нет testnet TON на hot wallet |
| Два телефона в Дуэли | не выполнялось: нужны два живых Telegram-клиента |
| Ракета после потери сети возвращает тот же серверный раунд | не выполнялось в Telegram-клиенте |
| Jackpot Шара переживает рестарт backend | покрыто автотестом `ops` recovery; живой рестарт в Telegram не гонялся отдельно |
| Gifts `getMe` | `can_connect_to_business=false`. Автоматический custody недоступен |
| Gifts `MANUAL_REVIEW` без фейкового успеха | схема зафиксирована; живой unique gift на кастодиана не принимался |
| Stars invoice на стенде | live invoice создан; Pay в клиенте Telegram остаётся ручным шагом |
| Stars refund живого charge | live refund не вызывался |
| Рестарт backend + `ops:reconcile` | reconcile ok после hardening-миграции |
| Restore из бэкапа на staging | не выполнялся в этом прогоне |
| RBAC админки | автотесты `401/403`; desktop login открывается |

Статус «готово к mainnet с реальными активами» не ставится.

## Ручной шаг в Telegram

Полный клиентский путь Mini App → `Telegram.WebApp.openInvoice` → Pay в Telegram остаётся ручным шагом: его нельзя закрыть без нажатия Pay в клиенте.

Чтобы повторить ручной шаг:

1. `npm run infra:up && npm run db:migrate`
2. `npm run dev:backend && npm run dev:mini-app && npm run dev:bot`
3. Поднять HTTPS на порт Mini App, записать URL в `MINI_APP_URL`, перезапустить бота
4. Пополнить testnet deposit/hot wallet faucet или ручным переводом
5. В Telegram открыть Mini App → TON Connect на HTTPS origin → депозит с memo → проверить одно зачисление
6. Повторить платёж с тем же memo и убедиться, что второй перевод в Finance → review
7. Сделать testnet-вывод и сверить цепь/баланс
8. SPARK → купить пакет → оплатить Stars

Закрытие окна оплаты без Pay не должно менять баланс.

## Известные ограничения прогона

- Локальный браузер без `initData` оставляет игры, Gifts и уведомления в demo. Кошелёк на `/balance` в этом прогоне показал серверный `0.00 TON`.
- Live refund Stars на фиктивный `telegram_payment_charge_id` не вызывался: Telegram отклонил бы неизвестный charge. Refund покрыт автотестами с подменой клиента Telegram.
- Исходящие DM тестовым пользователям, которые не открывали бота, получают `chat not found` и остаются в retry, пока не исчерпан лимит попыток. `blocked` ставится только при реальной блокировке бота или деактивации аккаунта.
- Mainnet, KYC/AML и юридический запуск остаются закрытым gate.
