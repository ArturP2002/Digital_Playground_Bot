# Ручная схема custody Gifts (`MANUAL_REVIEW`)

Автоматический Telegram transfer unique gifts текущему боту недоступен: `can_connect_to_business=false`. Релизный путь — честный `MANUAL_REVIEW`. Админка и worker не имитируют успешный transfer.

Повторный spike нужен только если появится бот с `can_connect_to_business=true` и подключённый business-аккаунт кастодиана. Один лишь `GIFT_BUSINESS_CONNECTION_ID` пункт не закрывает.

## Кто что делает

| Роль | Действие |
|---|---|
| Пользователь | Создаёт депозит или вывод unique gift в Mini App. Без business custody заявка сразу `MANUAL_REVIEW`. |
| Оператор custody | Принимает unique gift на кастодиальный Telegram-аккаунт или отправляет его пользователю вручную. |
| Finance / Super Admin | Сверяет заявку в админке Gifts. Успешный transfer не ставится кнопкой. |
| Support | Видит статус, не закрывает custody. |

## Депозит: что сверять

1. `telegram_unique_id` (`UniqueGift.name`), не название и не `x2`.
2. Telegram ID отправителя совпадает с автором заявки.
3. Gift реально появился у кастодиана: unique id, номер, владелец.
4. Gift не `is_from_blockchain`, если нет отдельного решения.
5. Внутренний экземпляр ещё не числится active у другого пользователя.

Закрытие заявки: после ручной сверки custody worker может активировать Gift только если business API подтвердил экземпляр у кастодиана и `sender_user`. Иначе заявка остаётся `MANUAL_REVIEW`. Пользователь может отменить открытую заявку.

## Вывод: что сверять

1. Тот же `telegram_unique_id`.
2. Gift залочен `gift_locks` и не продаётся параллельно.
3. Получатель — Telegram ID из заявки.
4. Если transfer платный, нужна утверждённая `gift_transfer_stars_policy`. Пока политика TBD, заявка остаётся `MANUAL_REVIEW`.

Закрытие: `done` только после подтверждённого Telegram transfer. Если `transferGift` ещё не вызывался, пользователь может отменить вывод. Неуспешный или недоступный API оставляет `MANUAL_REVIEW` / ошибку, без фейкового успеха.

## Чего админка не делает

- не назначает владельца в обход unique id;
- не помечает transfer успешным без факта custody;
- не стакает одинаковые подарки.
