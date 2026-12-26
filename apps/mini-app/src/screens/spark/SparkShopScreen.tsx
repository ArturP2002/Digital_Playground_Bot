import { useEffect, useRef, useState } from 'react';
import { GlassCard, ScreenHeader } from '../../components/ui';
import { CosmeticShopCard } from '../../components/spark/CosmeticShopCard';
import { useSpark } from '../../components/spark/SparkProvider';
import {
  fetchCosmetics,
  getStoredSessionToken,
  type CosmeticItem,
  type CosmeticSlot,
} from '../../lib/api';
import {
  COSMETIC_SLOT_LABELS,
  COSMETIC_SLOT_ORDER,
  isAbortError,
  sparkErrorMessage,
} from '../../lib/sparkFormat';
import { triggerHaptic } from '../../lib/telegram';
import { SparkAuthRequired, SparkError, SparkLoading } from './SparkStatus';

export interface SparkShopScreenProps {
  onBack: () => void;
  onOpenItem: (itemId: string) => void;
}

/**
 * Экран 46: магазин улучшений по категориям.
 */
export function SparkShopScreen({ onBack, onOpenItem }: SparkShopScreenProps) {
  const spark = useSpark();
  const authenticated = Boolean(getStoredSessionToken());
  const [slot, setSlot] = useState<CosmeticSlot | 'all'>('all');
  const [items, setItems] = useState<CosmeticItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const requestGen = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const load = () => {
    if (!authenticated) {
      setLoading(false);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const gen = ++requestGen.current;
    setLoading(true);
    void fetchCosmetics(slot === 'all' ? null : slot, controller.signal)
      .then((rows) => {
        if (gen !== requestGen.current) return;
        setItems(rows);
        setError(null);
      })
      .catch((err) => {
        if (gen !== requestGen.current || isAbortError(err)) return;
        setError(sparkErrorMessage(err, 'Не удалось загрузить магазин.'));
      })
      .finally(() => {
        if (gen !== requestGen.current) return;
        setLoading(false);
      });
  };

  useEffect(() => {
    setItems(null);
    setError(null);
    load();
    return () => {
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, authenticated]);

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Магазин улучшений" onBack={onBack} />

      {authenticated ? (
        <div className="spk-shop-balance">
          <div>
            <p className="text-[11px] font-semibold text-[#E2D6F7]">Баланс SPARK</p>
            <p className="dp-tabular mt-0.5 text-[18px] font-extrabold text-[#F8F9FF]">
              {spark.balance.toLocaleString('ru-RU')} SPK
            </p>
          </div>
          <p className="max-w-[46%] text-right text-[11px] leading-snug text-[#ADB2D5]">
            Только косметика · без игровых преимуществ
          </p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2 pb-1">
        {(['all', ...COSMETIC_SLOT_ORDER] as const).map((id) => {
          const active = slot === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setSlot(id);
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
              {id === 'all' ? 'Все' : COSMETIC_SLOT_LABELS[id]}
            </button>
          );
        })}
      </div>

      {!authenticated ? (
        <SparkAuthRequired onRetry={load} />
      ) : loading ? (
        <SparkLoading label="Загрузка магазина..." />
      ) : error ? (
        <SparkError message={error} onRetry={load} />
      ) : !items || items.length === 0 ? (
        <GlassCard className="py-8 text-center">
          <p className="text-[14px] font-bold text-[#F8F9FF]">В этой категории пока пусто</p>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {items.map((item) => (
            <CosmeticShopCard
              key={item.id}
              item={item}
              onClick={() => {
                triggerHaptic('light');
                onOpenItem(item.id);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
