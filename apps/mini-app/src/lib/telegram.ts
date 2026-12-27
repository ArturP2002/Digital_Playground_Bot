/**
 * Интеграция с Telegram WebApp SDK (fullscreen, safe area, fallback для локального браузера).
 */

export interface TelegramSafeAreaInset {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface TelegramWebAppUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
  is_premium?: boolean;
}

export interface TelegramHapticFeedback {
  impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
  notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
  selectionChanged: () => void;
}

export interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: {
    user?: TelegramWebAppUser;
    start_param?: string;
  };
  version: string;
  platform: string;
  colorScheme: 'light' | 'dark';
  isExpanded: boolean;
  isFullscreen?: boolean;
  viewportHeight: number;
  viewportStableHeight: number;
  safeAreaInset?: TelegramSafeAreaInset;
  contentSafeAreaInset?: TelegramSafeAreaInset;
  HapticFeedback?: TelegramHapticFeedback;
  ready: () => void;
  expand: () => void;
  requestFullscreen?: () => void;
  exitFullscreen?: () => void;
  disableVerticalSwipes?: () => void;
  enableVerticalSwipes?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  BackButton?: {
    isVisible: boolean;
    show: () => void;
    hide: () => void;
    onClick: (callback: () => void) => void;
    offClick: (callback: () => void) => void;
  };
  openInvoice?: (url: string, callback?: (status: string) => void) => void;
  onEvent: (eventType: string, eventHandler: () => void) => void;
  offEvent: (eventType: string, eventHandler: () => void) => void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

export interface NormalizedTelegramUser {
  id: number;
  firstName: string;
  lastName?: string;
  username?: string;
  displayName: string;
  photoUrl?: string;
  isMock: boolean;
}

export interface TelegramInitResult {
  isTelegram: boolean;
  isFullscreen: boolean;
  platform: string;
  user: NormalizedTelegramUser;
  cleanup: () => void;
}

const APP_BG_COLOR = '#0B0F24';

const FALLBACK_USER: NormalizedTelegramUser = {
  id: 1024,
  firstName: 'Игрок',
  username: 'player_1024',
  displayName: 'Игрок #1024',
  isMock: true,
};

/**
 * Возвращает экземпляр Telegram WebApp, если приложение открыто внутри Telegram.
 */
export function getTelegramWebApp(): TelegramWebApp | null {
  const webApp = window.Telegram?.WebApp;
  if (!webApp) {
    return null;
  }
  // В обычном браузере скрипт telegram-web-app.js создаёт заглушку с platform === 'unknown' и пустым initData
  const hasTelegramContext = Boolean(webApp.initData) || webApp.platform !== 'unknown';
  return hasTelegramContext ? webApp : null;
}

/**
 * Возвращает подписанную строку initData. Для серверной авторизации нельзя использовать initDataUnsafe.
 */
export function getTelegramInitData(): string | null {
  const raw = getTelegramWebApp()?.initData?.trim();
  return raw ? raw : null;
}

/** start_param из Telegram Mini App или query (`tgWebAppStartParam` / `startapp`). */
export function getTelegramStartParam(): string | null {
  const fromUnsafe = getTelegramWebApp()?.initDataUnsafe?.start_param?.trim();
  if (fromUnsafe) return fromUnsafe;
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('tgWebAppStartParam') || params.get('startapp') || params.get('start_param');
    if (fromQuery?.trim()) return fromQuery.trim();
  } catch {
    // ignore
  }
  const hash = window.location.hash.replace(/^#/, '').trim();
  if (hash.startsWith('duel_') || hash.startsWith('n_')) return hash;
  return null;
}

/**
 * Возвращает нормализованные данные пользователя Telegram или мок-профиль для локальной разработки.
 * После появления серверной сессии UI должен брать профиль из `/v1/me`.
 */
export function getTelegramUser(): NormalizedTelegramUser {
  const webApp = getTelegramWebApp();
  const tgUser = webApp?.initDataUnsafe?.user;

  if (!tgUser) {
    return FALLBACK_USER;
  }

  const displayName =
    tgUser.first_name?.trim() ||
    (tgUser.username ? `@${tgUser.username}` : `Игрок #${tgUser.id}`);

  return {
    id: tgUser.id,
    firstName: tgUser.first_name,
    lastName: tgUser.last_name,
    username: tgUser.username,
    displayName,
    photoUrl: tgUser.photo_url,
    isMock: false,
  };
}

/**
 * Пробрасывает актуальные отступы safeArea и contentSafeArea в CSS-переменные :root.
 */
function syncSafeAreaCssVars(webApp: TelegramWebApp): void {
  const root = document.documentElement;

  if (webApp.safeAreaInset) {
    root.style.setProperty('--tg-safe-top', `${webApp.safeAreaInset.top}px`);
    root.style.setProperty('--tg-safe-bottom', `${webApp.safeAreaInset.bottom}px`);
  }

  if (webApp.contentSafeAreaInset) {
    root.style.setProperty('--tg-content-safe-top', `${webApp.contentSafeAreaInset.top}px`);
    root.style.setProperty('--tg-content-safe-bottom', `${webApp.contentSafeAreaInset.bottom}px`);
  }

  if (webApp.viewportStableHeight > 0) {
    root.style.setProperty('--tg-viewport-height', `${webApp.viewportStableHeight}px`);
  }
}

