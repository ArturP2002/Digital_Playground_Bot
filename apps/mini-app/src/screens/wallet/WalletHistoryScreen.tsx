import { useEffect, useState } from 'react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton } from '../../components/ui';
import {
  listDemoWalletOperations,
  useDemoWallet,
  type WalletOperation,
  type WalletOperationsFilter,
} from '../../data/demoWallet';
import { triggerHaptic } from '../../lib/telegram';
import { WalletOperationRow } from './WalletOperationRow';

export interface WalletHistoryScreenProps {
  onBack: () => void;
}

const PAGE_SIZE = 6;

const FILTERS: { id: WalletOperationsFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'deposit', label: 'Пополнения' },
  { id: 'withdrawal', label: 'Выводы' },
];

/**
 * Экран 42: история операций с cursor-пагинацией по демо-данным.
 */
export function WalletHistoryScreen({ onBack }: WalletHistoryScreenProps) {
  const wallet = useDemoWallet();
  const [filter, setFilter] = useState<WalletOperationsFilter>('all');
  const [loaded, setLoaded] = useState<WalletOperation[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasPaged, setHasPaged] = useState(false);

  useEffect(() => {
    const page = listDemoWalletOperations({ filter, limit: PAGE_SIZE, cursor: null });
    setLoaded(page.items);
    setNextCursor(page.nextCursor);
    setHasPaged(false);
  }, [filter, wallet.operations]);

  const loadMore = () => {
    if (!nextCursor) return;
    triggerHaptic('light');
    const page = listDemoWalletOperations({
      filter,
      limit: PAGE_SIZE,
      cursor: nextCursor,
    });
    setLoaded((prev) => [...prev, ...page.items]);
    setNextCursor(page.nextCursor);
    setHasPaged(true);
  };

  const reload = () => {
    triggerHaptic('selection');
    const page = listDemoWalletOperations({ filter, limit: PAGE_SIZE, cursor: null });
    setLoaded(page.items);
    setNextCursor(page.nextCursor);
    setHasPaged(false);
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="История операций" onBack={onBack} />

      <div className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setFilter(item.id);
              }}
              className="min-h-[36px] shrink-0 rounded-full px-4 text-[12px] font-bold cursor-pointer"
              style={{
                background: active ? 'var(--dp-gradient-b)' : 'rgba(23, 27, 62, 0.9)',
                border: active
                  ? '1px solid rgba(255, 77, 206, 0.55)'
                  : '1px solid rgba(122, 77, 255, 0.3)',
                color: active ? '#F8F9FF' : '#ADB2D5',
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {loaded.length === 0 ? (
        <GlassCard variant="default" className="py-10 text-center">
          <p className="text-[14px] font-bold text-[#F8F9FF]">Пока нет операций</p>
          <p className="mt-1.5 text-[12px] text-[#ADB2D5]">
            Пополнения и выводы появятся здесь после действий в кошельке.
          </p>
          <div className="mx-auto mt-4 max-w-[200px]">
            <SecondaryButton fullWidth onClick={reload}>
              Обновить
            </SecondaryButton>
          </div>
        </GlassCard>
      ) : (
        <GlassCard variant="default" padded={false} className="divide-y divide-[#7A4DFF]/15">
          {loaded.map((op) => (
            <WalletOperationRow key={op.id} op={op} showStatusBadge />
          ))}
        </GlassCard>
      )}

      {nextCursor ? (
        <PrimaryButton fullWidth onClick={loadMore}>
          Ещё операции
        </PrimaryButton>
      ) : loaded.length > 0 ? (
        <p className="text-center text-[11px] text-[#ADB2D5]">
          Показаны все операции{hasPaged ? ' · конец списка' : ''}
        </p>
      ) : null}
    </div>
  );
}
