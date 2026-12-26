import { ArrowLeftRight, CheckCircle2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  VisualAsset,
} from '../../components/ui';
import {
  demoAcceptOffer,
  demoAcceptSwap,
  demoCreateOffer,
  demoDeclineOffer,
  demoDeclineSwap,
  DEMO_ME_USER_ID,
  getGiftById,
  getListingById,
  giftErrorMessage,
  useDemoGifts,
} from '../../data/demoGifts';
import { useDemoWallet } from '../../data/demoWallet';
import {
  formatNanotons,
  formatTonLabel,
  parseTonInputToNanotons,
} from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface GiftOfferSwapScreenProps {
  /** Если задан — режим «сделать оффер» по лоту. */
  listingId?: string | null;
  onBack: () => void;
}

type Tab = 'incoming' | 'swaps' | 'make';

/**
 * Экран 35: офферы и обмены.
 */
export function GiftOfferSwapScreen({ listingId, onBack }: GiftOfferSwapScreenProps) {
  const state = useDemoGifts();
  const wallet = useDemoWallet();
  const [tab, setTab] = useState<Tab>(listingId ? 'make' : 'incoming');
  const [offerInput, setOfferInput] = useState('25');
  const [notice, setNotice] = useState<string | null>(null);

  const listing = listingId ? getListingById(listingId, state) : undefined;
  const listingGift = listing ? getGiftById(listing.giftId, state) : undefined;
  const offerNanotons = useMemo(() => parseTonInputToNanotons(offerInput), [offerInput]);

  const incomingOffers = state.offers.filter((o) => {
    if (o.status !== 'pending') return false;
    const lst = state.listings.find((l) => l.id === o.listingId);
    return lst?.sellerId === DEMO_ME_USER_ID;
  });

  const pendingSwaps = state.swaps.filter((s) => s.status === 'pending');

  const submitOffer = () => {
    if (!listingId) return;
    if (offerNanotons == null || offerNanotons <= 0) {
      setNotice('Укажите сумму предложения');
      return;
    }
    const result = demoCreateOffer(listingId, offerNanotons);
    if (!result.ok) {
      setNotice(
        result.error === 'INSUFFICIENT_FUNDS'
          ? 'Недостаточно TON (нужен резерв предложения)'
          : giftErrorMessage(result.error),
      );
      return;
    }
    triggerHaptic('medium');
    setNotice('Предложение отправлено · TON зарезервированы');
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Предложения и обмен" onBack={onBack} />

      <div className="flex gap-1 rounded-2xl border border-[#7A4DFF]/30 bg-[#11132F]/80 p-1">
        {(
          [
            { id: 'incoming' as const, label: 'Входящие' },
            { id: 'swaps' as const, label: 'Обмены' },
            { id: 'make' as const, label: 'Предложение' },
          ] as const
        ).map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setTab(item.id);
              }}
              className={[
                'min-h-10 flex-1 rounded-[14px] text-[12px] font-bold cursor-pointer',
                active
                  ? 'bg-[#7A4DFF]/35 text-[#F8F9FF]'
                  : 'text-[#ADB2D5]',
              ].join(' ')}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {notice ? (
        <p className="rounded-2xl border border-[#00D1FF]/35 bg-[#00D1FF]/10 px-3 py-2 text-[12px] font-semibold text-[#AEE1FF]">
          {notice}
        </p>
      ) : null}

      {tab === 'make' ? (
        listing && listingGift ? (
          <GlassCard className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <VisualAsset src={listingGift.imageSrc} placement="inline" className="h-14 w-14 object-contain" />
              <div>
                <p className="text-[14px] font-extrabold text-[#F8F9FF]">{listingGift.name}</p>
                <p className="dp-tabular text-[11px] text-[#ADB2D5]">
                  #{listingGift.telegramUniqueId}
                </p>
                <p className="dp-tabular mt-1 text-[13px] font-bold text-[#00D1FF]">
                  Цена лота · {formatTonLabel(listing.priceNanotons)}
                </p>
              </div>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-[#ADB2D5]">Ваше предложение, TON</span>
              <input
                inputMode="decimal"
                value={offerInput}
                onChange={(event) => setOfferInput(event.target.value)}
                className="dp-tabular h-12 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F] px-3 text-[16px] font-extrabold text-[#F8F9FF] outline-none"
              />
            </label>
            <p className="text-[11px] text-[#ADB2D5]">
              Доступно {formatNanotons(wallet.availableNanotons)} TON · сумма уйдёт в резерв до ответа
            </p>
            <PrimaryButton fullWidth onClick={submitOffer}>
              Отправить предложение
            </PrimaryButton>
          </GlassCard>
        ) : (
          <GlassCard>
            <p className="text-[13px] text-[#ADB2D5]">
              Откройте карточку лота и нажмите «Сделать предложение», либо примите входящие предложения.
            </p>
          </GlassCard>
        )
      ) : null}

      {tab === 'incoming' ? (
        incomingOffers.length === 0 ? (
          <GlassCard className="py-8 text-center">
            <p className="text-[14px] font-bold text-[#F8F9FF]">Нет входящих предложений</p>
            <p className="mt-1 text-[12px] text-[#ADB2D5]">
              Когда кто-то предложит цену по вашему лоту — он появится здесь.
            </p>
          </GlassCard>
        ) : (
          <div className="flex flex-col gap-3">
            {incomingOffers.map((offer) => {
              const lst = getListingById(offer.listingId, state);
              const gift = lst ? getGiftById(lst.giftId, state) : undefined;
              if (!lst || !gift) return null;
              const delta = offer.amountNanotons - lst.priceNanotons;
              return (
                <GlassCard key={offer.id} variant="purple">
                  <div className="flex items-center gap-3">
                    <VisualAsset src={gift.imageSrc} placement="inline" className="h-12 w-12 object-contain" />
                    <div className="min-w-0">
                      <p className="text-[14px] font-extrabold text-[#F8F9FF]">{gift.name}</p>
                      <p className="text-[11px] text-[#ADB2D5]">
                        {offer.fromDisplayName} · ваш лот
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
                    <div className="rounded-xl border border-[#7A4DFF]/25 bg-[#11132F]/70 p-2.5">
                      <p className="text-[#ADB2D5]">Ваша цена</p>
                      <p className="dp-tabular font-extrabold text-[#F8F9FF]">
                        {formatTonLabel(lst.priceNanotons)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#24E5B5]/30 bg-[#24E5B5]/10 p-2.5">
                      <p className="text-[#ADB2D5]">Предложение</p>
                      <p className="dp-tabular font-extrabold text-[#24E5B5]">
                        {formatTonLabel(offer.amountNanotons)}
                      </p>
                    </div>
                  </div>
                  <p className="dp-tabular mt-2 text-[11px] font-semibold text-[#AEE1FF]">
                    {delta >= 0 ? 'Выше на' : 'Ниже на'} {formatTonLabel(Math.abs(delta), { withSign: false })}
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <PrimaryButton
                      fullWidth
                      onClick={() => {
                        const result = demoAcceptOffer(offer.id);
                        setNotice(
                          result.ok ? 'Предложение принято · подарок передан' : giftErrorMessage(result.error),
                        );
                        triggerHaptic(result.ok ? 'medium' : 'light');
                      }}
                    >
                      Принять
                    </PrimaryButton>
                    <SecondaryButton
                      fullWidth
                      onClick={() => {
                        demoDeclineOffer(offer.id);
                        triggerHaptic('light');
                        setNotice('Предложение отклонено');
                      }}
                    >
                      Отклонить
                    </SecondaryButton>
                  </div>
                </GlassCard>
              );
            })}
          </div>
        )
      ) : null}

      {tab === 'swaps' ? (
        pendingSwaps.length === 0 ? (
          <GlassCard className="py-8 text-center">
            <p className="text-[14px] font-bold text-[#F8F9FF]">Нет активных обменов</p>
          </GlassCard>
        ) : (
          <div className="flex flex-col gap-3">
            {pendingSwaps.map((swap) => {
              const offered = getGiftById(swap.offeredGiftId, state);
              const requested = getGiftById(swap.requestedGiftId, state);
              if (!offered || !requested) return null;
              return (
                <GlassCard key={swap.id} variant="magenta">
                  <p className="text-[12px] font-semibold text-[#ADB2D5]">
                    {swap.fromDisplayName} предлагает обмен
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <SwapSide title="Вы получаете" giftName={offered.name} uniqueId={offered.telegramUniqueId} imageSrc={offered.imageSrc} />
                    <ArrowLeftRight className="h-5 w-5 shrink-0 text-[#FF4DCE]" />
                    <SwapSide title="Отдаёте" giftName={requested.name} uniqueId={requested.telegramUniqueId} imageSrc={requested.imageSrc} />
                  </div>
                  <ul className="mt-3 space-y-1.5 text-[11px] font-semibold text-[#24E5B5]">
                    <li className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Соглашение об обмене
                    </li>
                    <li className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Проверка уникального идентификатора
                    </li>
                    <li className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Атомарная смена владельцев
                    </li>
                  </ul>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <PrimaryButton
                      fullWidth
                      onClick={() => {
                        const result = demoAcceptSwap(swap.id);
                        setNotice(result.ok ? 'Обмен выполнен' : giftErrorMessage(result.error));
                        triggerHaptic(result.ok ? 'medium' : 'light');
                      }}
                    >
                      Подтвердить
                    </PrimaryButton>
                    <SecondaryButton
                      fullWidth
                      onClick={() => {
                        demoDeclineSwap(swap.id);
                        setNotice('Обмен отклонён');
                        triggerHaptic('light');
                      }}
                    >
                      Отклонить
                    </SecondaryButton>
                  </div>
                </GlassCard>
              );
            })}
          </div>
        )
      ) : null}
    </div>
  );
}

function SwapSide({
  title,
  giftName,
  uniqueId,
  imageSrc,
}: {
  title: string;
  giftName: string;
  uniqueId: string;
  imageSrc: string;
}) {
  return (
    <div className="min-w-0 flex-1 rounded-2xl border border-[#7A4DFF]/30 bg-[#11132F]/80 p-2.5 text-center">
      <p className="text-[10px] font-semibold text-[#ADB2D5]">{title}</p>
      <VisualAsset src={imageSrc} placement="inline" className="mx-auto mt-1 h-12 w-12 object-contain" />
      <p className="mt-1 truncate text-[12px] font-extrabold text-[#F8F9FF]">{giftName}</p>
      <p className="dp-tabular truncate text-[10px] text-[#AEE1FF]">#{uniqueId}</p>
    </div>
  );
}
