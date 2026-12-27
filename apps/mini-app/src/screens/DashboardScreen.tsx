import {
  ArrowUp,
  Bell,
  ChevronRight,
  Crown,
  Flame,
  Gamepad2,
  PlusCircle,
  Trophy,
} from 'lucide-react';
import { useState } from 'react';
import { CosmeticBadge } from '../components/spark/CosmeticBadge';
import { ProfileAvatarStage } from '../components/spark/ProfileAvatarStage';
import { useSpark } from '../components/spark/SparkProvider';
import {
  GlassCard,
  PlayerAvatar,
  PrimaryButton,
  SecondaryButton,
  VisualAsset,
  type NavTabId,
} from '../components/ui';
import { useAppNotifications } from '../data/liveNotifications';
import { useProfileStats } from '../data/liveProfile';
import { formatHeaderTonNanotons, useHeaderTonNanotons } from '../components/wallet/WalletProvider';
import { useDemoWallet } from '../data/demoWallet';
import { triggerHaptic, type NormalizedTelegramUser } from '../lib/telegram';

export interface DashboardScreenProps {
  user: NormalizedTelegramUser | null;
  onNavigateTab: (tab: NavTabId) => void;
  /** Быстрый вход в лобби Дуэли. */
  onOpenDuel?: () => void;
  /** Быстрый вход в лобби Ракеты. */
  onOpenRocket?: () => void;
  /** Быстрый вход в лобби «Игры с шаром». */
  onOpenBall?: () => void;
  /** Центр уведомлений (экраны 3–4). */
  onOpenNotifications?: () => void;
  /** Вход в SPARK / Stars / магазин улучшений. */
  onOpenSpark?: () => void;
}

/**
 * Иконка TON в светящемся голубом медальоне.
 */
