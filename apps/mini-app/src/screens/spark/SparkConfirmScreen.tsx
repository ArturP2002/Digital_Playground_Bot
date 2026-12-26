import { Star } from 'lucide-react';
import { useState } from 'react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton } from '../../components/ui';
import { createIdempotencyKey, createStarsOrder, type SpkPackage } from '../../lib/api';
import { formatSpk, formatStars, sparkErrorMessage } from '../../lib/sparkFormat';

export interface SparkConfirmScreenProps {
  pack: SpkPackage;
  onBack: () => void;
  onOrderCreated: (orderId: string) => void;
}

/**
 * Экран 45: подтверждение пакета перед созданием invoice.
 */
export function SparkConfirmScreen({ pack, onBack, onOrderCreated }: SparkConfirmScreenProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey] = useState(() => createIdempotencyKey());

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const order = await createStarsOrder(pack.id, idempotencyKey);
      onOrderCreated(order.id);
    } catch (err) {
      setError(sparkErrorMessage(err, 'Не удалось создать заказ.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Покупка SPARK" onBack={onBack} />

      <GlassCard variant="hero" className="flex flex-col items-center text-center">
        <img
          src={pack.image_url || '/assets/spark/spk-coin.svg?v=2'}
          alt=""
          className="h-24 w-24 object-contain"
        />
        <h2 className="mt-3 text-[20px] font-extrabold text-[#F8F9FF]">
          Купить {formatSpk(pack.spk_amount)}?
        </h2>
        <p className="mt-1 text-[12px] text-[#ADB2D5]">{pack.title}</p>

        <div className="mt-4 w-full divide-y divide-[#7A4DFF]/20 rounded-2xl border border-[#7A4DFF]/25 bg-[#11132F]/70">
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[12px] text-[#ADB2D5]">Вы получите</span>
            <span className="dp-tabular text-[14px] font-extrabold text-[#F8F9FF]">
              {formatSpk(pack.spk_amount)}
            </span>
          </div>
          <div className="flex items-center justify-between px-4 py-3">
            <span className="text-[12px] text-[#ADB2D5]">К оплате</span>
            <span className="inline-flex items-center gap-1 text-[14px] font-extrabold text-[#FFD66B]">
              <Star className="h-4 w-4" />
              {formatStars(pack.stars_price)}
            </span>
          </div>
        </div>
      </GlassCard>

      {error ? (
        <GlassCard>
          <p className="text-[13px] font-semibold text-[#FF4D7E]">{error}</p>
        </GlassCard>
      ) : null}

      <PrimaryButton fullWidth disabled={busy} onClick={() => void confirm()}>
        {busy ? 'Создаём заказ...' : 'Подтвердить покупку'}
      </PrimaryButton>
      <SecondaryButton fullWidth onClick={onBack}>
        Отмена
      </SecondaryButton>
    </div>
  );
}
