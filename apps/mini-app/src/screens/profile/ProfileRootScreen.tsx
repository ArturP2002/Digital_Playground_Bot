import {
  Award,
  BarChart3,
  ChevronRight,
  Crown,
  Flame,
  Gift,
  History,
  Settings,
  Shield,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { CosmeticBadge } from '../../components/spark/CosmeticBadge';
import { ProfileAvatarStage } from '../../components/spark/ProfileAvatarStage';
import { ProfileCosmetics } from '../../components/spark/ProfileCosmetics';
import { useSpark } from '../../components/spark/SparkProvider';
import { GlassCard, PlayerAvatar } from '../../components/ui';
import { DEMO_PROFILE } from '../../data/demoProfile';
import { formatSpk } from '../../lib/sparkFormat';
import type { NormalizedTelegramUser } from '../../lib/telegram';
import { triggerHaptic } from '../../lib/telegram';

export type ProfileSection =
  | 'root'
  | 'stats'
  | 'history'
  | 'achievements'
  | 'leaderboard'
  | 'settings';

export interface ProfileRootScreenProps {
  user: NormalizedTelegramUser | null;
  displayName: string;
  onOpenSection: (section: ProfileSection) => void;
  onOpenGifts: () => void;
  onOpenSpark?: () => void;
  onOpenAdmin?: () => void;
}

/**
 * Корневой экран вкладки «Профиль».
 */
export function ProfileRootScreen({
  user,
  displayName,
  onOpenSection,
  onOpenGifts,
  onOpenSpark,
  onOpenAdmin,
}: ProfileRootScreenProps) {
  const spark = useSpark();

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <header className="flex items-center justify-between">
        <h1 className="text-[24px] font-extrabold tracking-tight text-[#F8F9FF]">Профиль</h1>
        <button
          type="button"
          aria-label="Настройки профиля"
          onClick={() => onOpenSection('settings')}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-[#7A4DFF]/35 bg-[#171B3E]/90 text-[#F8F9FF] transition-transform active:scale-95 cursor-pointer"
        >
          <Settings className="h-5 w-5" />
        </button>
      </header>

      <GlassCard variant="hero" overflow="visible" className="flex flex-col items-center text-center">
        <ProfileCosmetics equipped={spark.equipped} className="flex w-full flex-col items-center pt-5">
        <ProfileAvatarStage equipped={spark.equipped} size="xl">
          <div className="relative">
            <PlayerAvatar
              name={displayName}
              photoUrl={user?.photoUrl}
              size="xl"
              frameSlug={spark.equipped.avatar_frame?.slug}
            />
            {!spark.equipped.animated_decoration && DEMO_PROFILE.isVipCosmetic && (
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 z-[3] flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#0B0F24] bg-gradient-to-br from-[#FFD66B] to-[#FF8A3D] text-[#0B0F24]"
              >
                <Crown className="h-3.5 w-3.5" strokeWidth={2.5} />
              </span>
            )}
          </div>
        </ProfileAvatarStage>

        <h2 className="mt-3 text-[20px] font-extrabold text-[#F8F9FF]">{displayName}</h2>
        {spark.equipped.badge ? (
          <CosmeticBadge item={spark.equipped.badge} className="mt-1" />
        ) : DEMO_PROFILE.isVipCosmetic ? (
          <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-[#FFC94A]/40 bg-[#FFC94A]/15 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-[#FFD66B]">
            <Crown className="h-3 w-3" />
            ВИП
          </span>
        ) : null}
        </ProfileCosmetics>

        <div className="mt-4 grid w-full grid-cols-3 divide-x divide-[#7A4DFF]/25 rounded-2xl border border-[#7A4DFF]/25 bg-[#11132F]/70 py-3">
          <div className="flex flex-col items-center px-2">
            <Trophy className="h-4 w-4 text-[#FFC94A]" />
            <span className="dp-tabular mt-1 text-[16px] font-extrabold text-[#F8F9FF]">
              #{DEMO_PROFILE.rank}
            </span>
            <span className="text-[11px] text-[#ADB2D5]">В рейтинге</span>
          </div>
          <div className="flex flex-col items-center px-2">
            <Flame className="h-4 w-4 text-[#FF9D42]" />
            <span className="dp-tabular mt-1 text-[16px] font-extrabold text-[#24E5B5]">
              {DEMO_PROFILE.wins}
            </span>
            <span className="text-[11px] text-[#ADB2D5]">Побед</span>
          </div>
          <div className="flex flex-col items-center px-2">
            <X className="h-4 w-4 text-[#FF4D7E]" />
            <span className="dp-tabular mt-1 text-[16px] font-extrabold text-[#F8F9FF]">
              {DEMO_PROFILE.losses}
            </span>
            <span className="text-[11px] text-[#ADB2D5]">Поражений</span>
          </div>
        </div>
      </GlassCard>

      <GlassCard variant="default" padded={false} className="divide-y divide-[#7A4DFF]/15">
        {[
          {
            label: 'Моя статистика',
            subtitle: 'Процент побед, серии, график за 7 и 30 дней',
            icon: BarChart3,
            onClick: () => onOpenSection('stats'),
          },
          {
            label: 'История игр',
            subtitle: 'Ракета, Дуэль и Игра с шаром',
            icon: History,
            onClick: () => onOpenSection('history'),
          },
          {
            label: 'Достижения',
            subtitle: 'Значки, прогресс и закрытые награды',
            icon: Award,
            onClick: () => onOpenSection('achievements'),
          },
          {
            label: 'Рейтинг игроков',
            subtitle: 'Таблица лидеров и твоя позиция',
            icon: Trophy,
            onClick: () => onOpenSection('leaderboard'),
          },
          {
            label: 'Мои подарки',
            subtitle: 'Инвентарь коллекционных подарков',
            icon: Gift,
            onClick: () => {
              triggerHaptic('light');
              onOpenGifts();
            },
          },
          {
            label: 'SPARK и улучшения',
            subtitle: !spark.authenticated
              ? 'Покупка за Stars, магазин и инвентарь'
              : !spark.walletReady || (spark.loading && spark.inventory == null)
                ? 'Загрузка баланса SPARK…'
                : spark.inventory == null
                  ? 'Магазин рамок и эффектов'
                  : `${formatSpk(spark.balance)} · магазин рамок и эффектов`,
            icon: Sparkles,
            onClick: () => {
              triggerHaptic('light');
              onOpenSpark?.();
            },
          },
          ...(onOpenAdmin
            ? [
                {
                  label: 'Админ-панель',
                  subtitle: 'Вход по логину, паролю и TOTP',
                  icon: Shield,
                  onClick: () => {
                    triggerHaptic('light');
                    onOpenAdmin();
                  },
                },
              ]
            : []),
          {
            label: 'Настройки',
            subtitle: 'Имя, уведомления, звук, вибрация, язык',
            icon: Settings,
            onClick: () => onOpenSection('settings'),
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="flex min-h-[58px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors active:bg-[#21204D]/60 cursor-pointer"
            >
              <span className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#7A4DFF]/30 bg-[#21204D]/80 text-[#AEE1FF]">
                  <Icon className="h-4 w-4" />
                </span>
                <span>
                  <span className="block text-[14px] font-bold text-[#F8F9FF]">{item.label}</span>
                  <span className="block text-[11px] text-[#ADB2D5]">{item.subtitle}</span>
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#ADB2D5]" />
            </button>
          );
        })}
      </GlassCard>
    </div>
  );
}