/**
 * Инициализирует Telegram Mini App в полноэкранном режиме с fallback для старых клиентов и браузера.
 */
export function initTelegramWebApp(): TelegramInitResult {
  const webApp = getTelegramWebApp();

  if (!webApp) {
    console.info('[Telegram SDK] Запуск в локальном браузере: активирован fallback-режим.');
    return {
      isTelegram: false,
      isFullscreen: false,
      platform: 'browser',
      user: FALLBACK_USER,
      cleanup: () => {},
    };
  }

  try {
    webApp.ready();
    webApp.expand();
    webApp.disableVerticalSwipes?.();
    webApp.setHeaderColor?.(APP_BG_COLOR);
    webApp.setBackgroundColor?.(APP_BG_COLOR);
    webApp.setBottomBarColor?.(APP_BG_COLOR);

    if (typeof webApp.requestFullscreen === 'function') {
      try {
        webApp.requestFullscreen();
      } catch (err) {
        console.warn('[Telegram SDK] requestFullscreen недоступен в текущей версии клиента:', err);
      }
    }
  } catch (err) {
    console.warn('[Telegram SDK] Ошибка при инициализации WebApp:', err);
  }

  const handleMetricsChange = () => {
    syncSafeAreaCssVars(webApp);
  };

  syncSafeAreaCssVars(webApp);

  webApp.onEvent('safeAreaChanged', handleMetricsChange);
  webApp.onEvent('contentSafeAreaChanged', handleMetricsChange);
  webApp.onEvent('viewportChanged', handleMetricsChange);
  webApp.onEvent('fullscreenChanged', handleMetricsChange);

  console.info(
    `[Telegram SDK] Инициализирован (platform=${webApp.platform}, version=${webApp.version}, fullscreen=${Boolean(webApp.isFullscreen)}).`,
  );

  return {
    isTelegram: true,
    isFullscreen: Boolean(webApp.isFullscreen),
    platform: webApp.platform,
    user: getTelegramUser(),
    cleanup: () => {
      webApp.offEvent('safeAreaChanged', handleMetricsChange);
      webApp.offEvent('contentSafeAreaChanged', handleMetricsChange);
      webApp.offEvent('viewportChanged', handleMetricsChange);
      webApp.offEvent('fullscreenChanged', handleMetricsChange);
    },
  };
}

/**
 * Показывает или скрывает нативную кнопку «Назад» Telegram на внутренних экранах.
 * Возвращает функцию очистки, которую нужно вызвать при уходе с экрана.
 */
export function setTelegramBackButton(visible: boolean, onClick?: () => void): () => void {
  const backButton = getTelegramWebApp()?.BackButton;
  if (!backButton) {
    return () => {};
  }

  const handleClick = () => {
    onClick?.();
  };

  try {
    if (visible && onClick) {
      backButton.onClick(handleClick);
      backButton.show();
    } else {
      backButton.hide();
    }
  } catch {
    // Старые клиенты могут не поддерживать BackButton
  }

  return () => {
    try {
      backButton.offClick(handleClick);
      backButton.hide();
    } catch {
      // Игнорируем ошибки скрытия на устаревших клиентах
    }
  };
}

export type TelegramInvoiceStatus = 'paid' | 'cancelled' | 'failed' | 'pending' | 'unavailable';

/**
 * Открывает нативный Telegram Stars invoice.
 * Callback клиента не начисляет SPK — статус заказа всегда читается с backend.
 */
export function openTelegramInvoice(invoiceUrl: string): Promise<TelegramInvoiceStatus> {
  const webApp = getTelegramWebApp();
  if (!webApp?.openInvoice) {
    return Promise.resolve('unavailable');
  }

  return new Promise((resolve) => {
    let settled = false;
    let timeoutId = 0;
    const finish = (status: TelegramInvoiceStatus) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      resolve(status);
    };
    timeoutId = window.setTimeout(() => finish('pending'), 120_000);

    try {
      webApp.openInvoice?.(invoiceUrl, (status) => {
        if (status === 'paid' || status === 'cancelled' || status === 'failed' || status === 'pending') {
          finish(status);
          return;
        }
        finish('failed');
      });
    } catch {
      finish('failed');
    }
  });
}

/**
 * Вызывает лёгкий тактильный отклик (HapticFeedback), если он поддерживается клиентом.
 */
export function triggerHaptic(type: 'light' | 'medium' | 'selection' = 'light'): void {
  const haptic = getTelegramWebApp()?.HapticFeedback;
  if (!haptic) return;

  try {
    if (type === 'selection') {
      haptic.selectionChanged();
    } else {
      haptic.impactOccurred(type);
    }
  } catch {
    // Игнорируем на платформах без поддержки виброотклика
  }
}
