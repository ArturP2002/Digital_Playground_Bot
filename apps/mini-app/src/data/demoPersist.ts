/**
 * Сохранение frontend-first демо-состояния между перезагрузками Mini App.
 * TON-кошелёк, игры, Gifts и уведомления живут в localStorage, пока нет серверного ledger.
 */

import {
  getDemoBallPersistBlob,
  hydrateDemoBallPersistBlob,
  recoverDemoBallAfterHydrate,
  type DemoBallPersistBlob,
} from './demoBall';
import {
  getDemoDuelPersistBlob,
  hydrateDemoDuelPersistBlob,
  recoverDemoDuelAfterHydrate,
  type DemoDuelPersistBlob,
} from './demoDuel';
import {
  getDemoGiftsPersistBlob,
  hydrateDemoGiftsPersistBlob,
  type DemoGiftsPersistBlob,
} from './demoGifts';
import {
  getDemoNotificationsPersistBlob,
  hydrateDemoNotificationsPersistBlob,
  type DemoNotificationsPersistBlob,
} from './demoNotifications';
import {
  getDemoRocketPersistBlob,
  hydrateDemoRocketPersistBlob,
  recoverDemoRocketAfterHydrate,
  type DemoRocketPersistBlob,
} from './demoRocket';
import {
  getDemoWalletPersistBlob,
  hydrateDemoWalletPersistBlob,
  type DemoWalletPersistBlob,
} from './demoWallet';

const STORAGE_KEY = 'dp_demo_runtime_v1';

interface DemoRuntimeBlob {
  version: 1;
  wallet: DemoWalletPersistBlob;
  rocket: DemoRocketPersistBlob;
  ball: DemoBallPersistBlob;
  duel: DemoDuelPersistBlob;
  gifts: DemoGiftsPersistBlob;
  notifications: DemoNotificationsPersistBlob;
}

let hydrating = false;
let persistQueued = false;
let persistBound = false;
let hydrated = false;

export function isDemoRuntimeHydrating(): boolean {
  return hydrating;
}

function collectRuntimeBlob(): DemoRuntimeBlob {
  return {
    version: 1,
    wallet: getDemoWalletPersistBlob(),
    rocket: getDemoRocketPersistBlob(),
    ball: getDemoBallPersistBlob(),
    duel: getDemoDuelPersistBlob(),
    gifts: getDemoGiftsPersistBlob(),
    notifications: getDemoNotificationsPersistBlob(),
  };
}

export function persistDemoRuntimeNow() {
  if (hydrating) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(collectRuntimeBlob()));
  } catch {
    // Quota / private mode: демо продолжит работать в памяти текущей сессии.
  }
}

export function scheduleDemoPersist() {
  if (hydrating || persistQueued) return;
  persistQueued = true;
  queueMicrotask(() => {
    persistQueued = false;
    persistDemoRuntimeNow();
  });
}

function bindPersistFlush() {
  if (persistBound || typeof window === 'undefined') return;
  persistBound = true;
  const flush = () => persistDemoRuntimeNow();
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readStoredBlob(): DemoRuntimeBlob | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== 1) return null;
    if (
      !isRecord(parsed.wallet) ||
      !isRecord(parsed.rocket) ||
      !isRecord(parsed.ball) ||
      !isRecord(parsed.duel) ||
      !isRecord(parsed.gifts) ||
      !isRecord(parsed.notifications)
    ) {
      return null;
    }
    return parsed as unknown as DemoRuntimeBlob;
  } catch {
    return null;
  }
}

/**
 * Восстанавливает демо-stores до первого рендера.
 * Незавершённые locked/running раунды добиваются, чтобы ставка не зависла в locked.
 */
export function hydrateDemoRuntime() {
  if (hydrated) return;
  hydrated = true;
  bindPersistFlush();

  const blob = readStoredBlob();
  if (!blob) return;

  hydrating = true;
  try {
    hydrateDemoWalletPersistBlob(blob.wallet);
    hydrateDemoRocketPersistBlob(blob.rocket);
    hydrateDemoBallPersistBlob(blob.ball);
    hydrateDemoDuelPersistBlob(blob.duel);
    hydrateDemoGiftsPersistBlob(blob.gifts);
    hydrateDemoNotificationsPersistBlob(blob.notifications);
  } catch {
    hydrating = false;
    return;
  }
  hydrating = false;

  recoverDemoRocketAfterHydrate();
  recoverDemoBallAfterHydrate();
  recoverDemoDuelAfterHydrate();
  persistDemoRuntimeNow();
}
