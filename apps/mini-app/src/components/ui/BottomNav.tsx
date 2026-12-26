import { Gamepad2, Gift, Home, User, Wallet } from 'lucide-react';
import type { ComponentType } from 'react';
import { triggerHaptic } from '../../lib/telegram';

export type NavTabId = 'home' | 'games' | 'gifts' | 'wallet' | 'profile';

interface NavTabItem {
  id: NavTabId;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
}

const NAV_TABS: NavTabItem[] = [
  { id: 'home', label: 'Главная', icon: Home },
  { id: 'games', label: 'Игры', icon: Gamepad2 },
  { id: 'gifts', label: 'Подарки', icon: Gift },
  { id: 'wallet', label: 'Баланс', icon: Wallet },
  { id: 'profile', label: 'Профиль', icon: User },
];

export interface BottomNavProps {
  activeTab: NavTabId;
  onSelect: (tab: NavTabId) => void;
}

/**
 * Нижняя навигационная панель Mini App (5 вкладок с неоновой подсветкой активного пункта).
 */
export function BottomNav({ activeTab, onSelect }: BottomNavProps) {
  const handleSelect = (tab: NavTabId) => {
    if (tab !== activeTab) {
      triggerHaptic('selection');
    }
    onSelect(tab);
  };

  return (
    <nav
      aria-label="Основная навигация"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#7A4DFF]/25 bg-[#0B0F24]/90 backdrop-blur-xl"
      style={{
        paddingBottom: 'calc(var(--tg-safe-bottom, 0px) + 6px)',
      }}
    >
      <div className="mx-auto grid max-w-[430px] grid-cols-5 px-2 pt-1.5">
        {NAV_TABS.map(({ id, label, icon: Icon }) => {
          const isActive = id === activeTab;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleSelect(id)}
              aria-current={isActive ? 'page' : undefined}
              className="group relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-2xl px-1 py-1 transition-colors duration-200 cursor-pointer"
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 h-[2px] w-7 rounded-full"
                  style={{
                    background: 'var(--dp-gradient-a)',
                    boxShadow: '0 0 10px rgba(0, 209, 255, 0.9)',
                  }}
                />
              )}

              <span
                className={[
                  'flex h-7 w-7 items-center justify-center rounded-xl transition-all duration-200',
                  isActive
                    ? 'bg-[#7A4DFF]/20 text-[#00D1FF]'
                    : 'text-[#ADB2D5] group-hover:text-[#F8F9FF]',
                ].join(' ')}
                style={
                  isActive
                    ? { boxShadow: '0 0 14px -2px rgba(0, 209, 255, 0.55)' }
                    : undefined
                }
              >
                <Icon className="h-[19px] w-[19px]" strokeWidth={isActive ? 2.3 : 1.9} />
              </span>

              <span
                className={[
                  'text-[11px] leading-none transition-colors duration-200',
                  isActive ? 'font-bold text-[#F8F9FF]' : 'font-medium text-[#ADB2D5]',
                ].join(' ')}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
