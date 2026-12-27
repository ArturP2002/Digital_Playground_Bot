import { useCallback, useEffect, useState } from 'react';
import { TonConnectUIProvider } from '@tonconnect/ui-react';
import { BallProvider } from './components/ball/BallProvider';
import { DuelProvider } from './components/duel/DuelProvider';
import { GiftsProvider } from './components/gifts/GiftsProvider';
import { RocketProvider } from './components/rocket/RocketProvider';
import { SparkProvider } from './components/spark/SparkProvider';
import { WalletProvider } from './components/wallet/WalletProvider';
import { SplashScreen } from './components/splash/SplashScreen';
import { BottomNav, type NavTabId } from './components/ui';
import { hydrateDemoRuntime } from './data/demoPersist';
import type { NotificationDeepLink } from './data/demoNotifications';
import {
  refreshLiveNotifications,
  startLiveNotificationsPolling,
  stopLiveNotificationsPolling,
} from './data/liveNotifications';
import {
  authenticateTelegram,
  fetchAdminAccess,
  fetchCurrentUser,
  getStoredSessionToken,
  type MeProfile,
} from './lib/api';
import {
  getTelegramInitData,
  getTelegramStartParam,
  initTelegramWebApp,
  type NormalizedTelegramUser,
} from './lib/telegram';
import { DashboardScreen } from './screens/DashboardScreen';
import { GamesScreen, type GamesFlow } from './screens/GamesScreen';
import { GiftsScreen, type GiftsInitialSection } from './screens/GiftsScreen';
import { NotificationsScreen } from './screens/NotificationsScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { SparkScreen } from './screens/SparkScreen';
import { WalletScreen } from './screens/WalletScreen';
import { AdminMiniAppScreen } from './screens/AdminMiniAppScreen';

hydrateDemoRuntime();

/**
 * Предзагрузка ключевых 3D-ассетов главного экрана, чтобы при переходе
 * со SplashScreen карточки отображались мгновенно без мерцания.
 */
function preloadHomeAssets(): Promise<void> {
  const urls = [
    '/assets/home/hero-gift.webp',
    '/assets/home/rocket.webp',
    '/assets/home/duel.webp',
    '/assets/home/ball-wheel.webp',
    '/assets/home/gifts-collection.webp',
    '/assets/games/games-controller.webp',
    '/assets/profile/profile-trophy.webp',
    '/assets/profile/badge-master.webp',
    '/assets/profile/badge-rocket.webp',
    '/assets/profile/badge-heart.webp',
    '/assets/spark/spk-coin.svg?v=2',
    '/assets/cosmetics/neon-frame.svg?v=6',
    '/assets/cosmetics/cyan-frame.svg?v=6',
    '/assets/cosmetics/gold-frame.svg?v=6',
    '/assets/cosmetics/legend-title.svg?v=6',
    '/assets/cosmetics/rocket-badge.svg?v=6',
    '/assets/cosmetics/rocket-effect.svg?v=6',
    '/assets/cosmetics/spark-aura.svg?v=6',
    '/assets/cosmetics/vip-crown.svg?v=6',
    '/assets/cosmetics/light-wings.svg?v=6',
  ];

  return Promise.all(
    urls.map(
      (src) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => resolve();
          img.onerror = () => resolve();
          img.src = src;
        }),
    ),
  ).then(() => undefined);
}

