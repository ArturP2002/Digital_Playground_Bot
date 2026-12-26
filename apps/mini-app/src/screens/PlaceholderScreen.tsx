import { Gamepad2, Gift, Sparkles, User, Wallet } from 'lucide-react';
import type { ComponentType } from 'react';
import { GlassCard, PrimaryButton, type NavTabId } from '../components/ui';

export interface PlaceholderScreenProps {
  tab: Exclude<NavTabId, 'home'>;
  onGoHome: () => void;
}

interface TabMeta {
  title: string;
  subtitle: string;
  stage: string;
  icon: ComponentType<{ className?: string }>;
}

const TAB_META: Record<Exclude<NavTabId, 'home'>, TabMeta> = {
  games: {
    title: 'Каталог игр',
    subtitle: 'Ракета, Дуэль и Игра с шаром с проверяемой честностью.',
    stage: 'Этап B',
    icon: Gamepad2,
  },
  gifts: {
    title: 'Каталог подарков',
    subtitle: 'Покупка, продажа, предложения, обмены и аукционы уникальных подарков Telegram.',
    stage: 'Этап D',
    icon: Gift,
  },
  wallet: {
    title: 'Кошелёк TON',
    subtitle: 'Пополнение и вывод TON через TON Connect, история операций и SPARK (за Stars).',
    stage: 'Этап C',
    icon: Wallet,
  },
  profile: {
    title: 'Профиль и рейтинг',
    subtitle: 'Статистика, история игр, достижения, косметика SPARK и таблица лидеров.',
    stage: 'Этап B–C',
    icon: User,
  },
};

/**
 * Единый экран-заглушка для разделов в разработке.
 */
export function PlaceholderScreen({ tab, onGoHome }: PlaceholderScreenProps) {
  const { title, subtitle, stage, icon: Icon } = TAB_META[tab];

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col px-4 pt-6">
      <GlassCard variant="purple" className="flex flex-col items-center py-8 text-center">
        <div
          className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[#00D1FF]/40 bg-[#171B3E]"
          style={{ boxShadow: 'var(--dp-glow-cyan)' }}
        >
          <Icon className="h-8 w-8 text-[#00D1FF]" />
        </div>

        <span className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#7A4DFF]/40 bg-[#7A4DFF]/15 px-3 py-1 text-[11px] font-bold text-[#AEE1FF]">
          <Sparkles className="h-3 w-3 text-[#FF4DCE]" />
          В разработке · {stage}
        </span>

        <h1 className="mt-3 text-[22px] font-extrabold tracking-tight text-[#F8F9FF]">{title}</h1>
        <p className="mt-2 max-w-[280px] text-[13px] leading-relaxed text-[#ADB2D5]">{subtitle}</p>

        <div className="mt-6 w-full max-w-[220px]">
          <PrimaryButton fullWidth onClick={onGoHome}>
            На Главную
          </PrimaryButton>
        </div>
      </GlassCard>
    </div>
  );
}
