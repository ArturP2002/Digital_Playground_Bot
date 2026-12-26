import { useState } from 'react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton } from '../../components/ui';
import { CosmeticArt } from '../../components/spark/CosmeticArt';
import { CosmeticPreview } from '../../components/spark/CosmeticPreview';
import { useSpark } from '../../components/spark/SparkProvider';
import {
  ApiRequestError,
  createIdempotencyKey,
  purchaseCosmetic,
  type CosmeticItem,
} from '../../lib/api';
import { formatSpk, readSpkBalanceDetail, sparkErrorMessage } from '../../lib/sparkFormat';

export interface SparkPurchaseConfirmScreenProps {
  item: CosmeticItem;
  displayName?: string;
  photoUrl?: string;
  onBack: () => void;
  onPurchased: (item: CosmeticItem) => void;
  onInsufficient: (item: CosmeticItem, balance: number) => void;
}

/**
 * Подтверждение покупки улучшения за SPARK.
 */
export function SparkPurchaseConfirmScreen({
  item,
  displayName = 'Вы',
  photoUrl,
  onBack,
  onPurchased,
  onInsufficient,
}: SparkPurchaseConfirmScreenProps) {
  const spark = useSpark();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey] = useState(() => createIdempotencyKey());

  const buy = async () => {
    if (spark.balance < item.price_spk) {
      onInsufficient(item, spark.balance);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await purchaseCosmetic(item.id, idempotencyKey);
      await spark.refresh();
      onPurchased(result.item);
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'INSUFFICIENT_SPK') {
        const balance = readSpkBalanceDetail(err.details, spark.balance);
        await spark.refresh();
        onInsufficient(item, balance);
        return;
      }
      setError(sparkErrorMessage(err, 'Не удалось купить предмет.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Подтверждение покупки" onBack={onBack} />
      <GlassCard variant="hero" overflow="visible" className="flex flex-col items-center text-center">
        <CosmeticArt item={item} size={96} />
        <h2 className="mt-3 text-[18px] font-extrabold text-[#F8F9FF]">{item.title}</h2>
        <p className="mt-2 text-[13px] text-[#ADB2D5]">С вашего баланса спишется</p>
        <p className="dp-tabular mt-1 text-[22px] font-extrabold text-[#AEE1FF]">
          {formatSpk(item.price_spk)}
        </p>
        <p className="mt-2 text-[12px] text-[#ADB2D5]">
          Сейчас на балансе {formatSpk(spark.balance)}
        </p>
      </GlassCard>

      <CosmeticPreview
        item={item}
        equipped={spark.equipped}
        displayName={displayName}
        photoUrl={photoUrl}
      />

      {error ? (
        <GlassCard>
          <p className="text-[13px] text-[#FF4D7E]">{error}</p>
        </GlassCard>
      ) : null}

      <PrimaryButton fullWidth disabled={busy} onClick={() => void buy()}>
        {busy ? 'Покупаем...' : 'Купить'}
      </PrimaryButton>
      <SecondaryButton fullWidth onClick={onBack}>
        Отмена
      </SecondaryButton>
    </div>
  );
}

export function SparkInsufficientScreen({
  item,
  balance,
  onBack,
  onBuyPackages,
}: {
  item: CosmeticItem;
  balance: number;
  onBack: () => void;
  onBuyPackages: () => void;
}) {
  const missing = Math.max(0, item.price_spk - balance);
  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Недостаточно SPARK" onBack={onBack} />
      <GlassCard variant="hero" className="text-center">
        <h2 className="text-[18px] font-extrabold text-[#F8F9FF]">Не хватает {formatSpk(missing)}</h2>
        <p className="mt-2 text-[13px] leading-snug text-[#ADB2D5]">
          Для «{item.title}» нужно {formatSpk(item.price_spk)}. Сейчас на балансе {formatSpk(balance)}.
          SPARK можно купить только за Telegram Stars.
        </p>
      </GlassCard>
      <PrimaryButton fullWidth onClick={onBuyPackages}>
        Купить SPARK
      </PrimaryButton>
      <SecondaryButton fullWidth onClick={onBack}>
        Назад
      </SecondaryButton>
    </div>
  );
}
