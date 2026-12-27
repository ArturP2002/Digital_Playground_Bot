/**
 * Демо-store Gift Marketplace (frontend-first).
 * Каждый Gift — отдельный экземпляр с `telegramUniqueId` (не стакать как x2).
 * Комиссии маркетплейса — TBD (не копировать game_fee 4%).
 *
 * Контракты под будущие:
 *   GET  /v1/gifts · /v1/gifts/{id}
 *   POST /v1/market/listings · offers · swaps · auctions
 */

import { useSyncExternalStore } from 'react';
import {
  demoCreditAvailable,
  demoLockFunds,
  demoMarketplaceSpend,
  demoUnlockFunds,
  getDemoWalletSnapshot,
} from './demoWallet';
import { demoTonLiteralToNanotons, formatTonLabel } from '../lib/nanotons';
import { scheduleDemoPersist } from './demoPersist';
import { pushDemoNotification } from './demoNotifications';

export type GiftRarity = 'common' | 'rare' | 'epic' | 'legendary';

/** Custody / trade lock на экземпляр (UNIQUE блок на LISTED/AUCTION/SWAP). */
export type GiftCustodyStatus = 'ACTIVE' | 'LISTED' | 'AUCTION' | 'SWAP' | 'LOCKED';

export type ListingStatus = 'active' | 'sold' | 'cancelled' | 'completed';

export type OfferStatus = 'pending' | 'accepted' | 'declined' | 'expired';

export type SwapStatus = 'pending' | 'accepted' | 'declined';

export type AuctionStatus = 'active' | 'ended' | 'cancelled';

export type GiftQuickTag = 'all' | 'collectible' | 'rare' | 'limited';

export type GiftSort = 'popularity' | 'price_asc' | 'price_desc' | 'newest';

export const DEMO_ME_USER_ID = 'me';

export interface DemoGift {
  id: string;
  /** Уникальный Telegram gift id — ключ учёта, не название. */
  telegramUniqueId: string;
  slug: string;
  name: string;
  rarity: GiftRarity;
  collectible: boolean;
  limited: boolean;
  imageSrc: string;
  /** Владелец custody: `me` | demo seller ids. */
  ownerId: string;
  status: GiftCustodyStatus;
  description: string;
  /** Демо-метаданные карточки каталога. */
  ownersCount: number;
  rating: number;
}

export interface DemoListing {
  id: string;
  giftId: string;
  sellerId: string;
  sellerName: string;
  priceNanotons: number;
  status: ListingStatus;
  views: number;
  favorites: number;
  createdAt: string;
}

export interface DemoOffer {
  id: string;
  listingId: string;
  fromUserId: string;
  fromDisplayName: string;
  amountNanotons: number;
  status: OfferStatus;
  createdAt: string;
}

export interface DemoSwap {
  id: string;
  fromUserId: string;
  toUserId?: string;
  fromDisplayName: string;
  /** Gift, который предлагает инициатор обмена. */
  offeredGiftId: string;
  /** Gift, который инициатор просит взамен. */
  requestedGiftId: string;
  status: SwapStatus;
  createdAt: string;
}

export interface DemoAuction {
  id: string;
  giftId: string;
  sellerId: string;
  sellerName: string;
  currentBidNanotons: number;
  minStepNanotons: number;
  endsAt: string;
  status: AuctionStatus;
  highestBidderId: string | null;
  highestBidderName: string | null;
  /** Зарезервированная ставка текущего пользователя (демо). */
  myBidNanotons: number | null;
  views: number;
  favorites: number;
}

export interface GiftFilters {
  rarity: GiftRarity | 'all';
  minPriceNanotons: number;
  maxPriceNanotons: number;
  inStockOnly: boolean;
  collectibleOnly: boolean;
  sort: GiftSort;
  quickTag: GiftQuickTag;
  search: string;
}

export interface DemoGiftsState {
  gifts: DemoGift[];
  listings: DemoListing[];
  offers: DemoOffer[];
  swaps: DemoSwap[];
  auctions: DemoAuction[];
  filters: GiftFilters;
  /** Избранные giftId (демо). */
  favoriteGiftIds: string[];
}

export type DemoGiftsErrorCode =
  | 'NOT_FOUND'
  | 'ITEM_LOCKED'
  | 'INSUFFICIENT_FUNDS'
  | 'INVALID_STATE'
  | 'NOT_OWNER'
  | 'SELF_TRADE'
  | 'BID_TOO_LOW';

export type DemoGiftsResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: DemoGiftsErrorCode; message?: string };

export const GIFT_ERROR_LABELS: Record<DemoGiftsErrorCode, string> = {
  NOT_FOUND: 'Объект не найден',
  ITEM_LOCKED: 'Подарок сейчас нельзя переместить',
  INSUFFICIENT_FUNDS: 'Недостаточно TON',
  INVALID_STATE: 'Операция сейчас недоступна',
  NOT_OWNER: 'Это не ваш подарок',
  SELF_TRADE: 'Нельзя купить собственный лот',
  BID_TOO_LOW: 'Ставка слишком низкая',
};

export function giftErrorMessage(code: DemoGiftsErrorCode): string {
  return GIFT_ERROR_LABELS[code];
}

/** Комиссия маркетплейса — TBD; в UI не показывать как 4%. */
export const MARKETPLACE_FEE_LABEL = 'ещё не утверждена';

export const GIFT_CUSTODY_STATUS_LABELS: Record<GiftCustodyStatus, string> = {
  ACTIVE: 'На хранении',
  LISTED: 'В продаже',
  AUCTION: 'На аукционе',
  SWAP: 'В обмене',
  LOCKED: 'Заблокирован',
};

export const DEFAULT_GIFT_FILTERS: GiftFilters = {
  rarity: 'all',
  minPriceNanotons: 0,
  maxPriceNanotons: demoTonLiteralToNanotons('50'),
  inStockOnly: true,
  collectibleOnly: false,
  sort: 'popularity',
  quickTag: 'all',
  search: '',
};

