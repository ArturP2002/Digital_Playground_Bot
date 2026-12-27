import { CheckCircle2, Hourglass, Wallet, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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
  getListingById,
  giftErrorMessage,
  MARKETPLACE_FEE_LABEL,
  marketBuyListing,
  RARITY_LABELS,
  useGiftsMarket,
} from '../../data/giftsMarket';
import { useDemoWallet } from '../../data/demoWallet';
import { useLiveWallet } from '../../components/wallet/WalletProvider';
import { formatNanotons, formatTonLabel } from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface GiftBuyScreenProps {
  listingId: string;
  onBack: () => void;
  onGoInventory: () => void;
  onGoWallet: () => void;
  onContinueShopping: () => void;
}

type BuyPhase = 'confirm' | 'pending' | 'success' | 'failed' | 'insufficient';

/**
 * Экран 32: покупка фиксированного лота (confirm → pending → success/fail).
 */
export function GiftBuyScreen({
  listingId,
  onBack,
  onGoInventory,
  onGoWallet,
  onContinueShopping,
}: GiftBuyScreenProps) {
  const giftsState = useGiftsMarket();
  const demoWallet = useDemoWallet();
  const liveWallet = useLiveWallet();
  const wallet = liveWallet.live
    ? { availableNanotons: liveWallet.availableNanotons }
    : demoWallet;
  const listing = getListingById(listingId, giftsState);
  const gift = listing ? getGiftById(listing.giftId, giftsState) : undefined;
  const [phase, setPhase] = useState<BuyPhase>('confirm');
  const [errorHint, setErrorHint] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  if (!listing || !gift) {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Покупка" onBack={onBack} />
        <GlassCard>
          <p className="text-[14px] text-[#ADB2D5]">Лот недоступен</p>
        </GlassCard>
      </div>
    );
  }

  const handleConfirm = () => {
    if (submittingRef.current || phase === 'pending') return;

    if (wallet.availableNanotons < listing.priceNanotons) {
      triggerHaptic('light');
      setPhase('insufficient');
      return;
    }

    submittingRef.current = true;
    setPhase('pending');
    setErrorHint(null);
    void marketBuyListing(listingId).then((result) => {
      submittingRef.current = false;
      if (!result.ok) {
        triggerHaptic('light');
        if (result.error === 'INSUFFICIENT_FUNDS') {
          setPhase('insufficient');
          return;
        }
        setErrorHint(giftErrorMessage(result.error));
        setPhase('failed');
        return;
      }
      triggerHaptic('medium');
      setPhase('success');
      if (liveWallet.live) void liveWallet.refresh();
    });
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Покупка" onBack={phase === 'pending' ? undefined : onBack} />

      {phase === 'confirm' || phase === 'pending' ? (
        <>
          <GlassCard className="flex items-center gap-3">
            <VisualAsset src={gift.imageSrc} placement="inline" className="h-16 w-16 object-contain" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-extrabold text-[#F8F9FF]">{gift.name}</p>
              <p className="text-[12px] font-semibold text-[#ADB2D5]">
                {RARITY_LABELS[gift.rarity]} · #{gift.telegramUniqueId}
              </p>
              <p className="dp-tabular mt-1 text-[16px] font-extrabold text-[#00D1FF]">
                {formatTonLabel(listing.priceNanotons)}
              </p>
            </div>
          </GlassCard>

          <GlassCard>
            <Row label="Цена" value={formatTonLabel(listing.priceNanotons)} />
            <Row label="Комиссия маркетплейса" value={MARKETPLACE_FEE_LABEL} />
            <Row label="К оплате" value={formatTonLabel(listing.priceNanotons)} emphasize />
            <Row
              label="Доступно"
              value={`${formatNanotons(wallet.availableNanotons)} TON`}
            />
          </GlassCard>

          {phase === 'pending' ? (
            <GlassCard className="flex flex-col items-center gap-2 py-6 text-center">
              <Hourglass className="h-8 w-8 text-[#00D1FF]" />
              <StatusBadge tone="pending" label="Перевод в обработке" />
              <p className="text-[13px] text-[#ADB2D5]">Резерв и смена владельца…</p>
            </GlassCard>
          ) : (
            <PrimaryButton fullWidth size="lg" onClick={handleConfirm}>
              Подтвердить покупку
            </PrimaryButton>
          )}
        </>
      ) : null}

      {phase === 'success' ? (
        <GlassCard className="flex flex-col items-center gap-3 py-8 text-center" variant="hero">
          <CheckCircle2 className="h-12 w-12 text-[#24E5B5]" />
          <StatusBadge tone="success" label="Успешно" />
          <VisualAsset src={gift.imageSrc} placement="inline" className="h-24 w-24 object-contain" />
          <p className="text-[16px] font-extrabold text-[#F8F9FF]">
            {gift.name} добавлен в инвентарь
          </p>
          <p className="dp-tabular text-[12px] font-semibold text-[#AEE1FF]">
            Уникальный идентификатор · #{gift.telegramUniqueId}
          </p>
          <PrimaryButton fullWidth onClick={onGoInventory}>
            Перейти в инвентарь
          </PrimaryButton>
          <SecondaryButton fullWidth onClick={onContinueShopping}>
            Продолжить покупки
          </SecondaryButton>
        </GlassCard>
      ) : null}

      {phase === 'failed' ? (
        <GlassCard className="flex flex-col items-center gap-3 py-8 text-center">
          <XCircle className="h-12 w-12 text-[#FF4D7E]" />
          <StatusBadge tone="failed" label="Ошибка" />
          <p className="text-[14px] font-semibold text-[#ADB2D5]">
            Не удалось завершить покупку{errorHint ? ` (${errorHint})` : ''}.
          </p>
          <PrimaryButton fullWidth onClick={() => setPhase('confirm')}>
            Повторить
          </PrimaryButton>
          <SecondaryButton fullWidth onClick={onBack}>
            Назад
          </SecondaryButton>
        </GlassCard>
      ) : null}

      {phase === 'insufficient' ? (
        <GlassCard className="flex flex-col items-center gap-3 py-8 text-center">
          <Wallet className="h-12 w-12 text-[#FFC94A]" />
          <StatusBadge tone="failed" label="Недостаточно TON" />
          <p className="text-[14px] font-semibold text-[#ADB2D5]">
            Не хватает{' '}
            <span className="dp-tabular text-[#F8F9FF]">
              {formatTonLabel(listing.priceNanotons - wallet.availableNanotons)}
            </span>
          </p>
          <PrimaryButton fullWidth onClick={onGoWallet}>
            Пополнить баланс
          </PrimaryButton>
          <SecondaryButton fullWidth onClick={() => setPhase('confirm')}>
            Назад к подтверждению
          </SecondaryButton>
        </GlassCard>
      ) : null}
    </div>
  );
}

function Row({
  label,
  value,
  emphasize = false,
}: {
  label: string;
  value: string;
  emphasize?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#7A4DFF]/15 py-2.5 last:border-0">
      <span className="text-[12px] font-semibold text-[#ADB2D5]">{label}</span>
      <span
        className={[
          'dp-tabular text-[13px] font-extrabold',
          emphasize ? 'text-[#00D1FF]' : 'text-[#F8F9FF]',
        ].join(' ')}
      >
        {value}
      </span>
    </div>
  );
}
