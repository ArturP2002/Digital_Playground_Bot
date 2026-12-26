import { triggerHaptic } from '../../lib/telegram';

export type GiftsHubTab = 'catalog' | 'inventory' | 'auctions' | 'listings';

export interface GiftsSubNavProps {
  active: GiftsHubTab;
  onSelect: (tab: GiftsHubTab) => void;
}

const TABS: Array<{ id: GiftsHubTab; label: string }> = [
  { id: 'catalog', label: 'Каталог' },
  { id: 'inventory', label: 'Мои подарки' },
  { id: 'auctions', label: 'Аукционы' },
  { id: 'listings', label: 'Объявления' },
];

/**
 * Верхние вкладки Gift Marketplace (каталог / инвентарь / аукционы / объявления).
 */
export function GiftsSubNav({ active, onSelect }: GiftsSubNavProps) {
  return (
    <div
      className="flex gap-1 overflow-x-auto rounded-2xl border border-[#7A4DFF]/30 bg-[#11132F]/80 p-1"
      role="tablist"
      aria-label="Разделы подарков"
    >
      {TABS.map((tab) => {
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => {
              triggerHaptic('light');
              onSelect(tab.id);
            }}
            className={[
              'min-h-10 flex-1 whitespace-nowrap rounded-[14px] px-2.5 text-[12px] font-bold transition-colors cursor-pointer',
              isActive
                ? 'bg-gradient-to-r from-[#7A4DFF]/90 to-[#FF4DCE]/75 text-[#F8F9FF]'
                : 'text-[#ADB2D5]',
            ].join(' ')}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