export const RARITY_LABELS: Record<GiftRarity, string> = {
  common: 'Обычный',
  rare: 'Редкий',
  epic: 'Эпический',
  legendary: 'Легендарный',
};

export const RARITY_COLORS: Record<GiftRarity, string> = {
  common: '#ADB2D5',
  rare: '#00D1FF',
  epic: '#7A4DFF',
  legendary: '#FFC94A',
};

type Listener = () => void;

const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((listener) => listener());
}

function createSeedGifts(): DemoGift[] {
  return [
    {
      id: 'gift-gc-1',
      telegramUniqueId: 'GC-78421',
      slug: 'golden-crown',
      name: 'Золотая корона',
      rarity: 'legendary',
      collectible: true,
      limited: true,
      imageSrc: '/assets/splash/splash-gift.webp',
      ownerId: 'seller-neon',
      status: 'LISTED',
      description:
        'Коллекционная корона Digital Playground. Каждый экземпляр учитывается по уникальному идентификатору.',
      ownersCount: 4892,
      rating: 4.9,
    },
    {
      id: 'gift-gc-2',
      telegramUniqueId: 'GC-78455',
      slug: 'golden-crown',
      name: 'Золотая корона',
      rarity: 'legendary',
      collectible: true,
      limited: true,
      imageSrc: '/assets/splash/splash-gift.webp',
      ownerId: DEMO_ME_USER_ID,
      status: 'ACTIVE',
      description: 'Ваш экземпляр золотой короны. Не объединяется с другими коронами.',
      ownersCount: 4892,
      rating: 4.9,
    },
    {
      id: 'gift-gc-3',
      telegramUniqueId: 'GC-79102',
      slug: 'golden-crown',
      name: 'Золотая корона',
      rarity: 'legendary',
      collectible: true,
      limited: true,
      imageSrc: '/assets/splash/splash-gift.webp',
      ownerId: DEMO_ME_USER_ID,
      status: 'ACTIVE',
      description: 'Второй экземпляр в инвентаре — отдельный уникальный идентификатор.',
      ownersCount: 4892,
      rating: 4.9,
    },
    {
      id: 'gift-ch-1',
      telegramUniqueId: 'CH-12044',
      slug: 'crystal-heart',
      name: 'Хрустальное сердце',
      rarity: 'epic',
      collectible: true,
      limited: false,
      imageSrc: '/assets/splash/splash-heart.webp',
      ownerId: 'seller-fox',
      status: 'LISTED',
      description: 'Неоновое кристальное сердце для витрины профиля.',
      ownersCount: 2104,
      rating: 4.7,
    },
    {
      id: 'gift-ch-2',
      telegramUniqueId: 'CH-12188',
      slug: 'crystal-heart',
      name: 'Хрустальное сердце',
      rarity: 'epic',
      collectible: true,
      limited: false,
      imageSrc: '/assets/splash/splash-heart.webp',
      ownerId: DEMO_ME_USER_ID,
      status: 'ACTIVE',
      description: 'Хрустальное сердце в вашем инвентаре хранения.',
      ownersCount: 2104,
      rating: 4.7,
    },
    {
      id: 'gift-cc-1',
      telegramUniqueId: 'CC-33001',
      slug: 'cool-cat',
      name: 'Крутой кот',
      rarity: 'rare',
      collectible: true,
      limited: false,
      imageSrc: '/assets/home/hero-gift.webp',
      ownerId: 'seller-arena',
      status: 'LISTED',
      description: 'Редкий кот с неоновым ошейником.',
      ownersCount: 8720,
      rating: 4.5,
    },
    {
      id: 'gift-cc-2',
      telegramUniqueId: 'CC-33117',
      slug: 'cool-cat',
      name: 'Крутой кот',
      rarity: 'rare',
      collectible: true,
      limited: false,
      imageSrc: '/assets/home/hero-gift.webp',
      ownerId: DEMO_ME_USER_ID,
      status: 'SWAP',
      description: 'Ваш крутой кот — в обмене, который ещё не завершён (демо).',
      ownersCount: 8720,
      rating: 4.5,
    },
    {
      id: 'gift-dr-1',
      telegramUniqueId: 'DR-9011',
      slug: 'diamond-rose',
      name: 'Алмазная роза',
      rarity: 'rare',
      collectible: false,
      limited: true,
      imageSrc: '/assets/splash/splash-diamond.webp',
      ownerId: 'seller-neon',
      status: 'LISTED',
      description: 'Лимитированная алмазная роза сезона.',
      ownersCount: 1560,
      rating: 4.6,
    },
    {
      id: 'gift-dr-2',
      telegramUniqueId: 'DR-9055',
      slug: 'diamond-rose',
      name: 'Алмазная роза',
      rarity: 'rare',
      collectible: false,
      limited: true,
      imageSrc: '/assets/splash/splash-diamond.webp',
      ownerId: DEMO_ME_USER_ID,
      status: 'LISTED',
      description: 'Алмазная роза #DR-9055 выставлена на продажу (демо-лот).',
      ownersCount: 1560,
      rating: 4.6,
    },
    {
      id: 'gift-dr-3',
      telegramUniqueId: 'DR-9088',
      slug: 'diamond-rose',
      name: 'Алмазная роза',
      rarity: 'rare',
      collectible: false,
      limited: true,
      imageSrc: '/assets/splash/splash-diamond.webp',
      ownerId: DEMO_ME_USER_ID,
      status: 'ACTIVE',
      description: 'Алмазная роза #DR-9088 — не объединяется с #DR-9055.',
      ownersCount: 1560,
      rating: 4.6,
    },
    {
      id: 'gift-sp-1',
      telegramUniqueId: 'SP-4402',
      slug: 'spark-orb',
      name: 'Сфера SPARK',
      rarity: 'common',
      collectible: false,
      limited: false,
      imageSrc: '/assets/splash/splash-ton.webp',
      ownerId: 'seller-fox',
      status: 'LISTED',
      description: 'Светящаяся сфера для коллекции новичков.',
      ownersCount: 12040,
      rating: 4.2,
    },
    {
      id: 'gift-au-1',
      telegramUniqueId: 'GC-80001',
      slug: 'golden-crown',
      name: 'Золотая корона',
      rarity: 'legendary',
      collectible: true,
      limited: true,
      imageSrc: '/assets/splash/splash-gift.webp',
      ownerId: 'seller-arena',
      status: 'AUCTION',
      description: 'Экземпляр на аукционе — ставка резервирует TON.',
      ownersCount: 4892,
      rating: 4.9,
    },
    {
      id: 'gift-au-2',
      telegramUniqueId: 'CH-20001',
      slug: 'crystal-heart',
      name: 'Хрустальное сердце',
      rarity: 'epic',
      collectible: true,
      limited: false,
      imageSrc: '/assets/splash/splash-heart.webp',
      ownerId: 'seller-neon',
      status: 'AUCTION',
      description: 'Аукцион хрустального сердца.',
      ownersCount: 2104,
      rating: 4.7,
    },
    {
      id: 'gift-sw-offer',
      telegramUniqueId: 'CH-77701',
      slug: 'crystal-heart',
      name: 'Хрустальное сердце',
      rarity: 'epic',
      collectible: true,
      limited: false,
      imageSrc: '/assets/splash/splash-heart.webp',
      ownerId: 'seller-fox',
      status: 'SWAP',
      description: 'Предложен к обмену CryptoFox.',
      ownersCount: 2104,
      rating: 4.7,
    },
  ];
}

