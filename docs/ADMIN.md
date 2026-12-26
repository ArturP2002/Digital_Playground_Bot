# Админ-панель Digital Playground

Основной вход — Telegram Mini App. Desktop UI на http://localhost:5175 сохранён.

## Вход из Mini App

1. Telegram ID аккаунта должен быть в `ADMIN_TELEGRAM_IDS`.
2. В Mini App откройте Профиль → Админ-панель. Пункт виден только после серверной проверки ID.
3. Дальше тот же логин: email, пароль, для Super Admin и Finance — TOTP.
4. Запросы из Mini App помечаются `X-Dp-Client: mini-app` и `X-Dp-User-Token`; без разрешённого Telegram ID сервер отвечает `401/403`.

## Вход в desktop

1. Откройте `/login`.
2. Введите email и пароль seed-админа.
3. Super Admin и Finance проходят TOTP: при первом входе сохраните секрет / QR, затем вводите 6-значный код.
4. Сессия хранится на сервере. Idle timeout и TTL задаются `ADMIN_IDLE_TIMEOUT_SEC` и `ADMIN_SESSION_TTL_SEC`.
5. Активные сессии можно отозвать в разделе «Безопасность».

Права проверяются на каждом `/v1/admin/*`. Общего флага `is_admin` нет.

## Роли

| Роль | Что доступно |
|---|---|
| Super Admin | Все разделы, каталог, refund, настройки, админы |
| Finance | Сводка, пользователи, TON read-model, SPARK, Stars refund, аудит |
| Moderator | Пользователи, игры (просмотр + maintenance), Gifts read-model |
| Support | Сводка, пользователи, тикеты, просмотр SPARK/Stars |

Support не делает refund. Moderator не корректирует SPARK и не видит TON-финансы.

## Разделы

- **Сводка** — пользователи, оборот SPARK, оплаченные Stars, открытые тикеты.
- **Пользователи** — поиск, карточка, ограничение статуса.
- **Игры** — read-model раундов Rocket/Duel/Ball, maintenance и остановка новых раундов. Исход раунда менять нельзя.
- **Финансы и TON** — read-model операций. Живой TON ledger ещё не на backend.
- **Подарки** — read-model с unique ID, без стака `x2`.
- **SPARK** — балансы, история, компенсационный credit/debit (сумма, причина, confirm). Суммы от порога `spk.admin_adjust_second_confirm_threshold` ждут второго администратора.
- **Каталог SPARK** — создание и публикация пакетов и косметики. Уже созданный Stars-заказ хранит snapshot цены.
- **Stars** — заказы, платежи, события webhook, refund. Вручную поставить `paid` и начислить SPK нельзя.
- **Поддержка** — тикеты `/paysupport`, связь с заказом и платежом.
- **Настройки** — версии правил. Новая комиссия не пересчитывает старые раунды.
- **Журнал** — append-only аудит финансовых и критических действий.

## Финансовые правила

- SPK начисляются после подтверждённого `successful_payment`, не после открытия invoice.
- Refund Stars доступен Finance и Super Admin.
- Если SPK уже потрачены, заказ уходит в `requires_review`, баланс не становится отрицательным.
- Ручные корректировки SPARK всегда идут отдельной ledger-проводкой с причиной и аудитом.
