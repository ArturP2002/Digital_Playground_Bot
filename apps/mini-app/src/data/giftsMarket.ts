/**
 * Фасад Gift Marketplace: demo без сессии, сервер после Telegram-входа.
 */

import { useSyncExternalStore } from 'react';
import {
  acceptGiftOffer,
  acceptGiftSwap,
  ApiRequestError,
  bidGiftAuction,
  buyGiftListing,
  cancelGiftDeposit,
  cancelGiftListing,
  cancelGiftWithdrawal,
  createGiftAuction,
  createGiftDeposit,
  createGiftListing,
  createGiftOffer,
  createGiftSwap,
  declineGiftOffer,
  declineGiftSwap,
  fetchGiftWithdrawals,
  fetchGiftsMarket,
  getStoredSessionToken,
  withdrawGift,
  type LiveGiftsMarket,
} from '../lib/api';
import { nanotonsFromApi } from '../lib/tonPayload';
import {
  DEFAULT_GIFT_FILTERS,
  DEMO_ME_USER_ID,
  demoAcceptOffer,
  demoAcceptSwap,
  demoBuyListing,
  demoCancelListing,
  demoCreateAuction,
  demoCreateListing,
  demoCreateOffer,
  demoCreateSwap,
  demoDeclineOffer,
  demoDeclineSwap,
  demoPlaceAuctionBid,
  getDemoGiftsSnapshot,
  setGiftFilters as demoSetGiftFilters,
  resetGiftFilters as demoResetGiftFilters,
  subscribeDemoGifts,
  toggleFavoriteGift as demoToggleFavorite,
  type DemoAuction,
  type DemoGift,
  type DemoGiftsErrorCode,
  type DemoGiftsResult,
  type DemoGiftsState,
  type DemoListing,
  type DemoOffer,
  type DemoSwap,
  type GiftCustodyStatus,
  type GiftRarity,
} from './demoGifts';

export {
  DEFAULT_GIFT_FILTERS,
  DEMO_ME_USER_ID,
  formatAuctionCountdown,
  getActiveListingForGift,
  getAuctionById,
  getGiftById,
  getListingById,
  getMyInventory,
  getMyListings,
  giftErrorMessage,
  GIFT_CUSTODY_STATUS_LABELS,
  listCatalogListings,
  MARKETPLACE_FEE_LABEL,
  RARITY_COLORS,
  RARITY_LABELS,
  type DemoAuction,
  type DemoGift,
  type DemoGiftsErrorCode,
  type DemoGiftsResult,
  type DemoGiftsState,
  type DemoListing,
  type DemoOffer,
  type DemoSwap,
  type GiftCustodyStatus,
  type GiftFilters,
  type GiftQuickTag,
  type GiftRarity,
  type GiftSort,
  type ListingStatus,
} from './demoGifts';

type Listener = () => void;

const listeners = new Set<Listener>();
let live = Boolean(getStoredSessionToken());
let liveState: DemoGiftsState = emptyLiveState();
let liveMeta: LiveGiftsMarket['custody'] | null = null;
let refreshImpl: (() => Promise<void>) | null = null;

function emptyLiveState(): DemoGiftsState {
  return {
    gifts: [],
    listings: [],
    offers: [],
    swaps: [],
    auctions: [],
    filters: { ...DEFAULT_GIFT_FILTERS },
    favoriteGiftIds: [],
  };
}

function emit() {
  listeners.forEach((listener) => listener());
}

export function isGiftsLive(): boolean {
  return live || Boolean(getStoredSessionToken());
}

export function getGiftsCustodyMeta() {
  return liveMeta;
}

export function setGiftsRefresh(fn: (() => Promise<void>) | null) {
  refreshImpl = fn;
}

