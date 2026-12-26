import { ChevronRight, History, ShoppingBag, Sparkles, Store } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton } from '../../components/ui';
import { useSpark } from '../../components/spark/SparkProvider';
import {
  fetchSpkTransactions,
  getStoredSessionToken,
  type SpkTransaction,
} from '../../lib/api';
import {
  formatSpk,
  formatSpkDate,
  isAbortError,
  SPK_OPERATION_LABELS,
  sparkErrorMessage,
} from '../../lib/sparkFormat';
import { triggerHaptic } from '../../lib/telegram';
import { SparkAuthRequired, SparkError, SparkLoading } from './SparkStatus';

export interface SparkHomeScreenProps {
  onBack: () => void;
  onBuy: () => void;
  onShop: () => void;
  onInventory: () => void;
  onHistory: () => void;
}

/**
 * Экран 43: главная SPARK — баланс, покупка, магазин, последние операции.
 */
export function SparkHomeScreen({
  onBack,
  onBuy,
  onShop,
  onInventory,
  onHistory,
}: SparkHomeScreenProps) {
  const spark = useSpark();
  const [recent, setRecent] = useState<SpkTransaction[]>([]);
  const [recentError, setRecentError] = useState<string | null>(null);
  const [recentLoading, setRecentLoading] = useState(true);
  const recentGen = useRef(0);
  const recentAbort = useRef<AbortController | null>(null);

  const loadRecent = useCallback(() => {
    if (!getStoredSessionToken()) {
      setRecent([]);
      setRecentError(null);
      setRecentLoading(false);
      return;
    }
    recentAbort.current?.abort();
    const controller = new AbortController();
    recentAbort.current = controller;
    const gen = ++recentGen.current;
    setRecentLoading(true);
    void fetchSpkTransactions({ limit: 5, signal: controller.signal })
      .then((page) => {
        if (gen !== recentGen.current) return;
        setRecent(page.items);
        setRecentError(null);
      })
      .catch((error) => {
        if (gen !== recentGen.current || isAbortError(error)) return;
        setRecentError(sparkErrorMessage(error));
      })
      .finally(() => {
        if (gen !== recentGen.current) return;
        setRecentLoading(false);
      });
  }, []);

  const reload = () => {
    triggerHaptic('light');
    void spark.refresh();
    loadRecent();
  };

  useEffect(() => {
    void spark.refresh();
  }, [spark.refresh]);

  useEffect(() => {
    loadRecent();
    return () => {
      recentAbort.current?.abort();
    };
  }, [loadRecent, spark.balance, spark.authenticated]);

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="SPARK" onBack={onBack} />

      {!spark.authenticated ? (
        <SparkAuthRequired onRetry={reload} />
      ) : spark.loading && spark.inventory == null ? (
        <SparkLoading />
      ) : spark.error && spark.inventory == null ? (
        <SparkError message={spark.error} onRetry={reload} />
      ) : (
        <>
          {spark.error ? (
            <GlassCard>
              <p className="text-[13px] text-[#FF4D7E]">{spark.error}</p>
              <div className="mt-3">
                <SecondaryButton fullWidth onClick={reload}>
                  Повторить
                </SecondaryButton>
              </div>
            </GlassCard>
          ) : null}
          <section className="spark-hero-card mt-4 p-4">
            <img
              src="/assets/spark/spk-coin.svg?v=2"
              alt=""
              className="spark-coin-asset dp-animate-float"
            />
            <div className="card-content max-w-[68%]">
              <p className="text-[12px] font-semibold text-[#ADB2D5]">Ваш баланс</p>
              <p className="dp-tabular mt-2 text-[28px] font-extrabold leading-none tracking-tight text-[#F8F9FF]">
                {spark.balance.toLocaleString('ru-RU')}{' '}
                <span className="text-[16px] font-bold text-[#AEE1FF]">SPK</span>
              </p>
              <p className="mt-2 text-[11px] font-medium text-[#ADB2D5]">
                Покупка только за Telegram Stars · без игровых преимуществ
              </p>
            </div>
            <div className="card-content mt-4">
              <PrimaryButton fullWidth icon={<Sparkles className="h-4 w-4" />} onClick={onBuy}>
                Купить SPARK
              </PrimaryButton>
            </div>
          </section>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { label: 'Магазин', hint: 'Улучшения', icon: Store, onClick: onShop },
                { label: 'Мои', hint: 'Предметы', icon: ShoppingBag, onClick: onInventory },
                { label: 'История', hint: 'Операции SPARK', icon: History, onClick: onHistory },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    item.onClick();
                  }}
                  className="flex min-h-[88px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#7A4DFF]/30 bg-[#171B3E]/85 px-1 py-2 text-center transition-transform active:scale-95 cursor-pointer"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#FF4DCE]/35 bg-[#21204D] text-[#FF4DCE]">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="text-[12px] font-extrabold text-[#F8F9FF]">{item.label}</span>
                  <span className="text-[10px] font-medium text-[#ADB2D5]">{item.hint}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onBuy();
            }}
            className="spark-bonus-card flex min-h-[76px] items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer"
          >
            <span>
              <span className="block text-[14px] font-extrabold text-[#F8F9FF]">
                SPARK за Telegram Stars
              </span>
              <span className="mt-0.5 block text-[11px] text-[#E2D6F7]">
                Пакеты и цены приходят с сервера
              </span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-[#FFD66B]" />
          </button>

          <section className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-[17px] font-extrabold tracking-tight text-[#F8F9FF]">
                Последние операции
              </h2>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onHistory();
                }}
                className="text-[12px] font-semibold text-[#AEE1FF] cursor-pointer"
              >
                Все
              </button>
            </div>

            {recentLoading && recent.length === 0 && !recentError ? (
              <SparkLoading label="Загрузка операций..." />
            ) : recentError ? (
              <GlassCard>
                <p className="text-[13px] text-[#ADB2D5]">{recentError}</p>
                <div className="mt-3">
                  <SecondaryButton fullWidth onClick={reload}>
                    Повторить
                  </SecondaryButton>
                </div>
              </GlassCard>
            ) : recent.length === 0 ? (
              <GlassCard className="py-6 text-center">
                <p className="text-[13px] font-bold text-[#F8F9FF]">Пока нет операций</p>
                <p className="mt-1 text-[12px] text-[#ADB2D5]">
                  Покупки SPARK и улучшения появятся здесь.
                </p>
              </GlassCard>
            ) : (
              <GlassCard padded={false} className="divide-y divide-[#7A4DFF]/15">
                {recent.map((tx) => (
                  <SparkTxRow key={tx.id} tx={tx} />
                ))}
              </GlassCard>
            )}
          </section>
        </>
      )}
    </div>
  );
}

export function SparkTxRow({ tx }: { tx: SpkTransaction }) {
  const label =
    tx.operation_type in SPK_OPERATION_LABELS
      ? SPK_OPERATION_LABELS[tx.operation_type as keyof typeof SPK_OPERATION_LABELS]
      : 'Операция SPARK';
  const reason = tx.reason?.trim() ?? '';
  const title = reason && /[А-Яа-яЁё]/.test(reason) ? reason : label;
  const positive = tx.amount > 0;

  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="truncate text-[13px] font-bold text-[#F8F9FF]">{title}</p>
        <p className="mt-0.5 text-[11px] text-[#ADB2D5]">
          {label} · {formatSpkDate(tx.created_at)}
        </p>
      </div>
      <span
        className={`dp-tabular shrink-0 text-[13px] font-extrabold ${
          positive ? 'text-[#24E5B5]' : 'text-[#FF4D7E]'
        }`}
      >
        {formatSpk(tx.amount, { withSign: true })}
      </span>
    </div>
  );
}