function createSeedListings(): DemoListing[] {
  return [
    {
      id: 'lst-1',
      giftId: 'gift-gc-1',
      sellerId: 'seller-neon',
      sellerName: 'NeonVault',
      priceNanotons: demoTonLiteralToNanotons('24.90'),
      status: 'active',
      views: 1284,
      favorites: 96,
      createdAt: '2026-12-15T10:00:00.000Z',
    },
    {
      id: 'lst-2',
      giftId: 'gift-ch-1',
      sellerId: 'seller-fox',
      sellerName: 'CryptoFox',
      priceNanotons: demoTonLiteralToNanotons('12.00'),
      status: 'active',
      views: 842,
      favorites: 54,
      createdAt: '2026-12-15T12:30:00.000Z',
    },
    {
      id: 'lst-3',
      giftId: 'gift-cc-1',
      sellerId: 'seller-arena',
      sellerName: 'ArenaShop',
      priceNanotons: demoTonLiteralToNanotons('18.50'),
      status: 'active',
      views: 610,
      favorites: 41,
      createdAt: '2026-12-14T18:00:00.000Z',
    },
    {
      id: 'lst-4',
      giftId: 'gift-dr-1',
      sellerId: 'seller-neon',
      sellerName: 'NeonVault',
      priceNanotons: demoTonLiteralToNanotons('9.90'),
      status: 'active',
      views: 390,
      favorites: 22,
      createdAt: '2026-12-14T09:00:00.000Z',
    },
    {
      id: 'lst-5',
      giftId: 'gift-sp-1',
      sellerId: 'seller-fox',
      sellerName: 'CryptoFox',
      priceNanotons: demoTonLiteralToNanotons('3.20'),
      status: 'active',
      views: 210,
      favorites: 8,
      createdAt: '2026-12-13T15:00:00.000Z',
    },
    {
      id: 'lst-mine-1',
      giftId: 'gift-dr-2',
      sellerId: DEMO_ME_USER_ID,
      sellerName: 'Вы',
      priceNanotons: demoTonLiteralToNanotons('11.00'),
      status: 'active',
      views: 64,
      favorites: 7,
      createdAt: '2026-12-16T07:00:00.000Z',
    },
  ];
}

function createSeedOffers(): DemoOffer[] {
  return [
    {
      id: 'off-1',
      listingId: 'lst-mine-1',
      fromUserId: 'player-7842',
      fromDisplayName: 'Player_7842',
      amountNanotons: demoTonLiteralToNanotons('12.50'),
      status: 'pending',
      createdAt: '2026-12-16T09:00:00.000Z',
    },
  ];
}

function createSeedSwaps(): DemoSwap[] {
  return [
    {
      id: 'swap-1',
      fromUserId: 'seller-fox',
      toUserId: DEMO_ME_USER_ID,
      fromDisplayName: 'CryptoFox',
      offeredGiftId: 'gift-sw-offer',
      requestedGiftId: 'gift-cc-2',
      status: 'pending',
      createdAt: '2026-12-16T08:30:00.000Z',
    },
  ];
}

function createSeedAuctions(): DemoAuction[] {
  const endsSoon = new Date(Date.now() + 2 * 3600_000 + 14 * 60_000 + 37_000).toISOString();
  const endsLater = new Date(Date.now() + 8 * 3600_000).toISOString();
  return [
    {
      id: 'auc-1',
      giftId: 'gift-au-1',
      sellerId: 'seller-arena',
      sellerName: 'ArenaShop',
      currentBidNanotons: demoTonLiteralToNanotons('42.00'),
      minStepNanotons: demoTonLiteralToNanotons('1.00'),
      endsAt: endsSoon,
      status: 'active',
      highestBidderId: 'player-2201',
      highestBidderName: 'StarPilot',
      myBidNanotons: null,
      views: 1540,
      favorites: 112,
    },
    {
      id: 'auc-2',
      giftId: 'gift-au-2',
      sellerId: 'seller-neon',
      sellerName: 'NeonVault',
      currentBidNanotons: demoTonLiteralToNanotons('11.00'),
      minStepNanotons: demoTonLiteralToNanotons('0.50'),
      endsAt: endsLater,
      status: 'active',
      highestBidderId: null,
      highestBidderName: null,
      myBidNanotons: null,
      views: 420,
      favorites: 31,
    },
  ];
}

