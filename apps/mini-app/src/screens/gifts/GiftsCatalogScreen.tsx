import { Filter, Search, SlidersHorizontal } from 'lucide-react';
import {
  GiftCard,
  TonBalancePill,
} from '../../components/ui';
import {
  listCatalogListings,
  setGiftFilters,
  toggleFavoriteGift,
  useGiftsMarket,
  type GiftQuickTag,
} from '../../data/giftsMarket';
import { triggerHaptic } from '../../lib/telegram';
import { GiftsSubNav, type GiftsHubTab } from './GiftsSubNav';

export interface GiftsCatalogScreenProps {
  onOpenHub: (tab: GiftsHubTab) => void;
  onOpenFilters: () => void;
  onOpenListing: (listingId: string) => void;
  onOpenWallet: () => void;
}

const QUICK_TAGS: Array<{ id: GiftQuickTag; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'collectible', label: 'Коллекционные' },
  { id: 'rare', label: 'Редкие' },
  { id: 'limited', label: 'Лимитированные' },
];

/**
 * Экран 29: каталог Gift Marketplace.
 */
export function GiftsCatalogScreen({
  onOpenHub,
  onOpenFilters,
  onOpenListing,
  onOpenWallet,
}: GiftsCatalogScreenProps) {
  const giftsState = useGiftsMarket();
  const rows = listCatalogListings(giftsState);
  const { filters, favoriteGiftIds } = giftsState;

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-3.5 px-4 pt-3 pb-4">
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[24px] font-extrabold tracking-tight text-[#F8F9FF]">
            Каталог подарков
          </h1>
          <p className="mt-0.5 text-[12px] font-medium text-[#ADB2D5]">
            Каждый подарок — уникальный идентификатор · комиссия ещё не утверждена
          </p>
        </div>
        <TonBalancePill onClick={onOpenWallet} />
      </header>

      <GiftsSubNav active="catalog" onSelect={onOpenHub} />

      <div className="flex gap-2">
        <label className="flex min-h-11 flex-1 items-center gap-2 rounded-2xl border border-[#7A4DFF]/35 bg-[#171B3E]/90 px-3">
          <Search className="h-4 w-4 shrink-0 text-[#ADB2D5]" aria-hidden="true" />
          <input
            type="search"
            value={filters.search}
            onChange={(event) => setGiftFilters({ search: event.target.value })}
            placeholder="Поиск по имени или номеру"
            className="min-w-0 flex-1 bg-transparent text-[13px] font-medium text-[#F8F9FF] outline-none placeholder:text-[#ADB2D5]/70"
          />
        </label>
        <button
          type="button"
          aria-label="Фильтры"
          onClick={() => {
            triggerHaptic('light');
            onOpenFilters();
          }}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#7A4DFF]/40 bg-[#21204D]/90 text-[#F8F9FF] cursor-pointer active:scale-95"
        >
          <SlidersHorizontal className="h-4.5 w-4.5" />
        </button>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-0.5">
        {QUICK_TAGS.map((tag) => {
          const active = filters.quickTag === tag.id;
          return (
            <button
              key={tag.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setGiftFilters({ quickTag: tag.id });
              }}
              className={[
                'inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-bold cursor-pointer',
                active
                  ? 'border-[#7A4DFF] bg-[#7A4DFF]/25 text-[#F8F9FF]'
                  : 'border-[#7A4DFF]/30 bg-[#171B3E]/80 text-[#ADB2D5]',
              ].join(' ')}
            >
              {tag.id === 'all' ? <Filter className="h-3 w-3" /> : null}
              {tag.label}
            </button>
          );
        })}
      </div>

      {rows.length === 0 ? (
        <div className="rounded-[22px] border border-[#7A4DFF]/30 bg-[#171B3E]/70 px-4 py-10 text-center">
          <p className="text-[15px] font-bold text-[#F8F9FF]">Ничего не найдено</p>
          <p className="mt-1 text-[12px] text-[#ADB2D5]">
            Смягчите фильтры или сбросьте поиск.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {rows.map(({ listing, gift }) => (
            <GiftCard
              key={listing.id}
              gift={gift}
              priceNanotons={listing.priceNanotons}
              favorite={favoriteGiftIds.includes(gift.id)}
              onFavoriteToggle={() => {
                triggerHaptic('light');
                toggleFavoriteGift(gift.id);
              }}
              onClick={() => {
                triggerHaptic('light');
                onOpenListing(listing.id);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
