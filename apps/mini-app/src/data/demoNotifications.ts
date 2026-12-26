/**
 * Демо-store центра уведомлений (экраны 3–4).
 * Живые события игр, кошелька, Gifts и SPARK пишутся через pushDemoNotification.
 * Контрактные формы под будущие GET /v1/notifications и mark-read.
 */

import { useSyncExternalStore } from 'react';
import { scheduleDemoPersist } from './demoPersist';

export type NotificationKind = 'game' | 'wallet' | 'gift' | 'system';

export type NotificationDeepLink =
  | { type: 'none' }
  | { type: 'wallet' }
  | { type: 'gifts' }
  | { type: 'game'; game: 'rocket' | 'duel' | 'ball' }
  | { type: 'profile' }
  | { type: 'spark' };

export interface DemoNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  /** Короткий превью в списке. */
  preview: string;
  /** Полный текст на экране деталей. */
  body: string;
  timeLabel: string;
  createdAt: string;
  read: boolean;
  deepLink: NotificationDeepLink;
  /** Опциональная сумма / метка для UI. */
  metaLabel?: string;
}

export type NotificationFilter = 'all' | 'unread' | NotificationKind;

type Listener = () => void;

const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((l) => l());
}

function hoursAgoIso(hours: number): string {
  return new Date(Date.now() - hours * 3600_000).toISOString();
}

function createSeed(): DemoNotification[] {
  return [
    {
      id: 'n-duel-win',
      kind: 'game',
      title: 'Победа в Дуэли',
      preview: 'Вы выиграли 2.88 TON против NeonAce',
      body: 'Матч завершён одним исходом. Ваша ставка 2.00 TON, соперник 1.00 TON (шансы 66.67% / 33.33%). Призовой фонд после комиссии 4%: 2.88 TON зачислены на доступный баланс.',
      timeLabel: '2 мин назад',
      createdAt: hoursAgoIso(0.03),
      read: false,
      deepLink: { type: 'game', game: 'duel' },
      metaLabel: '+2.88 TON',
    },
    {
      id: 'n-rocket-cashout',
      kind: 'game',
      title: 'Фиксация в Ракете принята',
      preview: 'Коэффициент веса ×1.86 · ждём расчёт банка',
      body: 'Однократная фиксация принята до остановки ракеты. Итоговая выплата — доля призового фонда по весу среди всех успешных фиксаций, а не «ставка × множитель». Новая ставка во время полёта недоступна.',
      timeLabel: '18 мин назад',
      createdAt: hoursAgoIso(0.3),
      read: false,
      deepLink: { type: 'game', game: 'rocket' },
      metaLabel: '×1.86',
    },
    {
      id: 'n-ball-jackpot',
      kind: 'game',
      title: 'Джекпот перенесён',
      preview: 'Сектор 4 · никто не угадал · банк растёт',
      body: 'В раунде «Игры с шаром» выпал сектор 4 без ставок на него. Выплат нет: призовой фонд после комиссии с новых ставок перенесён в банк джекпота. Комиссия 4% на переносимый джекпот повторно не начисляется.',
      timeLabel: '1 ч назад',
      createdAt: hoursAgoIso(1),
      read: false,
      deepLink: { type: 'game', game: 'ball' },
      metaLabel: 'Джекпот',
    },
    {
      id: 'n-deposit',
      kind: 'wallet',
      title: 'Пополнение подтверждено',
      preview: '+5.00 TON зачислены на доступный баланс',
      body: 'Заявка на пополнение выполнена (демо). Сумма 5.00 TON зачислена на доступный баланс в целых нанотоннах. Минимум пополнения — 1 TON. Реальная служба подтверждения сети подключится позже.',
      timeLabel: '3 ч назад',
      createdAt: hoursAgoIso(3),
      read: true,
      deepLink: { type: 'wallet' },
      metaLabel: '+5.00 TON',
    },
    {
      id: 'n-gift-offer',
      kind: 'gift',
      title: 'Новое предложение на подарок',
      preview: 'Хрустальное сердце · предложение 8.50 TON',
      body: 'На ваш лот «Хрустальное сердце» (#CH-12044) поступило предложение на 8.50 TON. Подарок учитывается по уникальному идентификатору и не склеивается с одинаковыми экземплярами. Комиссия маркетплейса ещё не утверждена и не путается с игровой комиссией 4%.',
      timeLabel: 'Вчера',
      createdAt: hoursAgoIso(22),
      read: true,
      deepLink: { type: 'gifts' },
      metaLabel: '8.50 TON',
    },
    {
      id: 'n-withdraw-pending',
      kind: 'wallet',
      title: 'Вывод в обработке',
      preview: '1.00 TON · статус «в обработке»',
      body: 'Заявка на вывод 1.00 TON создана с ключом защиты от повтора (демо). Средства в резерве до подтверждения. В рабочей среде подпись транзакции выполняется вне публичного интерфейса сервера.',
      timeLabel: 'Вчера',
      createdAt: hoursAgoIso(26),
      read: true,
      deepLink: { type: 'wallet' },
      metaLabel: 'В обработке',
    },
    {
      id: 'n-system-fair',
      kind: 'system',
      title: 'Проверка честности доступна',
      preview: 'Проверьте честность последнего раунда Ракеты',
      body: 'Для завершённых раундов опубликованы контрольная сумма фиксации и секрет. Администратор не может изменить исход завершённого раунда. Откройте историю игры → Честность.',
      timeLabel: '2 дня назад',
      createdAt: hoursAgoIso(48),
      read: true,
      deepLink: { type: 'game', game: 'rocket' },
    },
  ];
}

