/**
 * Серверный центр уведомлений после Telegram-сессии.
 * Demo без initData продолжает читать localStorage.
 */

import { useSyncExternalStore } from 'react';
import {
  fetchNotification,
  fetchNotifications,
  getStoredSessionToken,
  markAllLiveNotificationsRead,
  markLiveNotificationRead,
  type LiveNotification,
} from '../lib/api';
import type { DemoNotification, NotificationDeepLink, NotificationKind } from './demoNotifications';
import {
  getUnreadNotificationsCount,
  listDemoNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  useDemoNotifications,
  type NotificationFilter,
} from './demoNotifications';

type Listener = () => void;

const listeners = new Set<Listener>();
let liveItems: DemoNotification[] = [];
let liveUnread = 0;
let liveError: string | null = null;
let liveSnapshot: { items: DemoNotification[]; unread: number; error: string | null } = {
  items: liveItems,
  unread: liveUnread,
  error: liveError,
};
let pollTimer: number | null = null;

function emit() {
  liveSnapshot = { items: liveItems, unread: liveUnread, error: liveError };
  listeners.forEach((listener) => listener());
}

function isLiveNotifications(): boolean {
  return Boolean(getStoredSessionToken());
}

function parseDeepLink(raw: Record<string, unknown> | undefined): NotificationDeepLink {
  if (!raw || typeof raw.type !== 'string') return { type: 'none' };
  if (raw.type === 'wallet' || raw.type === 'gifts' || raw.type === 'profile' || raw.type === 'spark') {
    return { type: raw.type };
  }
  if (raw.type === 'game' && (raw.game === 'rocket' || raw.game === 'duel' || raw.game === 'ball')) {
    return { type: 'game', game: raw.game };
  }
  return { type: 'none' };
}

function relativeTimeLabel(iso: string): string {
  const deltaMs = Date.now() - Date.parse(iso);
  const minutes = Math.max(0, Math.round(deltaMs / 60_000));
  if (minutes < 1) return 'Только что';
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  return `${Math.round(hours / 24)} дн назад`;
}

function mapLive(row: LiveNotification): DemoNotification {
  return {
    id: row.id,
    kind: row.kind as NotificationKind,
    title: row.title,
    preview: row.preview,
    body: row.body,
    timeLabel: relativeTimeLabel(row.created_at),
    createdAt: row.created_at,
    read: row.read,
    deepLink: parseDeepLink(row.deep_link),
    metaLabel: row.meta_label ?? undefined,
  };
}

function liveErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Не удалось загрузить уведомления.';
}

export async function refreshLiveNotifications() {
  if (!isLiveNotifications()) return;
  try {
    const result = await fetchNotifications();
    liveItems = result.items.map(mapLive);
    liveUnread = result.unread_count;
    liveError = null;
    emit();
  } catch (error) {
    liveError = liveErrorMessage(error);
    emit();
    throw error;
  }
}

export async function ensureLiveNotification(id: string) {
  if (!isLiveNotifications()) return;
  if (liveItems.some((item) => item.id === id)) return;
  const row = await fetchNotification(id);
  liveItems = [mapLive(row), ...liveItems.filter((item) => item.id !== row.id)];
  emit();
}

export function startLiveNotificationsPolling() {
  if (!isLiveNotifications() || pollTimer != null) return;
  void refreshLiveNotifications().catch(() => undefined);
  pollTimer = window.setInterval(() => {
    void refreshLiveNotifications().catch(() => undefined);
  }, 8000);
}

export function stopLiveNotificationsPolling() {
  if (pollTimer != null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

function subscribeLive(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getLiveSnapshot() {
  return liveSnapshot;
}

export function useAppNotifications() {
  const demo = useDemoNotifications();
  const live = useSyncExternalStore(subscribeLive, getLiveSnapshot, getLiveSnapshot);
  if (isLiveNotifications()) {
    return {
      items: live.items,
      live: true as const,
      unread: live.unread,
      error: live.error,
    };
  }
  return {
    items: demo.items,
    live: false as const,
    unread: getUnreadNotificationsCount(demo),
    error: null,
  };
}

export function listAppNotifications(filter: NotificationFilter, items: DemoNotification[]) {
  return listDemoNotifications(filter, { items });
}

export function getAppNotificationById(id: string, items: DemoNotification[]) {
  return items.find((item) => item.id === id) ?? null;
}

export async function markAppNotificationRead(id: string) {
  if (isLiveNotifications()) {
    const current = liveItems.find((item) => item.id === id);
    await markLiveNotificationRead(id);
    liveItems = liveItems.map((item) => (item.id === id ? { ...item, read: true } : item));
    if (!current || !current.read) {
      liveUnread = Math.max(0, liveUnread - 1);
    }
    emit();
    return;
  }
  markNotificationRead(id);
}

export async function markAllAppNotificationsRead() {
  if (isLiveNotifications()) {
    await markAllLiveNotificationsRead();
    liveItems = liveItems.map((item) => ({ ...item, read: true }));
    liveUnread = 0;
    emit();
    return;
  }
  markAllNotificationsRead();
}