export function applyLiveGiftsMarket(snapshot: LiveGiftsMarket) {
  live = true;
  liveMeta = snapshot.custody;
  const me = snapshot.me_user_id;
  const gifts: DemoGift[] = snapshot.gifts.map((gift) => mapGift(gift, me));
  const listingsSource = uniqueById([...snapshot.listings, ...snapshot.my_listings]);
  const listings: DemoListing[] = listingsSource.map((listing) => ({
    id: listing.id,
    giftId: listing.gift_id,
    sellerId: listing.seller_user_id === me ? DEMO_ME_USER_ID : listing.seller_user_id,
    sellerName: listing.seller_user_id === me ? 'Вы' : listing.seller_name,
    priceNanotons: nanotonsFromApi(listing.price_nanotons),
    status: listing.status === 'sold' ? 'sold' : listing.status === 'cancelled' ? 'cancelled' : 'active',
    views: listing.views,
    favorites: 0,
    createdAt: listing.created_at,
  }));
  const offers: DemoOffer[] = snapshot.offers.map((offer) => ({
    id: offer.id,
    listingId: offer.listing_id,
    fromUserId: offer.from_user_id === me ? DEMO_ME_USER_ID : offer.from_user_id,
    fromDisplayName: offer.from_user_id === me ? 'Вы' : offer.from_display_name,
    amountNanotons: nanotonsFromApi(offer.amount_nanotons),
    status:
      offer.status === 'accepted' || offer.status === 'declined' || offer.status === 'expired'
        ? offer.status
        : 'pending',
    createdAt: offer.created_at,
  }));
  const swaps: DemoSwap[] = snapshot.swaps.map((swap) => ({
    id: swap.id,
    fromUserId: swap.from_user_id === me ? DEMO_ME_USER_ID : swap.from_user_id,
    toUserId: swap.to_user_id === me ? DEMO_ME_USER_ID : swap.to_user_id,
    fromDisplayName: swap.from_user_id === me ? 'Вы' : swap.from_display_name,
    offeredGiftId: swap.offered_gift_id,
    requestedGiftId: swap.requested_gift_id,
    status: swap.status === 'accepted' || swap.status === 'declined' ? swap.status : 'pending',
    createdAt: swap.created_at,
  }));
  const auctions: DemoAuction[] = snapshot.auctions.map((auction) => ({
    id: auction.id,
    giftId: auction.gift_id,
    sellerId: auction.seller_user_id === me ? DEMO_ME_USER_ID : auction.seller_user_id,
    sellerName: auction.seller_user_id === me ? 'Вы' : auction.seller_name,
    currentBidNanotons: nanotonsFromApi(auction.current_bid_nanotons),
    minStepNanotons: nanotonsFromApi(auction.min_step_nanotons),
    endsAt: auction.ends_at,
    status: auction.status === 'ended' || auction.status === 'cancelled' ? auction.status : 'active',
    highestBidderId:
      auction.highest_bidder_id == null
        ? null
        : auction.highest_bidder_id === me
          ? DEMO_ME_USER_ID
          : auction.highest_bidder_id,
    highestBidderName:
      auction.highest_bidder_id === me ? 'Вы' : auction.highest_bidder_name,
    myBidNanotons: auction.my_bid_nanotons ? nanotonsFromApi(auction.my_bid_nanotons) : null,
    views: 0,
    favorites: 0,
  }));
  liveState = {
    ...liveState,
    gifts,
    listings,
    offers,
    swaps,
    auctions,
  };
  emit();
}

export function subscribeGiftsMarket(listener: Listener): () => void {
  listeners.add(listener);
  const unsubDemo = subscribeDemoGifts(listener);
  return () => {
    listeners.delete(listener);
    unsubDemo();
  };
}

export function getGiftsMarketSnapshot(): DemoGiftsState {
  return isGiftsLive() ? liveState : getDemoGiftsSnapshot();
}

export function useGiftsMarket(): DemoGiftsState {
  return useSyncExternalStore(subscribeGiftsMarket, getGiftsMarketSnapshot, getGiftsMarketSnapshot);
}

export function setGiftFilters(patch: Partial<DemoGiftsState['filters']>) {
  if (!isGiftsLive()) {
    demoSetGiftFilters(patch);
    return;
  }
  liveState = { ...liveState, filters: { ...liveState.filters, ...patch } };
  emit();
}

export function resetGiftFilters() {
  if (!isGiftsLive()) {
    demoResetGiftFilters();
    return;
  }
  liveState = { ...liveState, filters: { ...DEFAULT_GIFT_FILTERS } };
  emit();
}

export function toggleFavoriteGift(giftId: string) {
  if (!isGiftsLive()) {
    demoToggleFavorite(giftId);
    return;
  }
  const has = liveState.favoriteGiftIds.includes(giftId);
  liveState = {
    ...liveState,
    favoriteGiftIds: has
      ? liveState.favoriteGiftIds.filter((id) => id !== giftId)
      : [...liveState.favoriteGiftIds, giftId],
  };
  emit();
}

export async function marketBuyListing(
  listingId: string,
): Promise<DemoGiftsResult<{ listing: DemoListing }>> {
  if (!isGiftsLive()) return demoBuyListing(listingId);
  return runLive(async () => {
    await buyGiftListing(listingId);
    return { listing: liveState.listings.find((item) => item.id === listingId)! };
  });
}

