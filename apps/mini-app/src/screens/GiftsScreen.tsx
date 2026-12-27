import { useCallback, useEffect, useState } from 'react';
import type { NavTabId } from '../components/ui';
import { setTelegramBackButton, triggerHaptic } from '../lib/telegram';
import { GiftAuctionsScreen } from './gifts/GiftAuctionsScreen';
import { GiftBuyScreen } from './gifts/GiftBuyScreen';
import { GiftDetailScreen } from './gifts/GiftDetailScreen';
import { GiftInventoryScreen } from './gifts/GiftInventoryScreen';
import { GiftMyListingsScreen } from './gifts/GiftMyListingsScreen';
import { GiftOfferSwapScreen } from './gifts/GiftOfferSwapScreen';
import { GiftSellScreen } from './gifts/GiftSellScreen';
import { GiftsCatalogScreen } from './gifts/GiftsCatalogScreen';
import { GiftsFiltersScreen } from './gifts/GiftsFiltersScreen';
import type { GiftsHubTab } from './gifts/GiftsSubNav';
import { demoBumpListingViews } from '../data/demoGifts';
import { getListingById, getGiftsMarketSnapshot, isGiftsLive } from '../data/giftsMarket';

export type GiftsSection =
  | 'catalog'
  | 'filters'
  | 'detail'
  | 'buy'
  | 'sell'
  | 'listings'
  | 'offer'
  | 'auctions'
  | 'auctionDetail'
  | 'inventory'
  | 'inventoryDetail';

export type GiftsInitialSection = 'catalog' | 'inventory' | 'auctions' | 'listings';

export interface GiftsScreenProps {
  onNavigateTab: (tab: NavTabId) => void;
  /** Стартовый хаб (например, «Мои Gifts» из профиля). */
  initialSection?: GiftsInitialSection;
}

/**
 * Роутер вкладки Gifts: экраны 29–37, nested + Telegram BackButton.
 */
