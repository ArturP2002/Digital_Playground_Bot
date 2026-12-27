import { ArrowLeftRight, CheckCircle2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  VisualAsset,
} from '../../components/ui';
import {
  DEMO_ME_USER_ID,
  getGiftById,
  getListingById,
  getMyInventory,
  giftErrorMessage,
  marketAcceptOffer,
  marketAcceptSwap,
  marketCreateOffer,
  marketCreateSwap,
  marketDeclineOffer,
  marketDeclineSwap,
  useGiftsMarket,
} from '../../data/giftsMarket';
import { useDemoWallet } from '../../data/demoWallet';
import { useLiveWallet } from '../../components/wallet/WalletProvider';
import {
  formatNanotons,
  formatTonLabel,
  parseTonInputToNanotons,
} from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface GiftOfferSwapScreenProps {
  /** Если задан — режим «сделать оффер» по лоту. */
  listingId?: string | null;
  /** Если задан — предложить обмен на этот Gift. */
  requestedGiftId?: string | null;
  onBack: () => void;
}

type Tab = 'incoming' | 'swaps' | 'make';

/**
 * Экран 35: офферы и обмены.
 */
export function GiftOfferSwapScreen({ listingId, requestedGiftId, onBack }: GiftOfferSwapScreenProps) {
  const state = useGiftsMarket();
  const demoWallet = useDemoWallet();
  const liveWallet = useLiveWallet();
  const wallet = liveWallet.live
    ? { availableNanotons: liveWallet.availableNanotons }
    : demoWallet;
  const [tab, setTab] = useState<Tab>(listingId || requestedGiftId ? 'make' : 'incoming');
  const [offerInput, setOfferInput] = useState('25');
  const [notice, setNotice] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const myActiveGifts = getMyInventory(state).filter((gift) => gift.status === 'ACTIVE');
  const [offeredGiftId, setOfferedGiftId] = useState(myActiveGifts[0]?.id ?? '');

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
    if (!listingId || submittingRef.current) return;
    if (offerNanotons == null || offerNanotons <= 0) {
      setNotice('Укажите сумму предложения');
      return;
    }
    submittingRef.current = true;
    void marketCreateOffer(listingId, offerNanotons).then((result) => {
      submittingRef.current = false;
      if (!result.ok) {
        setNotice(
          result.error === 'INSUFFICIENT_FUNDS'
            ? 'Недостаточно TON (нужен резерв предложения)'
            : result.message || giftErrorMessage(result.error),
        );
        return;
      }
      triggerHaptic('medium');
      setNotice('Предложение отправлено · TON зарезервированы');
      if (liveWallet.live) void liveWallet.refresh();
    });
  };

  const submitSwap = () => {
    if (!requestedGiftId || !offeredGiftId || submittingRef.current) return;
    submittingRef.current = true;
    void marketCreateSwap(offeredGiftId, requestedGiftId).then((result) => {
      submittingRef.current = false;
      if (!result.ok) {
        setNotice(result.message || giftErrorMessage(result.error));
        return;
      }
      triggerHaptic('medium');
      setNotice('Обмен предложен · оба экземпляра заблокированы до ответа');
      setTab('swaps');
    });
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

      {tab === 'make' && requestedGiftId ? (
        <MakeSwapCard
          requestedGiftId={requestedGiftId}
          offeredGiftId={offeredGiftId}
          myActiveGifts={myActiveGifts}
          onOfferedChange={setOfferedGiftId}
          onSubmit={submitSwap}
          stateGifts={state}
        />
      ) : null}

      {tab === 'make' && !requestedGiftId ? (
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
                        void marketAcceptOffer(offer.id).then((result) => {
                          setNotice(
                            result.ok
                              ? 'Предложение принято · подарок передан'
                              : giftErrorMessage(result.error),
                          );
                          triggerHaptic(result.ok ? 'medium' : 'light');
                          if (result.ok && liveWallet.live) void liveWallet.refresh();
                        });
                      }}
                    >
                      Принять
                    </PrimaryButton>
                    <SecondaryButton
                      fullWidth
                      onClick={() => {
                        if (submittingRef.current) return;
                        submittingRef.current = true;
                        void marketDeclineOffer(offer.id).then((result) => {
                          submittingRef.current = false;
                          setNotice(
                            result.ok
                              ? 'Предложение отклонено'
                              : result.message || giftErrorMessage(result.error),
                          );
                          triggerHaptic(result.ok ? 'light' : 'light');
                          if (result.ok && liveWallet.live) void liveWallet.refresh();
                        });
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
              const outgoing = swap.fromUserId === DEMO_ME_USER_ID;
              const incoming = swap.toUserId === DEMO_ME_USER_ID || (!swap.toUserId && !outgoing);
              return (
                <GlassCard key={swap.id} variant="magenta">
                  <p className="text-[12px] font-semibold text-[#ADB2D5]">
                    {outgoing ? 'Вы предложили обмен' : `${swap.fromDisplayName} предлагает обмен`}
                  </p>
                  <div className="mt-3 flex items-center gap-2">
                    <SwapSide
                      title={outgoing ? 'Отдаёте' : 'Вы получаете'}
                      giftName={offered.name}
                      uniqueId={offered.telegramUniqueId}
                      imageSrc={offered.imageSrc}
                    />
                    <ArrowLeftRight className="h-5 w-5 shrink-0 text-[#FF4DCE]" />
                    <SwapSide
                      title={outgoing ? 'Вы получаете' : 'Отдаёте'}
                      giftName={requested.name}
                      uniqueId={requested.telegramUniqueId}
                      imageSrc={requested.imageSrc}
                    />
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
                    {incoming ? (
                      <PrimaryButton
                        fullWidth
                        onClick={() => {
                          if (submittingRef.current) return;
                          submittingRef.current = true;
                          void marketAcceptSwap(swap.id).then((result) => {
                            submittingRef.current = false;
                            setNotice(
                              result.ok ? 'Обмен выполнен' : result.message || giftErrorMessage(result.error),
                            );
                            triggerHaptic(result.ok ? 'medium' : 'light');
                            if (result.ok && liveWallet.live) void liveWallet.refresh();
                          });
                        }}
                      >
                        Подтвердить
                      </PrimaryButton>
                    ) : (
                      <SecondaryButton fullWidth disabled>
                        Ожидает ответа
                      </SecondaryButton>
                    )}
                    <SecondaryButton
                      fullWidth
                      onClick={() => {
                        if (submittingRef.current) return;
                        submittingRef.current = true;
                        void marketDeclineSwap(swap.id).then((result) => {
                          submittingRef.current = false;
                          setNotice(
                            result.ok ? 'Обмен отклонён' : result.message || giftErrorMessage(result.error),
                          );
                          triggerHaptic('light');
                        });
                      }}
                    >
                      {outgoing ? 'Отменить' : 'Отклонить'}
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

function MakeSwapCard({
  requestedGiftId,
  offeredGiftId,
  myActiveGifts,
  onOfferedChange,
  onSubmit,
  stateGifts,
}: {
  requestedGiftId: string;
  offeredGiftId: string;
  myActiveGifts: Array<{ id: string; name: string; telegramUniqueId: string }>;
  onOfferedChange: (giftId: string) => void;
  onSubmit: () => void;
  stateGifts: ReturnType<typeof useGiftsMarket>;
}) {
  const requested = getGiftById(requestedGiftId, stateGifts);
  if (!requested) {
    return (
      <GlassCard>
        <p className="text-[13px] text-[#ADB2D5]">Подарок для обмена не найден</p>
      </GlassCard>
    );
  }
  return (
    <GlassCard className="flex flex-col gap-3">
      <p className="text-[13px] font-semibold text-[#ADB2D5]">
        Вы просите #{requested.telegramUniqueId} · {requested.name}
      </p>
      {myActiveGifts.length === 0 ? (
        <p className="text-[13px] text-[#ADB2D5]">Нет свободного экземпляра для обмена</p>
      ) : (
        <label className="flex flex-col gap-1">
          <span className="text-[12px] font-semibold text-[#ADB2D5]">Ваш Gift</span>
          <select
            value={offeredGiftId}
            onChange={(event) => onOfferedChange(event.target.value)}
            className="h-12 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F] px-3 text-[14px] font-bold text-[#F8F9FF] outline-none"
          >
            {myActiveGifts.map((gift) => (
              <option key={gift.id} value={gift.id}>
                {gift.name} · #{gift.telegramUniqueId}
              </option>
            ))}
          </select>
        </label>
      )}
      <PrimaryButton fullWidth disabled={!offeredGiftId} onClick={onSubmit}>
        Предложить обмен
      </PrimaryButton>
    </GlassCard>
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
