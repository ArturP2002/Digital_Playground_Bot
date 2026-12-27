import { Clock3, Gavel } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
  VisualAsset,
} from '../../components/ui';
import {
  DEMO_ME_USER_ID,
  formatAuctionCountdown,
  getAuctionById,
  getGiftById,
  giftErrorMessage,
  marketPlaceAuctionBid,
  useGiftsMarket,
} from '../../data/giftsMarket';
import { useDemoWallet } from '../../data/demoWallet';
import { useLiveWallet } from '../../components/wallet/WalletProvider';
import {
  formatNanotons,
  formatTonLabel,
  nanotonsToInputString,
  parseTonInputToNanotons,
} from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';
import { GiftsSubNav, type GiftsHubTab } from './GiftsSubNav';

export interface GiftAuctionsScreenProps {
  onOpenHub: (tab: GiftsHubTab) => void;
  onOpenAuction: (auctionId: string) => void;
  /** Если задан — карточка аукциона + ставка. */
  focusedAuctionId?: string | null;
  onBackFromDetail?: () => void;
}

type AuctionFilter = 'all' | 'my_bids' | 'my_lots';

/**
 * Экран 36: список аукционов и карточка ставки.
 */
export function GiftAuctionsScreen({
  onOpenHub,
  onOpenAuction,
  focusedAuctionId,
  onBackFromDetail,
}: GiftAuctionsScreenProps) {
  const state = useGiftsMarket();
  const [filter, setFilter] = useState<AuctionFilter>('all');
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (focusedAuctionId) {
    return (
      <AuctionDetail
        auctionId={focusedAuctionId}
        now={now}
        onBack={onBackFromDetail ?? (() => onOpenHub('auctions'))}
      />
    );
  }

  const auctions = state.auctions.filter((a) => {
    if (a.status !== 'active') return false;
    if (filter === 'my_bids') return a.myBidNanotons != null || a.highestBidderId === DEMO_ME_USER_ID;
    if (filter === 'my_lots') return a.sellerId === DEMO_ME_USER_ID;
    return true;
  });

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-3.5 px-4 pt-3 pb-4">
      <header>
        <h1 className="text-[24px] font-extrabold tracking-tight text-[#F8F9FF]">Аукционы</h1>
        <p className="mt-0.5 text-[12px] text-[#ADB2D5]">Ставка резервирует TON · комиссия ещё не утверждена</p>
      </header>

      <GiftsSubNav active="auctions" onSelect={onOpenHub} />

      <div className="flex gap-2">
        {(
          [
            { id: 'all' as const, label: 'Все' },
            { id: 'my_bids' as const, label: 'Мои ставки' },
            { id: 'my_lots' as const, label: 'Мои лоты' },
          ] as const
        ).map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setFilter(item.id);
              }}
              className={[
                'min-h-10 flex-1 rounded-full border text-[11px] font-bold cursor-pointer',
                active
                  ? 'border-[#FFC94A]/55 bg-[#FFC94A]/15 text-[#FFD66B]'
                  : 'border-[#7A4DFF]/30 text-[#ADB2D5]',
              ].join(' ')}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {auctions.length === 0 ? (
        <GlassCard className="py-8 text-center">
          <Gavel className="mx-auto h-8 w-8 text-[#ADB2D5]" />
          <p className="mt-2 text-[14px] font-bold text-[#F8F9FF]">Нет активных лотов</p>
        </GlassCard>
      ) : (
        <div className="flex flex-col gap-2.5">
          {auctions.map((auction) => {
            const gift = getGiftById(auction.giftId, state);
            if (!gift) return null;
            const urgent = new Date(auction.endsAt).getTime() - now < 3 * 3600_000;
            return (
              <button
                key={auction.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onOpenAuction(auction.id);
                }}
                className="w-full text-left cursor-pointer"
              >
                <GlassCard className="flex items-center gap-3">
                  <VisualAsset src={gift.imageSrc} placement="inline" className="h-14 w-14 shrink-0 object-contain" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-[14px] font-extrabold text-[#F8F9FF]">
                        {gift.name}
                      </p>
                      <StatusBadge tone="pending" label="Аукцион" />
                    </div>
                    <p className="dp-tabular text-[11px] text-[#ADB2D5]">
                      #{gift.telegramUniqueId}
                    </p>
                    <p className="dp-tabular mt-1 text-[14px] font-extrabold text-[#00D1FF]">
                      {formatTonLabel(auction.currentBidNanotons)}
                    </p>
                  </div>
                  <span
                    className={[
                      'inline-flex items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-bold',
                      urgent
                        ? 'border-[#FF4D7E]/45 bg-[#FF4D7E]/12 text-[#FF4D7E]'
                        : 'border-[#FFC94A]/40 bg-[#FFC94A]/12 text-[#FFD66B]',
                    ].join(' ')}
                  >
                    <Clock3 className="h-3 w-3" />
                    {formatAuctionCountdown(auction.endsAt, now)}
                  </span>
                </GlassCard>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AuctionDetail({
  auctionId,
  now,
  onBack,
}: {
  auctionId: string;
  now: number;
  onBack: () => void;
}) {
  const state = useGiftsMarket();
  const demoWallet = useDemoWallet();
  const liveWallet = useLiveWallet();
  const wallet = liveWallet.live
    ? { availableNanotons: liveWallet.availableNanotons }
    : demoWallet;
  const auction = getAuctionById(auctionId, state);
  const gift = auction ? getGiftById(auction.giftId, state) : undefined;
  const minBid = auction
    ? auction.highestBidderId == null
      ? auction.currentBidNanotons
      : auction.currentBidNanotons + auction.minStepNanotons
    : 0;
  const [bidInput, setBidInput] = useState(() => nanotonsToInputString(minBid || 0));
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!auction) return;
    const nextMin =
      auction.highestBidderId == null
        ? auction.currentBidNanotons
        : auction.currentBidNanotons + auction.minStepNanotons;
    setBidInput(nanotonsToInputString(nextMin));
  }, [auction]);

  const bidNanotons = useMemo(() => parseTonInputToNanotons(bidInput), [bidInput]);

  if (!auction || !gift) {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Аукцион" onBack={onBack} />
        <GlassCard>
          <p className="text-[14px] text-[#ADB2D5]">Лот не найден</p>
        </GlassCard>
      </div>
    );
  }

  const placeBid = () => {
    setError(null);
    if (submittingRef.current) return;
    if (bidNanotons == null) {
      setError('Некорректная ставка');
      return;
    }
    submittingRef.current = true;
    void marketPlaceAuctionBid(auctionId, bidNanotons).then((result) => {
      submittingRef.current = false;
      if (!result.ok) {
        setError(
          result.error === 'INSUFFICIENT_FUNDS'
            ? 'Недостаточно TON'
            : result.error === 'BID_TOO_LOW'
              ? `Минимум ${formatTonLabel(minBid)}`
              : result.message || giftErrorMessage(result.error),
        );
        return;
      }
      triggerHaptic('medium');
      if (liveWallet.live) void liveWallet.refresh();
    });
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Аукцион" onBack={onBack} />

      <GlassCard variant="hero" className="flex flex-col items-center text-center">
        <VisualAsset src={gift.imageSrc} placement="inline" className="h-28 w-28 object-contain" />
        <p className="mt-2 text-[18px] font-extrabold text-[#F8F9FF]">{gift.name}</p>
        <p className="dp-tabular text-[12px] font-bold text-[#AEE1FF]">
          #{gift.telegramUniqueId}
        </p>
        <StatusBadge tone="pending" label="Аукцион" className="mt-2" />
      </GlassCard>

      <div className="grid grid-cols-3 gap-2">
        <Stat label="Текущая" value={formatTonLabel(auction.currentBidNanotons)} />
        <Stat label="Шаг" value={formatTonLabel(auction.minStepNanotons)} />
        <Stat label="До конца" value={formatAuctionCountdown(auction.endsAt, now)} />
      </div>

      <GlassCard>
        <p className="text-[12px] text-[#ADB2D5]">
          Лидер: {auction.highestBidderName ?? '—'} · продавец {auction.sellerName}
        </p>
        <p className="mt-1 text-[11px] text-[#ADB2D5]">
          Доступно {formatNanotons(wallet.availableNanotons)} TON
          {auction.myBidNanotons != null
            ? ` · ваша ставка в резерве ${formatTonLabel(auction.myBidNanotons)}`
            : ''}
        </p>
        <label className="mt-3 flex flex-col gap-1">
          <span className="text-[12px] font-semibold text-[#ADB2D5]">Ваша ставка, TON</span>
          <input
            inputMode="decimal"
            value={bidInput}
            onChange={(event) => setBidInput(event.target.value)}
            className="dp-tabular h-12 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F] px-3 text-[16px] font-extrabold text-[#F8F9FF] outline-none"
          />
        </label>
        {error ? (
          <p className="mt-2 text-[12px] font-semibold text-[#FF4D7E]" role="alert">
            {error}
          </p>
        ) : null}
      </GlassCard>

      <PrimaryButton
        fullWidth
        size="lg"
        disabled={auction.sellerId === DEMO_ME_USER_ID}
        onClick={placeBid}
      >
        Сделать ставку
      </PrimaryButton>
      {auction.sellerId === DEMO_ME_USER_ID ? (
        <SecondaryButton fullWidth disabled>
          Это ваш лот
        </SecondaryButton>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[#7A4DFF]/30 bg-[#171B3E]/85 px-2 py-3 text-center">
      <p className="dp-tabular text-[12px] font-extrabold text-[#F8F9FF]">{value}</p>
      <p className="mt-0.5 text-[10px] font-semibold text-[#ADB2D5]">{label}</p>
    </div>
  );
}
