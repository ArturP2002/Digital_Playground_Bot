import { useEffect, useRef, useState } from 'react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton } from '../../components/ui';
import type { WalletOperation, WalletOperationsFilter } from '../../data/demoWallet';
import { fetchTonOperations } from '../../lib/api';
import { triggerHaptic } from '../../lib/telegram';
import { mapLiveOperation } from './liveWalletMap';
import { WalletOperationRow } from './WalletOperationRow';

const PAGE_SIZE = 8;
const FILTERS: { id: WalletOperationsFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'deposit', label: 'Пополнения' },
  { id: 'withdrawal', label: 'Выводы' },
];

export function LiveWalletHistoryScreen({ onBack }: { onBack: () => void }) {
  const [filter, setFilter] = useState<WalletOperationsFilter>('all');
  const [loaded, setLoaded] = useState<WalletOperation[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const genRef = useRef(0);

  const load = async (cursor: string | null, append: boolean) => {
    const gen = ++genRef.current;
    try {
      const page = await fetchTonOperations({
        cursor,
        limit: PAGE_SIZE,
        kind: filter,
      });
      if (gen !== genRef.current) return;
      const mapped = page.items.map(mapLiveOperation);
      setLoaded((prev) => (append ? [...prev, ...mapped] : mapped));
      setNextCursor(page.next_cursor);
      setError(null);
    } catch (err) {
      if (gen !== genRef.current) return;
      setError(err instanceof Error ? err.message : 'Не удалось загрузить историю.');
    }
  };

  useEffect(() => {
    setLoaded([]);
    setNextCursor(null);
    void load(null, false);
  }, [filter]);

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
                border: active ? '1px solid rgba(255, 77, 206, 0.55)' : '1px solid rgba(122, 77, 255, 0.3)',
                color: active ? '#F8F9FF' : '#ADB2D5',
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      {error ? <p className="text-[12px] font-semibold text-[#FF4D7E]">{error}</p> : null}
      {loaded.length === 0 ? (
        <GlassCard variant="default" className="py-10 text-center">
          <p className="text-[14px] font-bold text-[#F8F9FF]">Пока нет операций</p>
          <div className="mx-auto mt-4 max-w-[200px]">
            <SecondaryButton fullWidth onClick={() => void load(null, false)}>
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
        <PrimaryButton
          fullWidth
          onClick={() => {
            triggerHaptic('light');
            void load(nextCursor, true);
          }}
        >
          Ещё операции
        </PrimaryButton>
      ) : null}
    </div>
  );
}
