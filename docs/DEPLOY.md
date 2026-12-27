# Production, staging и gate перед mainnet

Реальные TON-ставки на mainnet не открываются, пока не проверены хранение активов и применимое право. До этого контур работает на testnet.

## CI

На pull request GitHub Actions поднимает Postgres/Redis и запускает `npm test` плюс `npm run build`. После сборки CI проверяет, что опубликованный TON Connect manifest не содержит `localhost`. Workflow: [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).

Статический [`apps/mini-app/public/tonconnect-manifest.json`](../apps/mini-app/public/tonconnect-manifest.json) больше не указывает на localhost. Dev/preview Vite переписывает manifest по `Host`. Production/staging контейнер пишет manifest только из боевого HTTPS `PUBLIC_ORIGIN`; пустой, HTTP или localhost origin останавливает контейнер.

## Окружения

| Контур | Файл | `NODE_ENV` | TON |
|---|---|---|---|
| local/dev | `.env` | пустой / `development` | testnet |
| staging | `.env.staging` | `staging` | testnet |
| production | `.env.production` | `production` | testnet до gate |

Шаблоны: [`deploy/env.staging.example`](../deploy/env.staging.example), [`deploy/env.production.example`](../deploy/env.production.example). Секреты в git не попадают.

В staging/production backend отвергает `SEED_DEMO`, `TON_FAKE_CHAIN`, `GIFT_FAKE_CUSTODY`, `NOTIFICATION_FAKE_DM`, пустой `CORS_ORIGIN`, placeholder-секреты и Redis без пароля. `MINI_APP_URL` должен быть боевым HTTPS URL. Для TON workers нужны `TON_DEPOSIT_ADDRESS` и `TON_HOT_WALLET_MNEMONIC`.

## Запуск закрытого контура

Postgres и Redis не публикуют порты наружу. HTTPS терминирует Caddy, `/v1` проксируется во внутренний backend. `TRUST_PROXY=2`, потому что перед API стоят Caddy и nginx.

```bash
cp deploy/env.production.example .env.production
# заполните секреты, PUBLIC_HOST, REDIS_PASSWORD и testnet-кошелёк

docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
```

Проверки:

- `GET /v1/health` и `GET /v1/health/ready`
- `GET /v1/metrics` только из внутренней сети; снаружи nginx отвечает deny. Если задан `METRICS_TOKEN`, нужен заголовок `X-Metrics-Token`.

Контейнеры перезапускаются через `restart: unless-stopped`. Workers живут в процессе backend и поднимаются вместе с ним. `ledger_daily_reconcile` выполняется сразу при старте и дальше по интервалу.

Backend до отдельного решения работает **одной репликой**. WebSocket-события живут в памяти процесса; Redis Pub/Sub в этот этап не входит. Нельзя масштабировать API простым увеличением числа реплик: клиенты на другой реплике не получат live-события.

## Бэкапы и recovery

Локально скрипты читают `.env` и `DATABASE_URL`. Production Compose включается явно:

```bash
npm run ops:backup
BACKUP_TARGET=compose npm run ops:backup
npm run ops:restore -- backups/digital_playground_YYYYMMDDTHHMMSSZ.sql.gz
RESTORE_TARGET=compose npm run ops:restore -- backups/digital_playground_YYYYMMDDTHHMMSSZ.sql.gz
npm run ops:reconcile
npm run ops:recovery-drill
```

Restore пересоздаёт целевую базу и заливает dump. `ledger_daily_reconcile` сверяет двойную запись TON/SPK, пустые ledger-транзакции, кэш кошельков и jackpot. Расхождение попадает в `/v1/admin/ops/errors`. `npm run ops:reconcile` завершается кодом `2`, если есть mismatch. После restore сначала сверка, потом трафик. Recovery drill снимает dump, восстанавливает его в отдельную базу и сверяет ledger. Исторические demo-строки на локальной БД тоже считаются расхождением и требуют разбора, а не правки баланса с клиента.

## Нагрузка

Автотест в `npm test` параллельно резервирует выводы и создаёт дуэли, затем сверяет ledger.

```bash
npm run test:load
```

Живой прогон против поднятого backend:

```bash
npm run ops:load
```

При `TON_FAKE_CHAIN=1` скрипт сам пополняет тестовые аккаунты через ledger. На testnet без fake chain аккаунты должны быть заранее пополнены.

## Mainnet gate

`TON_NETWORK=mainnet` недостаточно. Backend стартует только если одновременно заданы:

- `MAINNET_GATE=open`
- `MAINNET_LEGAL_APPROVED=1`
- `MAINNET_CUSTODY_VERIFIED=1`

Даже после этих флагов запуск mainnet остаётся отдельным решением: KYC/AML, правовой режим и проверка хранения активов в этот этап не входят и не считаются закрытыми.