/**
 * Плавная пауза, чтобы пользователь успел увидеть 2.5D-анимацию сцены загрузки.
 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function mapMeToUser(me: MeProfile): NormalizedTelegramUser {
  return {
    id: me.telegram_id,
    firstName: me.first_name,
    lastName: me.last_name ?? undefined,
    username: me.username ?? undefined,
    displayName: me.display_name,
    photoUrl: me.photo_url ?? undefined,
    isMock: false,
  };
}

export function App() {
  const [user, setUser] = useState<NormalizedTelegramUser | null>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [statusText, setStatusText] = useState('Подключение Telegram...');
  const [showSplash, setShowSplash] = useState(true);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<NavTabId>('home');
  const [gamesFlow, setGamesFlow] = useState<GamesFlow>('catalog');
  const [giftsSection, setGiftsSection] = useState<GiftsInitialSection>('catalog');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [sparkOpen, setSparkOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminAllowed, setAdminAllowed] = useState(false);
  const [duelInvite, setDuelInvite] = useState<string | null>(null);

  const selectTab = useCallback(
    (tab: NavTabId) => {
      setNotificationsOpen(false);
      setSparkOpen(false);
      setAdminOpen(false);
      // Сброс потока только при повторном входе на вкладку, не при тапе по уже активной.
      if (tab === 'games' && activeTab !== 'games') {
        setGamesFlow('catalog');
      }
      if (tab === 'gifts' && activeTab !== 'gifts') {
        setGiftsSection('catalog');
      }
      setActiveTab(tab);
    },
    [activeTab],
  );

  const openNotifications = useCallback(() => {
    setSparkOpen(false);
    setAdminOpen(false);
    setNotificationsOpen(true);
    setActiveTab('home');
  }, []);

  const closeNotifications = useCallback(() => {
    setNotificationsOpen(false);
  }, []);

  const openSpark = useCallback(() => {
    setNotificationsOpen(false);
    setAdminOpen(false);
    setSparkOpen(true);
  }, []);

  const closeSpark = useCallback(() => {
    setSparkOpen(false);
  }, []);

  const openAdmin = useCallback(() => {
    setNotificationsOpen(false);
    setSparkOpen(false);
    setAdminOpen(true);
  }, []);

  const closeAdmin = useCallback(() => {
    setAdminOpen(false);
  }, []);

  const followNotificationLink = useCallback((link: NotificationDeepLink) => {
    setNotificationsOpen(false);
    setSparkOpen(false);
    setAdminOpen(false);
    if (link.type === 'wallet') {
      setActiveTab('wallet');
      return;
    }
    if (link.type === 'gifts') {
      setGiftsSection('catalog');
      setActiveTab('gifts');
      return;
    }
    if (link.type === 'profile') {
      setActiveTab('profile');
      return;
    }
    if (link.type === 'game') {
      setGamesFlow(link.game);
      setActiveTab('games');
      return;
    }
    if (link.type === 'spark') {
      setSparkOpen(true);
    }
  }, []);

  const openGiftsInventory = useCallback(() => {
    setGiftsSection('inventory');
    setActiveTab('gifts');
  }, []);

  const openDuelFlow = useCallback(() => {
    setGamesFlow('duel');
    setActiveTab('games');
  }, []);

  const openRocketFlow = useCallback(() => {
    setGamesFlow('rocket');
    setActiveTab('games');
  }, []);

  const openBallFlow = useCallback(() => {
    setGamesFlow('ball');
    setActiveTab('games');
  }, []);

  useEffect(() => {
    let cancelled = false;
    let cleanupTelegram: (() => void) | undefined;

    async function initialize() {
      try {
        // Этап 1 (20%): инициализация Telegram WebApp SDK и fullscreen
        const tgResult = initTelegramWebApp();
        cleanupTelegram = tgResult.cleanup;
        if (cancelled) return;
        setUser(tgResult.user);
        setProgress(20);
        setStatusText('Синхронизация профиля...');

        // Этап 2 (45%): серверная сессия по подписанному initData и профиль /v1/me
        const initData = getTelegramInitData();
        if (tgResult.isTelegram) {
          if (!initData) {
            throw new Error('Нет данных Telegram');
          }
          await authenticateTelegram(initData);
          const token = getStoredSessionToken();
          if (!token) {
            throw new Error('Нет сессии');
          }
          const me = await fetchCurrentUser(token);
          if (cancelled) return;
          setUser(mapMeToUser(me));
          try {
            const allowed = await fetchAdminAccess(token);
            if (!cancelled) setAdminAllowed(allowed);
          } catch {
            if (!cancelled) setAdminAllowed(false);
          }
        } else {
          const apiBase = import.meta.env.VITE_API_URL || '/v1';
          const controller = new AbortController();
          const timeoutId = window.setTimeout(() => controller.abort(), 2500);
          try {
            await fetch(`${apiBase}/health`, { signal: controller.signal });
          } catch {
            // Локальный браузер без Telegram может работать в демо-режиме
          } finally {
            window.clearTimeout(timeoutId);
          }
          const storedToken = getStoredSessionToken();
          if (storedToken) {
            try {
              const me = await fetchCurrentUser(storedToken);
              if (!cancelled) setUser(mapMeToUser(me));
              const allowed = await fetchAdminAccess(storedToken);
              if (!cancelled) setAdminAllowed(allowed);
            } catch {
              if (!cancelled) setAdminAllowed(false);
            }
          }
        }
        if (cancelled) return;
        const startParam = getTelegramStartParam();
        if (startParam?.startsWith('duel_')) {
          setDuelInvite(startParam);
          setGamesFlow('duel');
          setActiveTab('games');
        } else if (startParam === 'n_wallet') {
          setActiveTab('wallet');
        } else if (startParam === 'n_gifts') {
          setGiftsSection('catalog');
          setActiveTab('gifts');
        } else if (startParam === 'n_rocket' || startParam === 'n_duel' || startParam === 'n_ball') {
          setGamesFlow(startParam.slice(2) as 'rocket' | 'duel' | 'ball');
          setActiveTab('games');
        } else if (startParam === 'n_profile') {
          setActiveTab('profile');
        } else if (startParam === 'n_spark') {
          setSparkOpen(true);
        }
        if (getStoredSessionToken()) {
          void refreshLiveNotifications().catch(() => undefined);
          startLiveNotificationsPolling();
        }
        if (cancelled) return;
        setProgress(45);
        setStatusText('Загрузка активов арены...');

        // Этап 3 (70%): предзагрузка 3D-ассетов главного экрана
        await Promise.all([preloadHomeAssets(), delay(650)]);
        if (cancelled) return;
        setProgress(70);
        setStatusText('Подготовка арены...');

        // Этап 4 (90%): финальная подготовка UI
        await delay(550);
        if (cancelled) return;
        setProgress(90);

        // Этап 5 (100%): дожидаемся кадра отрисовки и открываем главный экран
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => resolve());
        });
        await delay(280);
        if (cancelled) return;

        setProgress(100);
        setStatusText('Всё готово!');
        setReady(true);
      } catch {
        if (!cancelled) {
          setStartupError('Не удалось загрузить приложение. Проверьте соединение.');
        }
      }
    }

    void initialize();

    return () => {
      cancelled = true;
      cleanupTelegram?.();
      stopLiveNotificationsPolling();
    };
  }, []);

  const handleSplashComplete = useCallback(() => {
    setShowSplash(false);
  }, []);

  return (
    <>
      {showSplash && (
        <>
          <SplashScreen
            progress={progress}
            ready={ready}
            statusText={statusText}
            onComplete={handleSplashComplete}
          />

          {startupError && (
            <div className="startup-error" role="alert">
              <p>{startupError}</p>
              <button type="button" onClick={() => window.location.reload()}>
                Повторить загрузку
              </button>
            </div>
          )}
        </>
      )}

      <TonConnectUIProvider
        manifestUrl={`${window.location.origin}/tonconnect-manifest.json`}
        language="ru"
      >
      <SparkProvider enabled={!showSplash}>
      <WalletProvider enabled={!showSplash}>
      <DuelProvider enabled={!showSplash}>
      <RocketProvider enabled={!showSplash}>
      <BallProvider enabled={!showSplash}>
      <GiftsProvider enabled={!showSplash}>
      <div
        className="min-h-dvh w-full bg-[#0B0F24] text-[#F8F9FF]"
        style={{
          paddingTop: 'calc(var(--tg-safe-top, 0px) + var(--tg-content-safe-top, 0px))',
          paddingBottom: notificationsOpen || adminOpen
            ? 'calc(var(--tg-safe-bottom, 0px) + 16px)'
            : 'calc(var(--tg-safe-bottom, 0px) + 84px)',
        }}
      >
        {/* Защитный градиент под системной верхней панелью Telegram при прокрутке */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 z-30"
          style={{
            height: 'calc(var(--tg-safe-top, 0px) + var(--tg-content-safe-top, 0px) + 12px)',
            background:
              'linear-gradient(180deg, rgba(11, 15, 36, 0.96) 0%, rgba(11, 15, 36, 0.72) 68%, transparent 100%)',
          }}
        />

        {/* overflow-x: clip — без принудительного clip по Y (иначе 3D-ассеты поверх карточек обрезаются) */}
        <main className="w-full overflow-x-clip">
          {notificationsOpen ? (
            <NotificationsScreen
              onClose={closeNotifications}
              onFollowLink={followNotificationLink}
            />
          ) : adminOpen ? (
            <AdminMiniAppScreen onClose={closeAdmin} />
          ) : sparkOpen ? (
            <SparkScreen
              onClose={closeSpark}
              displayName={user?.displayName || 'Вы'}
              photoUrl={user?.photoUrl}
            />
          ) : (
            <>
              {activeTab === 'home' && (
                <DashboardScreen
                  user={user}
                  onNavigateTab={selectTab}
                  onOpenDuel={openDuelFlow}
                  onOpenRocket={openRocketFlow}
                  onOpenBall={openBallFlow}
                  onOpenNotifications={openNotifications}
                  onOpenSpark={openSpark}
                />
              )}
              {activeTab === 'games' && (
                <GamesScreen
                  onNavigateTab={selectTab}
                  initialFlow={gamesFlow}
                  onFlowChange={setGamesFlow}
                  duelInvite={duelInvite}
                />
              )}
              {activeTab === 'profile' && (
                <ProfileScreen
                  user={user}
                  onNavigateTab={selectTab}
                  onOpenGiftsInventory={openGiftsInventory}
                  onOpenSpark={openSpark}
                  onOpenAdmin={adminAllowed ? openAdmin : undefined}
                />
              )}
              {activeTab === 'wallet' && <WalletScreen />}
              {activeTab === 'gifts' && (
                <GiftsScreen
                  onNavigateTab={selectTab}
                  initialSection={giftsSection}
                />
              )}
            </>
          )}
        </main>

        {!notificationsOpen && !adminOpen ? (
          <BottomNav activeTab={activeTab} onSelect={selectTab} />
        ) : null}
      </div>
      </GiftsProvider>
      </BallProvider>
      </RocketProvider>
      </DuelProvider>
      </WalletProvider>
      </SparkProvider>
      </TonConnectUIProvider>
    </>
  );
}

export default App;
