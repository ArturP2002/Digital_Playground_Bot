import { useMemo, useRef, useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
  VisualAsset,
} from '../../components/ui';
import {
  getGiftById,
  giftErrorMessage,
  MARKETPLACE_FEE_LABEL,
  marketCreateAuction,
  marketCreateListing,
  useGiftsMarket,
} from '../../data/giftsMarket';
import { formatTonLabel, parseTonInputToNanotons } from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface GiftSellScreenProps {
  giftId: string;
  onBack: () => void;
  onListed: () => void;
  onAuctionCreated: (auctionId: string) => void;
}

type ListMode = 'sale' | 'auction';

/**
 * Экран 33: продажа / выставление (фиксированная цена или аукцион).
 * Обмен выносится на экран офферов — здесь тип «продажа / аукцион».
 */
export function GiftSellScreen({
  giftId,
  onBack,
  onListed,
  onAuctionCreated,
}: GiftSellScreenProps) {
  const state = useGiftsMarket();
  const gift = getGiftById(giftId, state);
  const [mode, setMode] = useState<ListMode>('sale');
  const [priceInput, setPriceInput] = useState('10');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const submittingRef = useRef(false);

  const priceNanotons = useMemo(() => parseTonInputToNanotons(priceInput), [priceInput]);

  if (!gift) {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Продажа" onBack={onBack} />
        <GlassCard>
          <p className="text-[14px] text-[#ADB2D5]">Подарок не найден</p>
        </GlassCard>
      </div>
    );
  }

  const publish = () => {
    setError(null);
    if (submittingRef.current) return;
    if (priceNanotons == null || priceNanotons <= 0) {
      setError('Укажите корректную сумму в TON');
      return;
    }

    submittingRef.current = true;
    if (mode === 'sale') {
      void marketCreateListing(giftId, priceNanotons).then((result) => {
        submittingRef.current = false;
        if (!result.ok) {
          setError(result.message || giftErrorMessage(result.error));
          return;
        }
        triggerHaptic('medium');
        setDone(true);
      });
      return;
    }

    void marketCreateAuction(giftId, priceNanotons).then((result) => {
      submittingRef.current = false;
      if (!result.ok) {
        setError(result.message || giftErrorMessage(result.error));
        return;
      }
      triggerHaptic('medium');
      onAuctionCreated(result.data.id);
    });
  };

  if (done) {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Объявление" onBack={onBack} />
        <GlassCard className="flex flex-col items-center gap-3 py-8 text-center" variant="hero">
          <StatusBadge tone="success" label="Опубликовано" />
          <VisualAsset src={gift.imageSrc} placement="inline" className="h-24 w-24 object-contain" />
          <p className="text-[15px] font-extrabold text-[#F8F9FF]">
            {gift.name} · #{gift.telegramUniqueId}
          </p>
          <p className="dp-tabular text-[14px] font-bold text-[#00D1FF]">
            {priceNanotons != null ? formatTonLabel(priceNanotons) : '—'}
          </p>
          <PrimaryButton fullWidth onClick={onListed}>
            К моим объявлениям
          </PrimaryButton>
          <SecondaryButton fullWidth onClick={onBack}>
            Назад
          </SecondaryButton>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Создать объявление" onBack={onBack} />

      <GlassCard className="flex items-center gap-3">
        <VisualAsset src={gift.imageSrc} placement="inline" className="h-16 w-16 object-contain" />
        <div className="min-w-0">
          <p className="text-[15px] font-extrabold text-[#F8F9FF]">{gift.name}</p>
          <p className="dp-tabular text-[12px] font-semibold text-[#AEE1FF]">
            #{gift.telegramUniqueId}
          </p>
          {gift.collectible ? <StatusBadge tone="info" label="Коллекционный" className="mt-1.5" /> : null}
        </div>
      </GlassCard>

      <div className="grid grid-cols-2 gap-2">
        {(
          [
            { id: 'sale' as const, label: 'Продажа' },
            { id: 'auction' as const, label: 'Аукцион' },
          ] as const
        ).map((item) => {
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setMode(item.id);
              }}
              className={[
                'min-h-11 rounded-2xl border text-[13px] font-bold cursor-pointer',
                active
                  ? 'border-[#7A4DFF] bg-[#7A4DFF]/25 text-[#F8F9FF]'
                  : 'border-[#7A4DFF]/30 text-[#ADB2D5]',
              ].join(' ')}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <GlassCard>
        <label className="flex flex-col gap-1.5">
          <span className="text-[12px] font-semibold text-[#ADB2D5]">
            {mode === 'sale' ? 'Цена, TON' : 'Стартовая ставка, TON'}
          </span>
          <input
            inputMode="decimal"
            value={priceInput}
            onChange={(event) => setPriceInput(event.target.value)}
            className="dp-tabular h-12 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F]/85 px-3 text-[16px] font-extrabold text-[#F8F9FF] outline-none"
          />
        </label>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {[5, 10, 25].map((tons) => (
            <button
              key={tons}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setPriceInput(String(tons));
              }}
              className="rounded-full border border-[#7A4DFF]/35 px-3 py-1.5 text-[12px] font-bold text-[#ADB2D5] cursor-pointer"
            >
              {tons} TON
            </button>
          ))}
        </div>
        <p className="mt-3 text-[11px] font-semibold text-[#ADB2D5]">
          Комиссия маркетплейса: {MARKETPLACE_FEE_LABEL}. Не путать с игровой комиссией 4%.
        </p>
        {priceNanotons != null && priceNanotons > 0 ? (
          <p className="dp-tabular mt-1 text-[12px] font-bold text-[#00D1FF]">
            = {formatTonLabel(priceNanotons)}
          </p>
        ) : null}
      </GlassCard>

      {error ? (
        <p className="text-[12px] font-semibold text-[#FF4D7E]" role="alert">
          {error}
        </p>
      ) : null}

      <PrimaryButton fullWidth size="lg" onClick={publish}>
        Опубликовать объявление
      </PrimaryButton>
    </div>
  );
}
