import { Eye, Heart } from 'lucide-react';
import { useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
  VisualAsset,
} from '../../components/ui';
import {
  DEMO_ME_USER_ID,
  getGiftById,
  getMyListings,
  giftErrorMessage,
  isGiftsLive,
  marketCancelListing,
  useGiftsMarket,
  type ListingStatus,
} from '../../data/giftsMarket';
import { formatTonLabel } from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';
import { GiftsSubNav, type GiftsHubTab } from './GiftsSubNav';

export interface GiftMyListingsScreenProps {
  onOpenHub: (tab: GiftsHubTab) => void;
  onOpenListing: (listingId: string) => void;
  onOpenOffers: () => void;
  onSellFromInventory: () => void;
}

type ListFilter = 'active' | 'sold' | 'cancelled';

/**
 * Экран 34: мои объявления + быстрый вход к офферам.
 */
export function GiftMyListingsScreen({
  onOpenHub,
  onOpenListing,
  onOpenOffers,
  onSellFromInventory,
}: GiftMyListingsScreenProps) {
  const state = useGiftsMarket();
  const [filter, setFilter] = useState<ListFilter>('active');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const mine = getMyListings(state, filter as ListingStatus);
  const incomingOffers = state.offers.filter((o) => {
    if (o.status !== 'pending') return false;
    const listing = state.listings.find((l) => l.id === o.listingId);
    return listing?.sellerId === DEMO_ME_USER_ID;
  });

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-3.5 px-4 pt-3 pb-4">
      <header>
        <h1 className="text-[24px] font-extrabold tracking-tight text-[#F8F9FF]">
          Мои объявления
        </h1>
        <p className="mt-0.5 text-[12px] text-[#ADB2D5]">
          Фиксированные продажи{isGiftsLive() ? '' : ' · демо'}
        </p>
      </header>

      <GiftsSubNav active="listings" onSelect={onOpenHub} />

      {cancelError ? (
        <p className="text-[12px] font-semibold text-[#FF4D7E]" role="alert">
          {cancelError}
        </p>
      ) : null}

      {incomingOffers.length > 0 ? (
        <GlassCard variant="magenta" className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[13px] font-extrabold text-[#F8F9FF]">
              Входящие предложения · {incomingOffers.length}
            </p>
            <p className="text-[11px] text-[#ADB2D5]">Есть предложения по вашим лотам</p>
          </div>
          <SecondaryButton onClick={onOpenOffers}>Открыть</SecondaryButton>
        </GlassCard>
      ) : null}

      <div className="flex gap-2">
        {(
          [
            { id: 'active' as const, label: 'Активные' },
            { id: 'sold' as const, label: 'Проданные' },
            { id: 'cancelled' as const, label: 'Снятые' },
          ] as const
        ).map((item) => {
          const active = filter === item.id;
          const count = getMyListings(state, item.id).length;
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
                  ? 'border-[#7A4DFF] bg-[#7A4DFF]/25 text-[#F8F9FF]'
                  : 'border-[#7A4DFF]/30 text-[#ADB2D5]',
              ].join(' ')}
            >
              {item.label} · {count}
            </button>
          );
        })}
      </div>

      {mine.length === 0 ? (
        <GlassCard className="py-8 text-center">
          <p className="text-[14px] font-bold text-[#F8F9FF]">Пока пусто</p>
          <p className="mt-1 text-[12px] text-[#ADB2D5]">
            Выставьте подарок из инвентаря — каждый по уникальному идентификатору.
          </p>
          <PrimaryButton className="mt-4" fullWidth onClick={onSellFromInventory}>
            Выбрать из инвентаря
          </PrimaryButton>
        </GlassCard>
      ) : (
        <div className="flex flex-col gap-2.5">
          {mine.map((listing) => {
            const gift = getGiftById(listing.giftId, state);
            if (!gift) return null;
            return (
              <GlassCard key={listing.id} padded={false} className="overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onOpenListing(listing.id);
                  }}
                  className="flex w-full items-center gap-3 p-3 text-left cursor-pointer"
                >
                  <VisualAsset src={gift.imageSrc} placement="inline" className="h-14 w-14 shrink-0 object-contain" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-[14px] font-extrabold text-[#F8F9FF]">
                        {gift.name}
                      </p>
                      <StatusBadge
                        tone={
                          listing.status === 'active'
                            ? 'success'
                            : listing.status === 'sold'
                              ? 'info'
                              : 'pending'
                        }
                        label={
                          listing.status === 'active'
                            ? 'Активно'
                            : listing.status === 'sold'
                              ? 'Продано'
                              : 'Снято'
                        }
                      />
                    </div>
                    <p className="dp-tabular text-[11px] font-semibold text-[#ADB2D5]">
                      #{gift.telegramUniqueId}
                    </p>
                    <p className="dp-tabular mt-1 text-[14px] font-extrabold text-[#00D1FF]">
                      {formatTonLabel(listing.priceNanotons)}
                    </p>
                    <div className="mt-1 flex items-center gap-3 text-[11px] text-[#ADB2D5]">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="h-3 w-3" /> {listing.views}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Heart className="h-3 w-3" /> {listing.favorites}
                      </span>
                    </div>
                  </div>
                </button>
                {listing.status === 'active' ? (
                  <div className="border-t border-[#7A4DFF]/20 px-3 py-2">
                    <SecondaryButton
                      fullWidth
                      size="md"
                      onClick={() => {
                        void marketCancelListing(listing.id).then((result) => {
                          if (!result.ok) {
                            setCancelError(result.message || giftErrorMessage(result.error));
                            return;
                          }
                          setCancelError(null);
                          triggerHaptic('light');
                        });
                      }}
                    >
                      Снять с продажи
                    </SecondaryButton>
                  </div>
                ) : null}
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
}
