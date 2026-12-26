import { useEffect, useRef, useState } from 'react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton } from '../../components/ui';
import { fetchSpkTransactions, getStoredSessionToken, type SpkTransaction } from '../../lib/api';
import { isAbortError, sparkErrorMessage } from '../../lib/sparkFormat';
import { triggerHaptic } from '../../lib/telegram';
import { SparkTxRow } from './SparkHomeScreen';
import { SparkAuthRequired, SparkError, SparkLoading } from './SparkStatus';

const PAGE_SIZE = 12;

const FILTERS: { id: string; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'purchase_credit', label: 'Покупки SPARK' },
  { id: 'cosmetic_purchase', label: 'Улучшения' },
  { id: 'refund_reversal', label: 'Возвраты' },
];

export interface SparkHistoryScreenProps {
  onBack: () => void;
}

/**
 * История SPARK с фильтром и cursor-пагинацией.
 */
export function SparkHistoryScreen({ onBack }: SparkHistoryScreenProps) {
  const authenticated = Boolean(getStoredSessionToken());
  const [filter, setFilter] = useState('all');
  const [items, setItems] = useState<SpkTransaction[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestGen = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const load = (cursor: string | null, append: boolean) => {
    if (!authenticated) {
      setLoading(false);
      setLoadingMore(false);
      return;
    }
    if (append && (loading || loadingMore)) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const gen = ++requestGen.current;

    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
    }

    void fetchSpkTransactions({
      limit: PAGE_SIZE,
      cursor,
      type: filter === 'all' ? null : filter,
      signal: controller.signal,
    })
      .then((page) => {
        if (gen !== requestGen.current) return;
        setItems((prev) => (append ? [...prev, ...page.items] : page.items));
        setNextCursor(page.next_cursor);
        setError(null);
      })
      .catch((err) => {
        if (gen !== requestGen.current || isAbortError(err)) return;
        setError(sparkErrorMessage(err, 'Не удалось загрузить историю.'));
      })
      .finally(() => {
        if (gen !== requestGen.current) return;
        setLoading(false);
        setLoadingMore(false);
      });
  };

  useEffect(() => {
    setItems([]);
    setNextCursor(null);
    setError(null);
    load(null, false);
    return () => {
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, authenticated]);

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="История SPARK" onBack={onBack} />

      <div className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                if (item.id === filter) return;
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

      {!authenticated ? (
        <SparkAuthRequired onRetry={() => load(null, false)} />
      ) : loading && items.length === 0 ? (
        <SparkLoading label="Загрузка истории..." />
      ) : error && items.length === 0 ? (
        <SparkError message={error} onRetry={() => load(null, false)} />
      ) : items.length === 0 ? (
        <GlassCard className="py-10 text-center">
          <p className="text-[14px] font-bold text-[#F8F9FF]">Пока нет операций</p>
          <div className="mx-auto mt-4 max-w-[200px]">
            <SecondaryButton fullWidth onClick={() => load(null, false)}>
              Обновить
            </SecondaryButton>
          </div>
        </GlassCard>
      ) : (
        <GlassCard padded={false} className="divide-y divide-[#7A4DFF]/15">
          {items.map((tx) => (
            <SparkTxRow key={tx.id} tx={tx} />
          ))}
        </GlassCard>
      )}

      {error && items.length > 0 ? (
        <GlassCard>
          <p className="text-[13px] text-[#FF4D7E]">{error}</p>
        </GlassCard>
      ) : null}

      {nextCursor ? (
        <PrimaryButton
          fullWidth
          disabled={loading || loadingMore}
          onClick={() => {
            triggerHaptic('light');
            load(nextCursor, true);
          }}
        >
          {loadingMore ? 'Загружаем...' : 'Ещё операции'}
        </PrimaryButton>
      ) : null}
    </div>
  );
}
