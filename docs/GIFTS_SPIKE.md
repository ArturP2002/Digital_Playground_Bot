# Spike: Telegram Gifts custody

Проверка на живом Bot API для `@DigitalPlaygroundGameBot` 27.12.2026. Секреты в отчёт не входят.

## Что умеет текущий бот

| Метод | Результат |
|---|---|
| `getMe` | `username=DigitalPlaygroundGameBot`, `can_connect_to_business=false` |
| `getAvailableGifts` | 11 обычных подарков |
| `getUniqueGift('PlushPepe-1')` | Успех: `Plush Pepe #1`, уникальный ID = `UniqueGift.name` |
| `getUserGifts` / `getChatGifts` бота | 0 подарков |
| `getUserGifts` админ-пользователя | 1 regular gift, 0 unique |
| `getBusinessAccountGifts` | `business connection not found` |
| `transferGift` | `business connection not found` |
| `getUpdates` | Нет `business_connection` |

## Выводы для custody

- Уникальный collectible учитывается по `telegram_unique_id` (`UniqueGift.name`, например `PlushPepe-1`). Одинаковые названия не стакаются.
- `owned_gift_id` появляется только у подарков business-аккаунта. Без него автоматический `transferGift` невозможен.
- Автоматический deposit-in и withdraw-out требуют:
  1. бота с `can_connect_to_business=true`;
  2. подключённый кастодиальный business-аккаунт;
  3. права `can_view_gifts_and_stars` и `can_transfer_and_upgrade_gifts`;
  4. при платной передаче ещё `can_transfer_stars` и утверждённый `gift_transfer_stars_policy`.
- Пока этих условий нет, депозит и вывод уходят в `MANUAL_REVIEW`. Платформа не имитирует успешный transfer.
- `getUniqueGift` подтверждает существование экземпляра, но не доказывает, что он уже у кастодиана. Сбой Telegram больше не маскируется под «Gift не найден».
- Gift с `is_from_blockchain` нельзя автоматически принять в custody: создаётся заявка `MANUAL_REVIEW`.
- Автозачисление возможно только если `OwnedGiftUnique.sender_user` совпадает с Telegram ID автора депозита.

## Как это закрыто в коде

- Внутренние сделки (листинг, оффер, обмен, аукцион) меняют владельца на сервере, пока Gift остаётся у кастодиана.
- Telegram transfer нужен только для ввода и вывода.
- `GIFT_BUSINESS_CONNECTION_ID` включает живой business-адаптер.
- `GIFT_FAKE_CUSTODY=1` только для автотестов.
- `marketplace_fee_bps` и `auction_fee_bps` зафиксированы как `0` до отдельного решения. Игровые `4%` не копируются.
- Пользователь может отменить депозит `MANUAL_REVIEW` и вывод, если `transferGift` ещё не вызывался.
- Пока `can_connect_to_business=false`, повторный spike имеет смысл только при новом боте с business-доступом и кастодиальном аккаунте. Операционная схема ручного ввода/вывода: [`docs/GIFTS_MANUAL_REVIEW.md`](./GIFTS_MANUAL_REVIEW.md). `GIFT_BUSINESS_CONNECTION_ID` сам по себе этот пункт не закрывает.