let state: DemoGiftsState = {
  gifts: createSeedGifts(),
  listings: createSeedListings(),
  offers: createSeedOffers(),
  swaps: createSeedSwaps(),
  auctions: createSeedAuctions(),
  filters: { ...DEFAULT_GIFT_FILTERS },
  favoriteGiftIds: ['gift-gc-1', 'gift-ch-1'],
};

let listingSeq = 10;
let offerSeq = 10;
let auctionSeq = 10;
let swapSeq = 10;

function setState(next: DemoGiftsState) {
  state = next;
  emit();
  scheduleDemoPersist();
}

export interface DemoGiftsPersistBlob {
  state: DemoGiftsState;
  listingSeq: number;
  offerSeq: number;
  auctionSeq: number;
}

export function getDemoGiftsPersistBlob(): DemoGiftsPersistBlob {
  return { state, listingSeq, offerSeq, auctionSeq };
}

export function hydrateDemoGiftsPersistBlob(blob: DemoGiftsPersistBlob) {
  const next = blob?.state;
  if (
    !next ||
    !Array.isArray(next.gifts) ||
    !Array.isArray(next.listings) ||
    !Array.isArray(next.offers) ||
    !Array.isArray(next.swaps) ||
    !Array.isArray(next.auctions) ||
    !Array.isArray(next.favoriteGiftIds)
  ) {
    return;
  }
  state = {
    gifts: next.gifts,
    listings: next.listings,
    offers: next.offers,
    swaps: next.swaps,
    auctions: next.auctions,
    filters: next.filters ?? { ...DEFAULT_GIFT_FILTERS },
    favoriteGiftIds: next.favoriteGiftIds,
  };
  if (Number.isInteger(blob.listingSeq) && blob.listingSeq >= 10) listingSeq = blob.listingSeq;
  if (Number.isInteger(blob.offerSeq) && blob.offerSeq >= 10) offerSeq = blob.offerSeq;
  if (Number.isInteger(blob.auctionSeq) && blob.auctionSeq >= 10) auctionSeq = blob.auctionSeq;
  emit();
}

function nextListingId() {
  listingSeq += 1;
  return `lst-${listingSeq}`;
}

function nextOfferId() {
  offerSeq += 1;
  return `off-${offerSeq}`;
}

function nextAuctionId() {
  auctionSeq += 1;
  return `auc-${auctionSeq}`;
}

function assertIntegerNanotons(value: number, label: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer nanotons`);
  }
}

export function getDemoGiftsSnapshot(): DemoGiftsState {
  return state;
}

export function subscribeDemoGifts(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDemoGifts(): DemoGiftsState {
  return useSyncExternalStore(subscribeDemoGifts, getDemoGiftsSnapshot, getDemoGiftsSnapshot);
}

export function getGiftById(
  giftId: string,
  snapshot: DemoGiftsState = state,
): DemoGift | undefined {
  return snapshot.gifts.find((g) => g.id === giftId);
}

export function getListingById(
  listingId: string,
  snapshot: DemoGiftsState = state,
): DemoListing | undefined {
  return snapshot.listings.find((l) => l.id === listingId);
}

export function getActiveListingForGift(
  giftId: string,
  snapshot: DemoGiftsState = state,
): DemoListing | undefined {
  return snapshot.listings.find((l) => l.giftId === giftId && l.status === 'active');
}

export function getAuctionById(
  auctionId: string,
  snapshot: DemoGiftsState = state,
): DemoAuction | undefined {
  return snapshot.auctions.find((a) => a.id === auctionId);
}

export function getMyInventory(snapshot: DemoGiftsState = state): DemoGift[] {
  return snapshot.gifts.filter((g) => g.ownerId === DEMO_ME_USER_ID);
}

export function getMyListings(
  snapshot: DemoGiftsState = state,
  status: ListingStatus | 'all' = 'all',
): DemoListing[] {
  const mine = snapshot.listings.filter((l) => l.sellerId === DEMO_ME_USER_ID);
  if (status === 'all') return mine;
  return mine.filter((l) => l.status === status);
}

export function setGiftFilters(patch: Partial<GiftFilters>) {
  setState({
    ...state,
    filters: { ...state.filters, ...patch },
  });
}

export function resetGiftFilters() {
  setState({
    ...state,
    filters: { ...DEFAULT_GIFT_FILTERS },
  });
}

export function toggleFavoriteGift(giftId: string) {
  const has = state.favoriteGiftIds.includes(giftId);
  setState({
    ...state,
    favoriteGiftIds: has
      ? state.favoriteGiftIds.filter((id) => id !== giftId)
      : [...state.favoriteGiftIds, giftId],
  });
}

function matchesQuickTag(gift: DemoGift, tag: GiftQuickTag): boolean {
  if (tag === 'all') return true;
  if (tag === 'collectible') return gift.collectible;
  if (tag === 'rare') return gift.rarity === 'rare' || gift.rarity === 'epic' || gift.rarity === 'legendary';
  if (tag === 'limited') return gift.limited;
  return true;
}

/**
 * Каталог фиксированных продаж: active listings + фильтры.
 * Каждый лот — один unique gift (не xN).
 */
export function listCatalogListings(
  snapshot: DemoGiftsState = state,
): Array<{ listing: DemoListing; gift: DemoGift }> {
  const { filters } = snapshot;
  const rows: Array<{ listing: DemoListing; gift: DemoGift }> = [];

  for (const listing of snapshot.listings) {
    if (listing.status !== 'active') continue;
    const gift = snapshot.gifts.find((g) => g.id === listing.giftId);
    if (!gift) continue;

    if (filters.inStockOnly && gift.status !== 'LISTED') continue;
    if (filters.collectibleOnly && !gift.collectible) continue;
    if (filters.rarity !== 'all' && gift.rarity !== filters.rarity) continue;
    if (!matchesQuickTag(gift, filters.quickTag)) continue;
    if (listing.priceNanotons < filters.minPriceNanotons) continue;
    if (listing.priceNanotons > filters.maxPriceNanotons) continue;

    const q = filters.search.trim().toLowerCase();
    if (q) {
      const hay = `${gift.name} ${gift.telegramUniqueId} ${gift.slug}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    rows.push({ listing, gift });
  }

  rows.sort((a, b) => {
    switch (filters.sort) {
      case 'price_asc':
        return a.listing.priceNanotons - b.listing.priceNanotons;
      case 'price_desc':
        return b.listing.priceNanotons - a.listing.priceNanotons;
      case 'newest':
        return b.listing.createdAt.localeCompare(a.listing.createdAt);
      case 'popularity':
      default:
        return b.listing.views + b.listing.favorites * 3 - (a.listing.views + a.listing.favorites * 3);
    }
  });

  return rows;
}