export async function marketCreateListing(
  giftId: string,
  priceNanotons: number,
): Promise<DemoGiftsResult<DemoListing>> {
  if (!isGiftsLive()) return demoCreateListing(giftId, priceNanotons);
  return runLive(async () => {
    const listing = await createGiftListing(giftId, String(priceNanotons));
    return {
      id: listing.id,
      giftId: listing.gift_id,
      sellerId: DEMO_ME_USER_ID,
      sellerName: 'Вы',
      priceNanotons,
      status: 'active' as const,
      views: 0,
      favorites: 0,
      createdAt: listing.created_at,
    };
  });
}

export async function marketCancelListing(listingId: string): Promise<DemoGiftsResult<DemoListing>> {
  if (!isGiftsLive()) return demoCancelListing(listingId);
  return runLive(async () => {
    await cancelGiftListing(listingId);
    return liveState.listings.find((item) => item.id === listingId)!;
  });
}

export async function marketCreateOffer(
  listingId: string,
  amountNanotons: number,
): Promise<DemoGiftsResult<DemoOffer>> {
  if (!isGiftsLive()) return demoCreateOffer(listingId, amountNanotons);
  return runLive(async () => {
    const offer = await createGiftOffer(listingId, String(amountNanotons));
    return {
      id: offer.id,
      listingId,
      fromUserId: DEMO_ME_USER_ID,
      fromDisplayName: 'Вы',
      amountNanotons,
      status: 'pending' as const,
      createdAt: offer.created_at,
    };
  });
}

export async function marketAcceptOffer(offerId: string): Promise<DemoGiftsResult<{ offer: DemoOffer }>> {
  if (!isGiftsLive()) return demoAcceptOffer(offerId);
  return runLive(async () => {
    await acceptGiftOffer(offerId);
    return { offer: liveState.offers.find((item) => item.id === offerId)! };
  });
}

export async function marketDeclineOffer(offerId: string): Promise<DemoGiftsResult<DemoOffer>> {
  if (!isGiftsLive()) return demoDeclineOffer(offerId);
  return runLive(async () => {
    await declineGiftOffer(offerId);
    return liveState.offers.find((item) => item.id === offerId)!;
  });
}

export async function marketCreateSwap(
  offeredGiftId: string,
  requestedGiftId: string,
): Promise<DemoGiftsResult<DemoSwap>> {
  if (!isGiftsLive()) return demoCreateSwap(offeredGiftId, requestedGiftId);
  return runLive(async () => {
    const swap = await createGiftSwap(offeredGiftId, requestedGiftId);
    return {
      id: swap.id,
      fromUserId: DEMO_ME_USER_ID,
      toUserId: swap.to_user_id,
      fromDisplayName: 'Вы',
      offeredGiftId: swap.offered_gift_id,
      requestedGiftId: swap.requested_gift_id,
      status: 'pending' as const,
      createdAt: swap.created_at,
    };
  });
}

export async function marketAcceptSwap(swapId: string): Promise<DemoGiftsResult<DemoSwap>> {
  if (!isGiftsLive()) return demoAcceptSwap(swapId);
  return runLive(async () => {
    await acceptGiftSwap(swapId);
    return liveState.swaps.find((item) => item.id === swapId)!;
  });
}

export async function marketDeclineSwap(swapId: string): Promise<DemoGiftsResult<DemoSwap>> {
  if (!isGiftsLive()) return demoDeclineSwap(swapId);
  return runLive(async () => {
    await declineGiftSwap(swapId);
    return liveState.swaps.find((item) => item.id === swapId)!;
  });
}

export async function marketPlaceAuctionBid(
  auctionId: string,
  amountNanotons: number,
): Promise<DemoGiftsResult<DemoAuction>> {
  if (!isGiftsLive()) return demoPlaceAuctionBid(auctionId, amountNanotons);
  return runLive(async () => {
    await bidGiftAuction(auctionId, String(amountNanotons));
    return liveState.auctions.find((item) => item.id === auctionId)!;
  });
}

export async function marketCreateAuction(
  giftId: string,
  startBidNanotons: number,
): Promise<DemoGiftsResult<DemoAuction>> {
  if (!isGiftsLive()) return demoCreateAuction(giftId, startBidNanotons);
  return runLive(async () => {
    const auction = await createGiftAuction(giftId, String(startBidNanotons));
    const mapped = liveState.auctions.find((item) => item.id === auction.id);
    if (mapped) return mapped;
    return {
      id: auction.id,
      giftId: auction.gift_id,
      sellerId: DEMO_ME_USER_ID,
      sellerName: 'Вы',
      currentBidNanotons: startBidNanotons,
      minStepNanotons: startBidNanotons,
      endsAt: auction.ends_at,
      status: 'active' as const,
      highestBidderId: null,
      highestBidderName: null,
      myBidNanotons: null,
      views: 0,
      favorites: 0,
    };
  });
}

