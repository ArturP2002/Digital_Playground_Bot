const LABELS: Record<string, string> = {
  active: 'активен',
  restricted: 'ограничен',
  revoked: 'отозвана',
  failed: 'ошибка',
  paid: 'оплачен',
  created: 'создан',
  pending: 'ожидает',
  cancelled: 'отменён',
  expired: 'истёк',
  refunded: 'возвращён',
  requires_review: 'на проверке',
  unknown_order: 'заказ не найден',
  posted: 'проведено',
  pending_confirm: 'ждёт подтверждения',
  draft: 'черновик',
  published: 'опубликован',
  archived: 'в архиве',
  open: 'открыт',
  closed: 'закрыт',
  confirmed: 'подтверждено',
  reserved: 'в резерве',
  submitted: 'отправлено',
  success: 'успешно',
  done: 'выполнен',
  SETTLED: 'завершён',
  OPEN: 'открыт',
  RUNNING: 'идёт',
  LOCKED: 'закрыт для ставок',
  SETTLING: 'расчёт',
  CANCELLED: 'отменён',
  FAILED: 'ошибка',
  CREATED: 'создан',
  ACTIVE: 'на хранении',
  MANUAL_REVIEW: 'ручная проверка',
  LISTED: 'в продаже',
  AUCTION: 'на аукционе',
  SWAP: 'в обмене',
  none: 'нет',
  sold: 'продано',
  completed: 'завершено',
  declined: 'отклонено',
  maintenance: 'обслуживание',
  online: 'работает',
  credit: 'начисление',
  debit: 'списание',
  deposit: 'пополнение',
  withdrawal: 'вывод',
  game_fee: 'игровая комиссия',
  rocket: 'Ракета',
  duel: 'Дуэль',
  ball: 'Игра с шаром',
  super_admin: 'Супер-админ',
  finance_admin: 'Финансовый админ',
  moderator: 'Модератор',
  support: 'Поддержка',
  avatar_frame: 'рамка аватара',
  badge: 'значок',
  profile_effect: 'эффект профиля',
  animated_decoration: 'анимированное украшение',
  'spk.adjust.request': 'запрос корректировки SPARK',
  'spk.adjust.create': 'создание корректировки SPARK',
  'spk.adjust.post': 'проведение корректировки SPARK',
  'spk.adjust.cancel': 'отмена корректировки SPARK',
  'spk.package.create': 'создание пакета',
  'spk.package.update': 'изменение пакета',
  'spk.package.status': 'статус пакета',
  'spk.cosmetic.create': 'создание косметики',
  'spk.cosmetic.update': 'изменение косметики',
  'spk.cosmetic.status': 'статус косметики',
  'stars.refund': 'возврат Stars',
  'admin.totp.enable': 'включение двухфакторной проверки',
  'admin.logout': 'выход из системы',
  'admin.session.revoke': 'отзыв сессии',
  'admin.user.create': 'создание администратора',
  'admin.user.disable': 'отключение администратора',
  'admin.user.enable': 'включение администратора',
  'users.restrict': 'ограничение пользователя',
  'users.unrestrict': 'снятие ограничения',
  'games.maintenance': 'режим обслуживания игры',
  'support.ticket.update': 'обновление обращения',
  'settings.update': 'изменение настройки',
  user: 'пользователь',
  spk_adjustment: 'корректировка SPARK',
  spk_package: 'пакет SPARK',
  cosmetic: 'косметика',
  stars_order: 'заказ Stars',
  admin_user: 'администратор',
  admin_session: 'сессия',
  game: 'игра',
  ticket: 'обращение',
  platform_setting: 'настройка',
  order_created: 'заказ создан',
  order_cancelled: 'заказ отменён',
  invoice_created: 'счёт создан',
  invoice_failed: 'ошибка создания счёта',
  pre_checkout_received: 'получена предварительная проверка оплаты',
  pre_checkout_rejected: 'предварительная проверка оплаты отклонена',
  pre_checkout_accepted: 'предварительная проверка оплаты принята',
  successful_payment_received: 'успешная оплата',
  successful_payment_unknown_order: 'оплата по неизвестному заказу',
  purchase_credited: 'покупка зачислена',
  late_payment_credited: 'поздняя оплата зачислена',
  reconcile_missing_credit: 'сверка: зачисление восстановлено',
  paysupport_ticket: 'обращение по оплате',
  order_expired: 'заказ истёк',
  refund_requires_review: 'возврат требует проверки',
  refund_telegram_failed: 'ошибка возврата Telegram',
  refund_completed: 'возврат выполнен',
  stars_payment_reconcile: 'сверка платежа Stars',
  stars_payment_reconcile_telegram_error: 'ошибка сверки Telegram',
  'spk.refund_policy': 'Политика возврата SPARK',
  'spk.admin_adjust_second_confirm_threshold': 'Порог второго подтверждения корректировки',
  game_fee_bps: 'Игровая комиссия, сотые доли процента',
  'games.rocket.maintenance': 'Обслуживание: Ракета',
  'games.duel.maintenance': 'Обслуживание: Дуэль',
  'games.ball.maintenance': 'Обслуживание: Игра с шаром',
};

export function labelRu(value: string | null | undefined): string {
  if (!value) return '—';
  return LABELS[value] ?? LABELS[value.toLowerCase()] ?? value;
}

export function labelsRu(values: string[]): string {
  return values.map((value) => labelRu(value)).join(', ');
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('ru-RU');
}

const SETTING_FIELD_LABELS: Record<string, string> = {
  allow_negative_balance: 'разрешить отрицательный баланс',
  on_spent: 'если SPARK уже потрачены',
  enabled: 'включено',
  stop_new_rounds: 'остановка новых раундов',
  reason: 'причина',
};

export function formatSettingValue(value: unknown): string {
  if (value == null) return 'нет';
  if (typeof value === 'boolean') return value ? 'да' : 'нет';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    const mapped = labelRu(value);
    return mapped === value ? value : mapped;
  }
  if (Array.isArray(value)) return value.map((item) => formatSettingValue(item)).join(', ');
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, nested]) => `${SETTING_FIELD_LABELS[key] ?? labelRu(key)}: ${formatSettingValue(nested)}`)
      .join('; ');
  }
  return String(value);
}