/**
 * Покупка лота: списание available, смена владельца, listing sold.
 * Комиссия маркетплейса не удерживается (TBD).
 */
export function demoBuyListing(
  listingId: string,
): DemoGiftsResult<{ gift: DemoGift; listing: DemoListing }> {
  const listing = state.listings.find((l) => l.id === listingId);
  if (!listing || listing.status !== 'active') return { ok: false, error: 'NOT_FOUND' };
  if (listing.sellerId === DEMO_ME_USER_ID) return { ok: false, error: 'SELF_TRADE' };

  const gift = state.gifts.find((g) => g.id === listing.giftId);
  if (!gift) return { ok: false, error: 'NOT_FOUND' };
  if (gift.status !== 'LISTED') return { ok: false, error: 'ITEM_LOCKED' };

  const wallet = getDemoWalletSnapshot();
  if (wallet.availableNanotons < listing.priceNanotons) {
    return { ok: false, error: 'INSUFFICIENT_FUNDS' };
  }

  const spend = demoMarketplaceSpend(
    listing.priceNanotons,
    `Покупка подарка · ${gift.telegramUniqueId}`,
  );
  if (!spend.ok) {
    return {
      ok: false,
      error: spend.error === 'INSUFFICIENT_FUNDS' ? 'INSUFFICIENT_FUNDS' : 'INVALID_STATE',
    };
  }

  const updatedGift: DemoGift = {
    ...gift,
    ownerId: DEMO_ME_USER_ID,
    status: 'ACTIVE',
  };
  const updatedListing: DemoListing = {
    ...listing,
    status: 'sold',
  };

  const offers = state.offers.map((offer) => {
    if (offer.listingId !== listing.id || offer.status !== 'pending') return offer;
    if (offer.fromUserId === DEMO_ME_USER_ID) {
      demoUnlockFunds(offer.amountNanotons, 'Предложение · лот куплен');
    }
    return { ...offer, status: 'expired' as const };
  });

  setState({
    ...state,
    gifts: state.gifts.map((g) => (g.id === gift.id ? updatedGift : g)),
    listings: state.listings.map((l) => (l.id === listing.id ? updatedListing : l)),
    offers,
  });

  pushDemoNotification({
    id: `n-gift-buy-${listing.id}`,
    kind: 'gift',
    title: 'Подарок куплен',
    preview: `${gift.name} · ${gift.telegramUniqueId} · ${formatTonLabel(listing.priceNanotons)}`,
    body: `Подарок «${gift.name}» (${gift.telegramUniqueId}) перешёл в ваш инвентарь. Списано ${formatTonLabel(listing.priceNanotons)}. Уникальный экземпляр учитывается отдельно и не склеивается с одинаковыми предметами.`,
    deepLink: { type: 'gifts' },
    metaLabel: formatTonLabel(-listing.priceNanotons, { withSign: true }),
  });

  return { ok: true, data: { gift: updatedGift, listing: updatedListing } };
}

/**
 * Выставить Gift из инвентаря на фиксированную продажу.
 */
export function demoCreateListing(
  giftId: string,
  priceNanotons: number,
): DemoGiftsResult<DemoListing> {
  assertIntegerNanotons(priceNanotons, 'priceNanotons');
  if (priceNanotons <= 0) return { ok: false, error: 'INVALID_STATE' };

  const gift = state.gifts.find((g) => g.id === giftId);
  if (!gift) return { ok: false, error: 'NOT_FOUND' };
  if (gift.ownerId !== DEMO_ME_USER_ID) return { ok: false, error: 'NOT_OWNER' };
  if (gift.status !== 'ACTIVE') return { ok: false, error: 'ITEM_LOCKED' };

  const listing: DemoListing = {
    id: nextListingId(),
    giftId,
    sellerId: DEMO_ME_USER_ID,
    sellerName: 'Вы',
    priceNanotons,
    status: 'active',
    views: 0,
    favorites: 0,
    createdAt: new Date().toISOString(),
  };

  setState({
    ...state,
    gifts: state.gifts.map((g) =>
      g.id === giftId ? { ...g, status: 'LISTED' as const } : g,
    ),
    listings: [listing, ...state.listings],
  });

  pushDemoNotification({
    id: `n-gift-list-${listing.id}`,
    kind: 'gift',
    title: 'Подарок выставлен на продажу',
    preview: `${gift.name} · ${gift.telegramUniqueId} · ${formatTonLabel(priceNanotons)}`,
    body: `Лот «${gift.name}» (${gift.telegramUniqueId}) опубликован по фиксированной цене ${formatTonLabel(priceNanotons)}. Пока лот активен, экземпляр заблокирован для других сделок.`,
    deepLink: { type: 'gifts' },
    metaLabel: formatTonLabel(priceNanotons),
  });

  return { ok: true, data: listing };
}