const MAX_NOTIFICATIONS = 80;
let notificationSeq = 0;

let state: { items: DemoNotification[] } = {
  items: createSeed(),
};

export interface PushDemoNotificationInput {
  id?: string;
  kind: NotificationKind;
  title: string;
  preview: string;
  body: string;
  deepLink?: NotificationDeepLink;
  metaLabel?: string;
}

/**
 * Добавляет живое уведомление в демо-центр.
 * Повтор с тем же id не создаёт дубль (settle / webhook / reload).
 */
export function pushDemoNotification(input: PushDemoNotificationInput): DemoNotification | null {
  if (input.id && state.items.some((item) => item.id === input.id)) {
    return null;
  }

  notificationSeq += 1;
  const item: DemoNotification = {
    id: input.id ?? `n-live-${Date.now().toString(36)}-${notificationSeq}`,
    kind: input.kind,
    title: input.title,
    preview: input.preview,
    body: input.body,
    timeLabel: 'Только что',
    createdAt: new Date().toISOString(),
    read: false,
    deepLink: input.deepLink ?? { type: 'none' },
    metaLabel: input.metaLabel,
  };

  setState({ items: [item, ...state.items].slice(0, MAX_NOTIFICATIONS) });
  return item;
}

function setState(next: { items: DemoNotification[] }) {
  state = next;
  emit();
  scheduleDemoPersist();
}

export interface DemoNotificationsPersistBlob {
  items: DemoNotification[];
}

export function getDemoNotificationsPersistBlob(): DemoNotificationsPersistBlob {
  return { items: state.items };
}

export function hydrateDemoNotificationsPersistBlob(blob: DemoNotificationsPersistBlob) {
  if (!blob || !Array.isArray(blob.items)) return;
  state = { items: blob.items };
  emit();
}

export function getDemoNotificationsSnapshot() {
  return state;
}

export function subscribeDemoNotifications(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDemoNotifications() {
  return useSyncExternalStore(
    subscribeDemoNotifications,
    getDemoNotificationsSnapshot,
    getDemoNotificationsSnapshot,
  );
}

export function getUnreadNotificationsCount(
  snapshot = state,
): number {
  return snapshot.items.filter((n) => !n.read).length;
}

export function listDemoNotifications(
  filter: NotificationFilter = 'all',
  snapshot = state,
): DemoNotification[] {
  const sorted = [...snapshot.items].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt),
  );
  if (filter === 'all') return sorted;
  if (filter === 'unread') return sorted.filter((n) => !n.read);
  return sorted.filter((n) => n.kind === filter);
}

export function getNotificationById(
  id: string,
  snapshot = state,
): DemoNotification | null {
  return snapshot.items.find((n) => n.id === id) ?? null;
}

export function markNotificationRead(id: string) {
  const items = state.items.map((n) =>
    n.id === id ? { ...n, read: true } : n,
  );
  setState({ items });
}

export function markAllNotificationsRead() {
  setState({
    items: state.items.map((n) => ({ ...n, read: true })),
  });
}

export function resetDemoNotifications() {
  setState({ items: createSeed() });
}