function TonBadgeIcon() {
  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
      style={{
        background: 'linear-gradient(145deg, #27E2FF 0%, #0098EA 100%)',
        boxShadow: '0 0 18px -2px rgba(0, 209, 255, 0.72)',
      }}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none">
        <path
          d="M6.4 6.5H17.6C18.5 6.5 19.1 7.5 18.6 8.3L12.9 18.1C12.5 18.8 11.5 18.8 11.1 18.1L5.4 8.3C4.9 7.5 5.5 6.5 6.4 6.5Z"
          stroke="#F8F9FF"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M12 6.5V18.2" stroke="#F8F9FF" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/**
 * Главный экран Digital Playground (Дашборд).
 * Все 5 ключевых карточек используют 3D-ассеты в едином стиле Digital Playground.
 */
export function DashboardScreen({
  user,
  onNavigateTab,
  onOpenDuel,
  onOpenRocket,
  onOpenBall,
  onOpenNotifications,
  onOpenSpark,
}: DashboardScreenProps) {
  const [notice, setNotice] = useState<string | null>(null);
  const { availableNanotons: demoAvailable } = useDemoWallet();
  const availableNanotons = useHeaderTonNanotons(demoAvailable);
  const notifications = useAppNotifications();
  const unreadCount = notifications.unread;
  const displayName = user?.displayName ?? 'Игрок #1024';
  const spark = useSpark();
  const equippedBadge = spark.equipped.badge;
  const equippedDecoration = spark.equipped.animated_decoration;
  const stats = useProfileStats();

  const showNotice = (message: string) => {
    triggerHaptic('light');
    setNotice(message);
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      {/* Верхняя панель пользователя (без фальшивого Telegram status bar) */}
      <header className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigateTab('profile')}
          className="flex min-h-[44px] items-center gap-3 text-left cursor-pointer"
        >
          <ProfileAvatarStage equipped={spark.equipped} size="lg">
            <div className="relative">
              <PlayerAvatar
                name={displayName}
                photoUrl={user?.photoUrl}
                size="lg"
                frameSlug={spark.equipped.avatar_frame?.slug}
              />
              {equippedDecoration || stats.live ? null : (
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 z-[3] flex h-5 w-5 items-center justify-center rounded-full border border-[#0B0F24] bg-gradient-to-br from-[#FFD66B] to-[#FF8A3D] text-[#0B0F24]"
                >
                  <Crown className="h-3 w-3" strokeWidth={2.5} />
                </span>
              )}
            </div>
          </ProfileAvatarStage>

          <div className="min-w-0">
            <p className="truncate text-[16px] font-extrabold leading-tight text-[#F8F9FF]">
              {displayName}
            </p>
            {equippedBadge ? (
              <CosmeticBadge item={equippedBadge} className="mt-1" />
            ) : (
              <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-[#FFC94A]/40 bg-[#FFC94A]/15 px-2 py-0.5 text-[10px] font-bold tracking-wide text-[#FFD66B]">
                <Crown className="h-2.5 w-2.5" />
                ВИП
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          aria-label={
            unreadCount > 0
              ? `Уведомления, непрочитанных: ${unreadCount}`
              : 'Уведомления'
          }
          onClick={() => {
            triggerHaptic('light');
            if (onOpenNotifications) onOpenNotifications();
            else showNotice('Центр уведомлений недоступен.');
          }}
          className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#7A4DFF]/35 bg-[#171B3E]/90 text-[#F8F9FF] transition-transform duration-200 active:scale-95 cursor-pointer"
          style={{ boxShadow: '0 0 18px -6px rgba(122, 77, 255, 0.55)' }}
        >
          <Bell className="h-5 w-5" />
          {unreadCount > 0 ? (
            <span
              aria-hidden="true"
              className="absolute top-2.5 right-2.5 h-2.5 w-2.5 rounded-full bg-[#FF4DCE] ring-2 ring-[#171B3E]"
              style={{ boxShadow: '0 0 8px rgba(255, 77, 206, 0.95)' }}
            />
          ) : null}
        </button>
      </header>

      {/* Временное уведомление о действии */}
      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-[#00D1FF]/35 bg-[#171B3E]/95 px-3.5 py-2.5 text-xs text-[#F8F9FF]"
          style={{ boxShadow: 'var(--dp-glow-cyan)' }}
        >
          <span className="leading-snug">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="shrink-0 font-bold text-[#00D1FF] cursor-pointer"
          >
            Ок
          </button>
        </div>
      )}

      {/* Hero-карточка баланса с объёмным 3D-подарком */}
      <section className="hero-card p-4">
        <VisualAsset
          src="/assets/home/hero-gift.webp"
          className="hero-gift dp-animate-float"
        />

        <div className="card-content max-w-[66%]">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#7A4DFF]/35 bg-[#21204D]/80 px-2.5 py-1 text-[11px] font-bold text-[#AEE1FF]">
            <Gamepad2 className="h-3.5 w-3.5 text-[#7A4DFF]" />
            <span>Gaming &amp; Gifts</span>
          </div>

          <h1 className="mt-2.5 text-[21px] font-extrabold leading-[1.16] tracking-tight text-[#F8F9FF] sm:text-[23px]">
            Играй. Побеждай.
            <br />
            Собирай <span className="dp-text-gradient-a">подарки.</span>
          </h1>

          <div className="mt-3.5 flex items-center gap-2.5">
            <TonBadgeIcon />
            <div className="min-w-0">
              <p className="dp-tabular text-[22px] font-extrabold leading-none tracking-tight text-[#F8F9FF]">
                {formatHeaderTonNanotons(availableNanotons)}{' '}
                <span className="text-[18px] font-bold text-[#AEE1FF]">TON</span>
              </p>
              <p className="mt-1 text-[12px] font-medium text-[#ADB2D5]">Доступный баланс</p>
            </div>
          </div>
        </div>

        <div className="card-content mt-4 grid grid-cols-2 gap-2.5">
          <PrimaryButton
            fullWidth
            icon={<PlusCircle className="h-4 w-4" />}
            onClick={() => onNavigateTab('wallet')}
          >
            Пополнить
          </PrimaryButton>
          <SecondaryButton
            fullWidth
            icon={<ArrowUp className="h-4 w-4" />}
            onClick={() => onNavigateTab('wallet')}
          >
            Вывести
          </SecondaryButton>
        </div>
      </section>

      {/* Секция «Выбирай игру» */}
      <section aria-labelledby="choose-game-heading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 id="choose-game-heading" className="text-[19px] font-extrabold tracking-tight text-[#F8F9FF]">
            Выбирай игру
          </h2>
          <button
            type="button"
            onClick={() => onNavigateTab('games')}
            className="inline-flex min-h-[36px] items-center gap-0.5 text-[13px] font-semibold text-[#AEE1FF] transition-colors hover:text-[#F8F9FF] cursor-pointer"
          >
            <span>Все игры</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* 2-колоночная сетка: Ракета и Дуэль */}
        <div className="grid grid-cols-2 gap-3">
          {/* Карточка: Ракета */}
          <div className="game-card game-card--rocket flex flex-col justify-between p-3.5">
            <VisualAsset
              src="/assets/home/rocket.webp"
              className="rocket-asset"
            />

            <div className="card-content max-w-[78%]">
              <h3 className="text-[18px] font-extrabold leading-tight text-[#F8F9FF]">Ракета</h3>
              <p className="mt-1 text-[11px] font-medium leading-snug text-[#C7CBE8]">
                Общий банк · между игроками
              </p>
            </div>

            <div className="card-content mt-5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('medium');
                  if (onOpenRocket) {
                    onOpenRocket();
                    return;
                  }
                  onNavigateTab('games');
                }}
                className="inline-flex h-8 w-fit items-center gap-1 rounded-full px-3 text-[12px] font-bold text-[#0B0F24] transition-transform duration-200 active:scale-95 cursor-pointer"
                style={{
                  background: 'linear-gradient(120deg, #27E2FF 0%, #6A8BFF 100%)',
                  boxShadow: '0 6px 16px -4px rgba(0, 209, 255, 0.55)',
                }}
              >
                <span>Играть</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Карточка: Дуэль */}
          <div className="game-card game-card--duel flex flex-col justify-between p-3.5">
            <VisualAsset
              src="/assets/home/duel.webp"
              className="duel-asset"
            />

            <div className="card-content max-w-[82%]">
              <h3 className="text-[18px] font-extrabold leading-tight text-[#F8F9FF]">Дуэль</h3>
              <p className="mt-1 text-[11px] font-medium leading-snug text-[#D3C7E8]">
                Игрок против игрока
              </p>
            </div>

            <div className="card-content mt-5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('medium');
                  if (onOpenDuel) {
                    onOpenDuel();
                    return;
                  }
                  onNavigateTab('games');
                }}
                className="inline-flex h-8 w-fit items-center gap-1 rounded-full px-3 text-[12px] font-bold text-[#F8F9FF] transition-transform duration-200 active:scale-95 cursor-pointer"
                style={{
                  background: 'var(--dp-gradient-b)',
                  boxShadow: '0 6px 16px -4px rgba(222, 54, 236, 0.55)',
                }}
              >
                <span>Создать матч</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Широкая карточка: Игра с шаром */}
        <div className="game-card game-card--ball flex items-center p-4">
          <VisualAsset
            src="/assets/home/ball-wheel.webp"
            className="ball-asset"
          />

          <div className="card-content max-w-[60%]">
            <h3 className="text-[18px] font-extrabold leading-tight text-[#F8F9FF]">
              Игра с шаром
            </h3>
            <p className="mt-1 text-[12px] font-medium text-[#C7CBE8]">
              6 секторов · накопительный банк
            </p>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('medium');
                if (onOpenBall) {
                  onOpenBall();
                  return;
                }
                onNavigateTab('games');
              }}
              className="mt-3 inline-flex h-8 items-center gap-1 rounded-full px-3.5 text-[12px] font-bold text-[#0B0F24] transition-transform duration-200 active:scale-95 cursor-pointer"
              style={{
                background: 'linear-gradient(120deg, #27E2FF 0%, #7A4DFF 100%)',
                boxShadow: '0 6px 16px -4px rgba(0, 209, 255, 0.5)',
              }}
            >
              <span>Играть</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Баннер Gift Marketplace */}
      <section className="marketplace-card flex items-center p-4">
        <VisualAsset
          src="/assets/home/gifts-collection.webp"
          className="gifts-asset"
        />

        <div className="card-content max-w-[56%]">
          <h2 className="text-[19px] font-extrabold leading-tight text-[#F8F9FF]">
            Каталог подарков
          </h2>
          <p className="mt-1 text-[12px] font-medium leading-snug text-[#E2D6F7]">
            Покупка, продажа, обмен и аукционы
          </p>
          <button
            type="button"
            onClick={() => onNavigateTab('gifts')}
            className="mt-3.5 inline-flex h-8 items-center gap-1 rounded-full px-3.5 text-[12px] font-bold text-[#F8F9FF] transition-transform duration-200 active:scale-95 cursor-pointer"
            style={{
              background: 'var(--dp-gradient-b)',
              boxShadow: '0 6px 18px -4px rgba(255, 77, 206, 0.6)',
            }}
          >
            <span>Открыть подарки</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          onOpenSpark?.();
        }}
        className="spark-entry-card flex items-center p-4 text-left cursor-pointer"
      >
        <VisualAsset src="/assets/spark/spk-coin.svg?v=2" className="spark-entry-asset" />
        <div className="card-content max-w-[62%]">
          <p className="text-[11px] font-bold tracking-wide text-[#FFD66B]">SPARK</p>
          <h2 className="mt-1 text-[19px] font-extrabold leading-tight text-[#F8F9FF]">
            {!spark.authenticated
              ? 'Внутренняя валюта'
              : !spark.walletReady || (spark.loading && spark.inventory == null)
                ? 'Загрузка…'
                : spark.inventory == null
                  ? 'Баланс SPARK'
                  : `${spark.balance.toLocaleString('ru-RU')} SPK`}
          </h2>
          <p className="mt-1 text-[12px] font-medium leading-snug text-[#E2D6F7]">
            Покупка за Stars · магазин улучшений профиля
          </p>
        </div>
      </button>

      {/* Мини-статистика (3 колонки) */}
      <GlassCard variant="default" padded={false} className="grid grid-cols-3 divide-x divide-[#7A4DFF]/20 py-3">
        <div className="flex flex-col items-center px-2 text-center">
          <Flame className="h-5 w-5 text-[#FF9D42]" />
          <span className="mt-1 text-[11px] font-medium text-[#ADB2D5]">Твоя серия:</span>
          <span className="dp-tabular mt-0.5 text-[14px] font-extrabold text-[#24E5B5]">
            {stats.currentWinStreak} {stats.currentWinStreak === 1 ? 'победа' : 'побед'}
          </span>
        </div>

        <div className="flex flex-col items-center px-2 text-center">
          <Trophy className="h-5 w-5 text-[#FFC94A]" />
          <span className="dp-tabular mt-1 text-[16px] font-extrabold leading-tight text-[#F8F9FF]">
            {stats.rank > 0 ? `#${stats.rank}` : '—'}
          </span>
          <span className="mt-0.5 text-[11px] font-medium text-[#ADB2D5]">в рейтинге</span>
        </div>

        <div className="flex flex-col items-center px-2 text-center">
          <Gamepad2 className="h-5 w-5 text-[#7A4DFF]" />
          <span className="mt-1 text-[11px] font-medium text-[#ADB2D5]">Сегодня сыграно:</span>
          <span className="dp-tabular mt-0.5 text-[14px] font-extrabold text-[#F8F9FF]">
            <span className="text-[#00D1FF]">{stats.gamesToday}</span> матчей
          </span>
        </div>
      </GlassCard>
    </div>
  );
}