export async function marketDepositGift(telegramUniqueId: string) {
  if (!isGiftsLive()) {
    return { ok: false as const, error: 'INVALID_STATE' as const };
  }
  try {
    const deposit = await createGiftDeposit(telegramUniqueId);
    await refreshImpl?.();
    return { ok: true as const, data: deposit };
  } catch (error) {
    return { ok: false as const, error: mapError(error), message: errorMessage(error) };
  }
}

export async function marketWithdrawGift(giftId: string) {
  if (!isGiftsLive()) {
    return { ok: false as const, error: 'INVALID_STATE' as const };
  }
  try {
    const withdrawal = await withdrawGift(giftId);
    await refreshImpl?.();
    return { ok: true as const, data: withdrawal };
  } catch (error) {
    return { ok: false as const, error: mapError(error), message: errorMessage(error) };
  }
}

export async function marketCancelDeposit(depositId: string) {
  if (!isGiftsLive()) {
    return { ok: false as const, error: 'INVALID_STATE' as const };
  }
  try {
    const deposit = await cancelGiftDeposit(depositId);
    await refreshImpl?.();
    return { ok: true as const, data: deposit };
  } catch (error) {
    return { ok: false as const, error: mapError(error), message: errorMessage(error) };
  }
}

export async function marketListWithdrawals() {
  if (!isGiftsLive()) return [];
  return fetchGiftWithdrawals();
}

export async function marketCancelWithdrawal(withdrawalId: string) {
  if (!isGiftsLive()) {
    return { ok: false as const, error: 'INVALID_STATE' as const };
  }
  try {
    const withdrawal = await cancelGiftWithdrawal(withdrawalId);
    await refreshImpl?.();
    return { ok: true as const, data: withdrawal };
  } catch (error) {
    return { ok: false as const, error: mapError(error), message: errorMessage(error) };
  }
}

export async function refreshLiveGiftsMarket() {
  if (!getStoredSessionToken()) {
    live = false;
    liveMeta = null;
    emit();
    return;
  }
  const snapshot = await fetchGiftsMarket();
  applyLiveGiftsMarket(snapshot);
}

async function runLive<T>(fn: () => Promise<T>): Promise<DemoGiftsResult<T>> {
  try {
    const data = await fn();
    await refreshImpl?.();
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: mapError(error), message: errorMessage(error) };
  }
}

function mapError(error: unknown): DemoGiftsErrorCode {
  if (error instanceof ApiRequestError) {
    if (error.code === 'INSUFFICIENT_FUNDS') return 'INSUFFICIENT_FUNDS';
    if (error.code === 'ITEM_LOCKED') return 'ITEM_LOCKED';
    if (error.code === 'SELF_TRADE') return 'SELF_TRADE';
    if (error.code === 'BID_TOO_LOW') return 'BID_TOO_LOW';
    if (error.code === 'FORBIDDEN') return 'NOT_OWNER';
    if (error.status === 404) return 'NOT_FOUND';
  }
  return 'INVALID_STATE';
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Операция сейчас недоступна';
}

function mapGift(gift: LiveGiftsMarket['gifts'][number], me: string): DemoGift {
  const rarity = (['common', 'rare', 'epic', 'legendary'] as GiftRarity[]).includes(
    gift.rarity as GiftRarity,
  )
    ? (gift.rarity as GiftRarity)
    : 'rare';
  return {
    id: gift.id,
    telegramUniqueId: gift.telegram_unique_id,
    slug: gift.slug,
    name: gift.title,
    rarity,
    collectible: gift.collectible,
    limited: gift.limited,
    imageSrc: gift.image_url || '/assets/splash/splash-gift.webp',
    ownerId: gift.owner_user_id === me || gift.mine ? DEMO_ME_USER_ID : gift.owner_user_id || 'custody',
    status: mapStatus(gift.custody_status),
    description: `Уникальный экземпляр ${gift.telegram_unique_id}. Одинаковые названия не объединяются.`,
    ownersCount: 1,
    rating: 0,
  };
}

function mapStatus(status: string): GiftCustodyStatus {
  const upper = status.toUpperCase();
  if (upper === 'LISTED') return 'LISTED';
  if (upper === 'AUCTION') return 'AUCTION';
  if (upper === 'SWAP') return 'SWAP';
  if (upper === 'ACTIVE') return 'ACTIVE';
  return 'LOCKED';
}

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}