/** Снять своё объявление (pending-офферы по лоту истекают, резерв покупателя возвращается). */
export function demoCancelListing(listingId: string): DemoGiftsResult<DemoListing> {
  const listing = state.listings.find((l) => l.id === listingId);
  if (!listing) return { ok: false, error: 'NOT_FOUND' };
  if (listing.sellerId !== DEMO_ME_USER_ID) return { ok: false, error: 'NOT_OWNER' };
  if (listing.status !== 'active') return { ok: false, error: 'INVALID_STATE' };

  const updated: DemoListing = { ...listing, status: 'cancelled' };
  const offers = state.offers.map((offer) => {
    if (offer.listingId !== listingId || offer.status !== 'pending') return offer;
    if (offer.fromUserId === DEMO_ME_USER_ID) {
      demoUnlockFunds(offer.amountNanotons, 'Предложение · лот снят');
    }
    return { ...offer, status: 'expired' as const };
  });

  setState({
    ...state,
    listings: state.listings.map((l) => (l.id === listingId ? updated : l)),
    gifts: state.gifts.map((g) =>
      g.id === listing.giftId ? { ...g, status: 'ACTIVE' as const } : g,
    ),
    offers,
  });
  const gift = state.gifts.find((g) => g.id === listing.giftId);
  pushDemoNotification({
    id: `n-gift-unlist-${listing.id}`,
    kind: 'gift',
    title: 'Лот снят с продажи',
    preview: gift
      ? `${gift.name} · ${gift.telegramUniqueId} снова в инвентаре`
      : 'Подарок снова доступен в инвентаре',
    body: gift
      ? `Объявление «${gift.name}» (${gift.telegramUniqueId}) снято. Экземпляр снова активен. Ожидавшие предложения закрыты, резервы возвращены.`
      : 'Объявление снято. Подарок снова доступен в инвентаре.',
    deepLink: { type: 'gifts' },
  });
  return { ok: true, data: updated };
}