export function GiftsScreen({
  onNavigateTab,
  initialSection = 'catalog',
}: GiftsScreenProps) {
  const [section, setSection] = useState<GiftsSection>(initialSection);
  const [listingId, setListingId] = useState<string | null>(null);
  const [giftId, setGiftId] = useState<string | null>(null);
  const [auctionId, setAuctionId] = useState<string | null>(null);
  const [offerListingId, setOfferListingId] = useState<string | null>(null);
  const [swapGiftId, setSwapGiftId] = useState<string | null>(null);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  /** Восстановление при рассинхроне section ↔ id (без setState в render). */
  useEffect(() => {
    if (section === 'detail' && !giftId) setSection('catalog');
    else if (section === 'buy' && !listingId) setSection('catalog');
    else if (section === 'sell' && !giftId) setSection('inventory');
    else if (section === 'auctionDetail' && !auctionId) setSection('auctions');
    else if (section === 'inventoryDetail' && !giftId) setSection('inventory');
  }, [section, giftId, listingId, auctionId]);

  const goHub = useCallback((tab: GiftsHubTab) => {
    triggerHaptic('light');
    setListingId(null);
    setGiftId(null);
    setAuctionId(null);
    setOfferListingId(null);
    setSwapGiftId(null);
    if (tab === 'catalog') setSection('catalog');
    else if (tab === 'inventory') setSection('inventory');
    else if (tab === 'auctions') setSection('auctions');
    else setSection('listings');
  }, []);

  const goCatalog = useCallback(() => {
    triggerHaptic('light');
    setSection('catalog');
    setListingId(null);
    setGiftId(null);
  }, []);

  const isHub =
    section === 'catalog' ||
    section === 'inventory' ||
    section === 'auctions' ||
    section === 'listings';

  useEffect(() => {
    if (isHub) {
      return setTelegramBackButton(false);
    }

    const back = () => {
      triggerHaptic('light');
      if (section === 'filters') {
        setSection('catalog');
        return;
      }
      if (section === 'detail') {
        setSection(listingId ? 'catalog' : 'inventory');
        return;
      }
      if (section === 'buy') {
        setSection('detail');
        return;
      }
      if (section === 'sell') {
        setSection(giftId ? 'inventoryDetail' : 'listings');
        return;
      }
      if (section === 'offer') {
        setSection(offerListingId ? 'detail' : 'listings');
        return;
      }
      if (section === 'auctionDetail') {
        setSection('auctions');
        setAuctionId(null);
        return;
      }
      if (section === 'inventoryDetail') {
        setSection('inventory');
        setGiftId(null);
        return;
      }
      setSection('catalog');
    };

    return setTelegramBackButton(true, back);
  }, [isHub, section, listingId, giftId, offerListingId]);

  const openListingDetail = (id: string) => {
    if (!isGiftsLive()) demoBumpListingViews(id);
    const listing = getListingById(id, getGiftsMarketSnapshot());
    setListingId(id);
    setGiftId(listing?.giftId ?? null);
    setSection('detail');
  };

  if (section === 'filters') {
    return (
      <GiftsFiltersScreen
        onBack={goCatalog}
        onApply={() => {
          triggerHaptic('light');
          setSection('catalog');
        }}
      />
    );
  }

  if (section === 'detail') {
    if (!giftId) return null;
    return (
      <GiftDetailScreen
        giftId={giftId}
        listingId={listingId}
        onBack={() => {
          triggerHaptic('light');
          setSection(listingId ? 'catalog' : 'inventory');
        }}
        onBuy={(id) => {
          setListingId(id);
          setSection('buy');
        }}
        onSell={(id) => {
          setGiftId(id);
          setSection('sell');
        }}
        onOffer={(id) => {
          setOfferListingId(id);
          setListingId(id);
          setSwapGiftId(null);
          setSection('offer');
        }}
        onSwap={(id) => {
          setSwapGiftId(id);
          setOfferListingId(null);
          setSection('offer');
        }}
      />
    );
  }

  if (section === 'buy') {
    if (!listingId) return null;
    return (
      <GiftBuyScreen
        listingId={listingId}
        onBack={() => setSection('detail')}
        onGoInventory={() => goHub('inventory')}
        onGoWallet={() => onNavigateTab('wallet')}
        onContinueShopping={goCatalog}
      />
    );
  }

  if (section === 'sell') {
    if (!giftId) return null;
    return (
      <GiftSellScreen
        giftId={giftId}
        onBack={() => {
          triggerHaptic('light');
          setSection('inventoryDetail');
        }}
        onListed={() => goHub('listings')}
        onAuctionCreated={(id) => {
          setAuctionId(id);
          setSection('auctionDetail');
        }}
      />
    );
  }

  if (section === 'offer') {
    return (
      <GiftOfferSwapScreen
        listingId={offerListingId}
        requestedGiftId={swapGiftId}
        onBack={() => {
          triggerHaptic('light');
          if ((offerListingId || swapGiftId) && giftId) setSection('detail');
          else setSection('listings');
        }}
      />
    );
  }

  if (section === 'auctionDetail') {
    if (!auctionId) return null;
    return (
      <GiftAuctionsScreen
        onOpenHub={goHub}
        onOpenAuction={(id) => {
          setAuctionId(id);
          setSection('auctionDetail');
        }}
        focusedAuctionId={auctionId}
        onBackFromDetail={() => {
          triggerHaptic('light');
          setAuctionId(null);
          setSection('auctions');
        }}
      />
    );
  }

  if (section === 'inventoryDetail') {
    if (!giftId) return null;
    return (
      <GiftInventoryScreen
        onOpenHub={goHub}
        onOpenGift={(id) => {
          setGiftId(id);
          setListingId(null);
          setSection('inventoryDetail');
        }}
        onSellGift={(id) => {
          setGiftId(id);
          setSection('sell');
        }}
        focusedGiftId={giftId}
        onBackFromDetail={() => {
          triggerHaptic('light');
          setSection('inventory');
        }}
      />
    );
  }

  if (section === 'inventory') {
    return (
      <GiftInventoryScreen
        onOpenHub={goHub}
        onOpenGift={(id) => {
          setGiftId(id);
          setListingId(null);
          setSection('inventoryDetail');
        }}
        onSellGift={(id) => {
          setGiftId(id);
          setSection('sell');
        }}
      />
    );
  }

  if (section === 'listings') {
    return (
      <GiftMyListingsScreen
        onOpenHub={goHub}
        onOpenListing={openListingDetail}
        onOpenOffers={() => {
          setOfferListingId(null);
    setSwapGiftId(null);
          setSection('offer');
        }}
        onSellFromInventory={() => goHub('inventory')}
      />
    );
  }

  if (section === 'auctions') {
    return (
      <GiftAuctionsScreen
        onOpenHub={goHub}
        onOpenAuction={(id) => {
          setAuctionId(id);
          setSection('auctionDetail');
        }}
      />
    );
  }

  return (
    <GiftsCatalogScreen
      onOpenHub={goHub}
      onOpenFilters={() => setSection('filters')}
      onOpenListing={openListingDetail}
      onOpenWallet={() => onNavigateTab('wallet')}
    />
  );
}
