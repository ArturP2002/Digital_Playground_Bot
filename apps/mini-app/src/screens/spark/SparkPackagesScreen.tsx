import { Star } from 'lucide-react';
import { useEffect, useState } from 'react';
import { GlassCard, PrimaryButton, ScreenHeader } from '../../components/ui';
import { fetchSpkPackages, getStoredSessionToken, type SpkPackage } from '../../lib/api';
import { formatSpk, formatStars, sparkErrorMessage } from '../../lib/sparkFormat';
import { triggerHaptic } from '../../lib/telegram';
import { SparkAuthRequired, SparkError, SparkLoading } from './SparkStatus';

export interface SparkPackagesScreenProps {
  onBack: () => void;
  onSelectPackage: (pack: SpkPackage) => void;
}

/**
 * Экран 44: пакеты SPARK за Telegram Stars. Цены только с сервера.
 */
export function SparkPackagesScreen({ onBack, onSelectPackage }: SparkPackagesScreenProps) {
  const [packages, setPackages] = useState<SpkPackage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const authenticated = Boolean(getStoredSessionToken());

  const load = (isActive: () => boolean = () => true) => {
    if (!authenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void fetchSpkPackages()
      .then((rows) => {
        if (!isActive()) return;
        setPackages(rows);
        setError(null);
      })
      .catch((err) => {
        if (!isActive()) return;
        setError(sparkErrorMessage(err, 'Не удалось загрузить пакеты.'));
      })
      .finally(() => {
        if (!isActive()) return;
        setLoading(false);
      });
  };

  useEffect(() => {
    let active = true;
    load(() => active);
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated]);

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Пакеты SPARK" onBack={onBack} />
      <p className="text-[12px] leading-snug text-[#ADB2D5]">
        SPARK покупается только за Telegram Stars (XTR). Начисление происходит после подтверждения оплаты сервером.
      </p>

      {!authenticated ? (
        <SparkAuthRequired onRetry={load} />
      ) : loading ? (
        <SparkLoading label="Загрузка пакетов..." />
      ) : error ? (
        <SparkError message={error} onRetry={load} />
      ) : !packages || packages.length === 0 ? (
        <GlassCard className="py-8 text-center">
          <p className="text-[14px] font-bold text-[#F8F9FF]">Пакеты пока недоступны</p>
        </GlassCard>
      ) : (
        <div className="flex flex-col gap-3">
          {packages.map((pack) => (
            <GlassCard
              key={pack.id}
              variant={pack.is_featured ? 'magenta' : 'default'}
              className="flex items-center gap-3"
            >
              <img
                src={pack.image_url || '/assets/spark/spk-coin.svg?v=2'}
                alt=""
                className="h-14 w-14 shrink-0 object-contain"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-[15px] font-extrabold text-[#F8F9FF]">{pack.title}</p>
                  {pack.is_featured ? (
                    <span className="rounded-full border border-[#FF4DCE]/40 bg-[#FF4DCE]/15 px-2 py-0.5 text-[10px] font-bold text-[#FF4DCE]">
                      Хит
                    </span>
                  ) : null}
                </div>
                <p className="dp-tabular mt-1 text-[13px] font-bold text-[#AEE1FF]">
                  {formatSpk(pack.spk_amount)}
                </p>
                <p className="mt-0.5 inline-flex items-center gap-1 text-[12px] font-semibold text-[#FFD66B]">
                  <Star className="h-3.5 w-3.5" />
                  {formatStars(pack.stars_price)}
                </p>
              </div>
              <PrimaryButton
                onClick={() => {
                  triggerHaptic('medium');
                  onSelectPackage(pack);
                }}
              >
                Купить
              </PrimaryButton>
            </GlassCard>
          ))}
        </div>
      )}
    </div>
  );
}