/** Сделать оффер по чужому лоту (резерв TON). */
export function demoCreateOffer(
  listingId: string,
  amountNanotons: number,
): DemoGiftsResult<DemoOffer> {
  assertIntegerNanotons(amountNanotons, 'amountNanotons');
  if (amountNanotons <= 0) return { ok: false, error: 'INVALID_STATE' };
  const listing = state.listings.find((l) => l.id === listingId && l.status === 'active');
  if (!listing) return { ok: false, error: 'NOT_FOUND' };
  if (listing.sellerId === DEMO_ME_USER_ID) return { ok: false, error: 'SELF_TRADE' };

  if (!demoLockFunds(amountNanotons, 'Предложение · маркетплейс')) {
    return { ok: false, error: 'INSUFFICIENT_FUNDS' };
  }

  const offer: DemoOffer = {
    id: nextOfferId(),
    listingId,
    fromUserId: DEMO_ME_USER_ID,
    fromDisplayName: 'Вы',
    amountNanotons,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  setState({
    ...state,
    offers: [offer, ...state.offers],
  });

  pushDemoNotification({
    id: `n-gift-offer-${offer.id}`,
    kind: 'gift',
    title: 'Предложение отправлено',
    preview: `${formatTonLabel(amountNanotons)} зарезервированы до ответа продавца`,
    body: `Предложение ${formatTonLabel(amountNanotons)} отправлено. Сумма в резерве до принятия, отклонения или снятия лота.`,
    deepLink: { type: 'gifts' },
    metaLabel: formatTonLabel(amountNanotons),
  });

  return { ok: true, data: offer };
}

/** Принять входящий оффер (демо: вы — продавец своего лота). */
export function demoAcceptOffer(offerId: string): DemoGiftsResult<{ offer: DemoOffer }> {
  const offer = state.offers.find((o) => o.id === offerId);
  if (!offer || offer.status !== 'pending') return { ok: false, error: 'NOT_FOUND' };

  const listing = state.listings.find((l) => l.id === offer.listingId);
  if (!listing || listing.sellerId !== DEMO_ME_USER_ID || listing.status !== 'active') {
    return { ok: false, error: 'INVALID_STATE' };
  }

  const gift = state.gifts.find((g) => g.id === listing.giftId);
  if (!gift) return { ok: false, error: 'NOT_FOUND' };

  const updatedOffer: DemoOffer = { ...offer, status: 'accepted' };
  const updatedListing: DemoListing = { ...listing, status: 'sold' };

  // Демо: покупатель NPC — gift уходит NPC, вам кредит цены оффера.
  // Свои pending-офферы по этому лоту не ожидаются (SELF_TRADE), но чужие истекают.
  const offers = state.offers.map((o) => {
    if (o.id === offerId) return updatedOffer;
    if (o.listingId === listing.id && o.status === 'pending') {
      if (o.fromUserId === DEMO_ME_USER_ID) {
        demoUnlockFunds(o.amountNanotons, 'Предложение · лот продан');
      }
      return { ...o, status: 'expired' as const };
    }
    return o;
  });

  demoCreditAvailable(offer.amountNanotons, `Предложение принято · ${gift.telegramUniqueId}`);

  setState({
    ...state,
    offers,
    listings: state.listings.map((l) => (l.id === listing.id ? updatedListing : l)),
    gifts: state.gifts.map((g) =>
      g.id === gift.id
        ? { ...g, ownerId: offer.fromUserId, status: 'ACTIVE' as const }
        : g,
    ),
  });

  pushDemoNotification({
    id: `n-gift-offer-sold-${offer.id}`,
    kind: 'gift',
    title: 'Предложение принято',
    preview: `${gift.name} · ${gift.telegramUniqueId} · +${formatTonLabel(offer.amountNanotons)}`,
    body: `Вы приняли предложение ${offer.fromDisplayName} на «${gift.name}» (${gift.telegramUniqueId}). ${formatTonLabel(offer.amountNanotons)} зачислены на доступный баланс.`,
    deepLink: { type: 'gifts' },
    metaLabel: formatTonLabel(offer.amountNanotons, { withSign: true }),
  });

  return { ok: true, data: { offer: updatedOffer } };
}

export function demoDeclineOffer(offerId: string): DemoGiftsResult<DemoOffer> {
  const offer = state.offers.find((o) => o.id === offerId);
  if (!offer || offer.status !== 'pending') return { ok: false, error: 'NOT_FOUND' };

  if (offer.fromUserId === DEMO_ME_USER_ID) {
    demoUnlockFunds(offer.amountNanotons, 'Предложение отклонено · возврат');
  }

  const updated: DemoOffer = { ...offer, status: 'declined' };
  setState({
    ...state,
    offers: state.offers.map((o) => (o.id === offerId ? updated : o)),
  });
  if (offer.fromUserId === DEMO_ME_USER_ID) {
    pushDemoNotification({
      id: `n-gift-offer-declined-${offer.id}`,
      kind: 'gift',
      title: 'Предложение отклонено',
      preview: `${formatTonLabel(offer.amountNanotons)} возвращены из резерва`,
      body: `Предложение отклонено. Резерв ${formatTonLabel(offer.amountNanotons)} возвращён на доступный баланс.`,
      deepLink: { type: 'gifts' },
      metaLabel: 'Возврат',
    });
  } else {
    pushDemoNotification({
      id: `n-gift-offer-declined-${offer.id}`,
      kind: 'gift',
      title: 'Входящее предложение отклонено',
      preview: `${offer.fromDisplayName} · ${formatTonLabel(offer.amountNanotons)}`,
      body: `Вы отклонили предложение ${offer.fromDisplayName} на ${formatTonLabel(offer.amountNanotons)}. Лот остаётся активным.`,
      deepLink: { type: 'gifts' },
    });
  }

  return { ok: true, data: updated };
}

export function demoCreateSwap(
  offeredGiftId: string,
  requestedGiftId: string,
): DemoGiftsResult<DemoSwap> {
  const offered = state.gifts.find((g) => g.id === offeredGiftId);
  const requested = state.gifts.find((g) => g.id === requestedGiftId);
  if (!offered || !requested) return { ok: false, error: 'NOT_FOUND' };
  if (offered.ownerId !== DEMO_ME_USER_ID) return { ok: false, error: 'NOT_OWNER' };
  if (requested.ownerId === DEMO_ME_USER_ID) return { ok: false, error: 'SELF_TRADE' };
  if (offered.status !== 'ACTIVE' || requested.status !== 'ACTIVE') {
    return { ok: false, error: 'ITEM_LOCKED' };
  }

  swapSeq += 1;
  const swap: DemoSwap = {
    id: `swap-${swapSeq}`,
    fromUserId: DEMO_ME_USER_ID,
    toUserId: requested.ownerId,
    fromDisplayName: 'Вы',
    offeredGiftId,
    requestedGiftId,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
  setState({
    ...state,
    swaps: [swap, ...state.swaps],
    gifts: state.gifts.map((g) =>
      g.id === offeredGiftId || g.id === requestedGiftId ? { ...g, status: 'SWAP' as const } : g,
    ),
  });
  return { ok: true, data: swap };
}

/** Подтвердить обмен: атомарная смена владельцев двух Gift. */
export function demoAcceptSwap(swapId: string): DemoGiftsResult<DemoSwap> {
  const swap = state.swaps.find((s) => s.id === swapId);
  if (!swap || swap.status !== 'pending') return { ok: false, error: 'NOT_FOUND' };

  const offered = state.gifts.find((g) => g.id === swap.offeredGiftId);
  const requested = state.gifts.find((g) => g.id === swap.requestedGiftId);
  if (!offered || !requested) return { ok: false, error: 'NOT_FOUND' };
  if (requested.ownerId !== DEMO_ME_USER_ID) return { ok: false, error: 'NOT_OWNER' };
  if (requested.status !== 'ACTIVE' && requested.status !== 'SWAP') {
    return { ok: false, error: 'ITEM_LOCKED' };
  }

  const updated: DemoSwap = { ...swap, status: 'accepted' };
  setState({
    ...state,
    swaps: state.swaps.map((s) => (s.id === swapId ? updated : s)),
    gifts: state.gifts.map((g) => {
      if (g.id === offered.id) {
        return { ...g, ownerId: DEMO_ME_USER_ID, status: 'ACTIVE' as const };
      }
      if (g.id === requested.id) {
        return { ...g, ownerId: swap.fromUserId, status: 'ACTIVE' as const };
      }
      return g;
    }),
  });

  pushDemoNotification({
    id: `n-gift-swap-${swap.id}`,
    kind: 'gift',
    title: 'Обмен выполнен',
    preview: `${offered.name} · ${offered.telegramUniqueId} получен`,
    body: `Обмен завершён. Вы получили «${offered.name}» (${offered.telegramUniqueId}) и отдали «${requested.name}» (${requested.telegramUniqueId}). Каждый экземпляр учтён по уникальному ID.`,
    deepLink: { type: 'gifts' },
  });

  return { ok: true, data: updated };
}

export function demoDeclineSwap(swapId: string): DemoGiftsResult<DemoSwap> {
  const swap = state.swaps.find((s) => s.id === swapId);
  if (!swap || swap.status !== 'pending') return { ok: false, error: 'NOT_FOUND' };

  const updated: DemoSwap = { ...swap, status: 'declined' };
  setState({
    ...state,
    swaps: state.swaps.map((s) => (s.id === swapId ? updated : s)),
    gifts: state.gifts.map((g) =>
      g.id === swap.offeredGiftId || g.id === swap.requestedGiftId
        ? { ...g, status: 'ACTIVE' as const }
        : g,
    ),
  });
  const offered = state.gifts.find((g) => g.id === swap.offeredGiftId);
  pushDemoNotification({
    id: `n-gift-swap-declined-${swap.id}`,
    kind: 'gift',
    title: 'Обмен отклонён',
    preview: offered
      ? `${offered.name} · ${offered.telegramUniqueId} · сделка не состоялась`
      : 'Обмен не состоялся',
    body: offered
      ? `Вы отклонили обмен. «${offered.name}» (${offered.telegramUniqueId}) остаётся у отправителя, ваш экземпляр не менял владельца.`
      : 'Обмен отклонён, экземпляры остались у текущих владельцев.',
    deepLink: { type: 'gifts' },
  });
  return { ok: true, data: updated };
}

/**
 * Ставка на аукцион: резерв новой ставки, освобождение предыдущей своей.
 */
export function demoPlaceAuctionBid(
  auctionId: string,
  amountNanotons: number,
): DemoGiftsResult<DemoAuction> {
  assertIntegerNanotons(amountNanotons, 'amountNanotons');
  const auction = state.auctions.find((a) => a.id === auctionId);
  if (!auction || auction.status !== 'active') return { ok: false, error: 'NOT_FOUND' };
  if (auction.sellerId === DEMO_ME_USER_ID) return { ok: false, error: 'SELF_TRADE' };

  // Без лидера допускается стартовая цена; иначе — текущая + шаг.
  const minBid =
    auction.highestBidderId == null
      ? auction.currentBidNanotons
      : auction.currentBidNanotons + auction.minStepNanotons;
  if (amountNanotons < minBid) return { ok: false, error: 'BID_TOO_LOW' };

  if (auction.myBidNanotons != null && auction.myBidNanotons > 0) {
    demoUnlockFunds(auction.myBidNanotons, 'Аукцион · перебита своя ставка');
  }

  if (!demoLockFunds(amountNanotons, 'Аукцион · ставка')) {
    // Восстановить предыдущую, если была
    if (auction.myBidNanotons != null && auction.myBidNanotons > 0) {
      demoLockFunds(auction.myBidNanotons, 'Аукцион · возврат ставки');
    }
    return { ok: false, error: 'INSUFFICIENT_FUNDS' };
  }

  const updated: DemoAuction = {
    ...auction,
    currentBidNanotons: amountNanotons,
    highestBidderId: DEMO_ME_USER_ID,
    highestBidderName: 'Вы',
    myBidNanotons: amountNanotons,
  };

  setState({
    ...state,
    auctions: state.auctions.map((a) => (a.id === auctionId ? updated : a)),
  });

  pushDemoNotification({
    id: `n-gift-bid-${auctionId}-${amountNanotons}`,
    kind: 'gift',
    title: 'Ставка на аукцион принята',
    preview: `${formatTonLabel(amountNanotons)} в резерве · вы лидер`,
    body: `Ваша ставка ${formatTonLabel(amountNanotons)} принята и удерживается в резерве, пока её не перебьют или аукцион не завершится.`,
    deepLink: { type: 'gifts' },
    metaLabel: formatTonLabel(amountNanotons),
  });

  return { ok: true, data: updated };
}

/** Выставить свой Gift на аукцион. */
export function demoCreateAuction(
  giftId: string,
  startBidNanotons: number,
  durationHours = 24,
): DemoGiftsResult<DemoAuction> {
  assertIntegerNanotons(startBidNanotons, 'startBidNanotons');
  const gift = state.gifts.find((g) => g.id === giftId);
  if (!gift) return { ok: false, error: 'NOT_FOUND' };
  if (gift.ownerId !== DEMO_ME_USER_ID) return { ok: false, error: 'NOT_OWNER' };
  if (gift.status !== 'ACTIVE') return { ok: false, error: 'ITEM_LOCKED' };

  const auction: DemoAuction = {
    id: nextAuctionId(),
    giftId,
    sellerId: DEMO_ME_USER_ID,
    sellerName: 'Вы',
    currentBidNanotons: startBidNanotons,
    minStepNanotons: demoTonLiteralToNanotons('1.00'),
    endsAt: new Date(Date.now() + durationHours * 3600_000).toISOString(),
    status: 'active',
    highestBidderId: null,
    highestBidderName: null,
    myBidNanotons: null,
    views: 0,
    favorites: 0,
  };

  setState({
    ...state,
    gifts: state.gifts.map((g) =>
      g.id === giftId ? { ...g, status: 'AUCTION' as const } : g,
    ),
    auctions: [auction, ...state.auctions],
  });

  pushDemoNotification({
    id: `n-gift-auction-${auction.id}`,
    kind: 'gift',
    title: 'Подарок выставлен на аукцион',
    preview: `${gift.name} · ${gift.telegramUniqueId} · старт ${formatTonLabel(startBidNanotons)}`,
    body: `Аукцион «${gift.name}» (${gift.telegramUniqueId}) открыт со стартовой ценой ${formatTonLabel(startBidNanotons)}. Экземпляр заблокирован до завершения торгов.`,
    deepLink: { type: 'gifts' },
    metaLabel: formatTonLabel(startBidNanotons),
  });

  return { ok: true, data: auction };
}

export function formatAuctionCountdown(endsAt: string, nowMs = Date.now()): string {
  const diff = Math.max(0, new Date(endsAt).getTime() - nowMs);
  const h = Math.floor(diff / 3600_000);
  const m = Math.floor((diff % 3600_000) / 60_000);
  const s = Math.floor((diff % 60_000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function resetDemoGifts() {
  listingSeq = 10;
  offerSeq = 10;
  auctionSeq = 10;
  setState({
    gifts: createSeedGifts(),
    listings: createSeedListings(),
    offers: createSeedOffers(),
    swaps: createSeedSwaps(),
    auctions: createSeedAuctions(),
    filters: { ...DEFAULT_GIFT_FILTERS },
    favoriteGiftIds: ['gift-gc-1', 'gift-ch-1'],
  });
}

export function demoBumpListingViews(listingId: string) {
  const listing = state.listings.find((l) => l.id === listingId);
  if (!listing) return;
  setState({
    ...state,
    listings: state.listings.map((l) =>
      l.id === listingId ? { ...l, views: l.views + 1 } : l,
    ),
  });
}
