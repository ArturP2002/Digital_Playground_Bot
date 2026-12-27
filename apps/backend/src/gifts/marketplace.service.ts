import { Inject, Injectable, Optional } from '@nestjs/common';
import { and, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import {
  giftAuctions,
  giftBids,
  giftListings,
  giftLocks,
  giftOffers,
  gifts,
  giftSwaps,
  platformSettings,
  tonLedgerAccounts,
  users,
  walletOperations,
} from '../db/schema';
import type { DbTransaction } from '../db/tx';
import { computeGameFee } from '../games/math/fee';
import { nanotonsToString, parseNanotons, readSettingNanotons } from '../ton/nanotons';
import { TonLedgerService } from '../ton/ton-ledger.service';
import { TON_PLATFORM_FEE_CODE } from '../ton/ton.constants';
import { GiftCustodyService } from './gift-custody.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeService } from '../games/realtime.service';
import { formatTonFromNanotons } from '../notifications/notifications.constants';
import { isUniqueViolation } from './pg-errors';
import {
  AUCTION_FEE_BPS_KEY,
  DEFAULT_AUCTION_FEE_BPS,
  DEFAULT_AUCTION_HOURS,
  DEFAULT_AUCTION_STEP_NANOTONS,
  DEFAULT_GIFT_MIN_LISTING_NANOTONS,
  DEFAULT_GIFT_OFFER_TTL_SEC,
  DEFAULT_MARKETPLACE_FEE_BPS,
  GIFT_AUCTION_DEFAULT_HOURS_KEY,
  GIFT_MIN_LISTING_KEY,
  GIFT_OFFER_TTL_KEY,
  MARKETPLACE_FEE_BPS_KEY,
  TON_MARKETPLACE_ESCROW_CODE,
} from './gifts.constants';

@Injectable()
export class MarketplaceService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(TonLedgerService) private readonly ledger: TonLedgerService,
    @Inject(GiftCustodyService) private readonly custody: GiftCustodyService,
    @Optional() @Inject(NotificationsService) private readonly notifications?: NotificationsService,
    @Optional() @Inject(RealtimeService) private readonly realtime?: RealtimeService,
  ) {}

  async snapshot(userId: string) {
    await this.ensureMarketplaceAccount();
    const [inventory, listings, mineListings, offers, swaps, auctions, custody] = await Promise.all([
      this.custody.listInventory(userId),
      this.listActiveListings(),
      this.listMyListings(userId),
      this.listOffers(userId),
      this.listSwaps(userId),
      this.listAuctions(userId),
      this.custody.custodyStatus(),
    ]);
    const marketGifts = await this.collectMarketGifts(userId, inventory, listings, auctions, swaps);
    return {
      me_user_id: userId,
      gifts: marketGifts,
      inventory,
      listings,
      my_listings: mineListings,
      offers,
      swaps,
      auctions,
      custody,
      marketplace_fee_bps: await this.readFeeBps(MARKETPLACE_FEE_BPS_KEY, DEFAULT_MARKETPLACE_FEE_BPS),
      auction_fee_bps: await this.readFeeBps(AUCTION_FEE_BPS_KEY, DEFAULT_AUCTION_FEE_BPS),
      marketplace_fee_status: 'tbd',
    };
  }

  async listActiveListings() {
    const rows = await this.db
      .select({ listing: giftListings, gift: gifts, seller: users })
      .from(giftListings)
      .innerJoin(gifts, eq(gifts.id, giftListings.giftId))
      .innerJoin(users, eq(users.id, giftListings.sellerUserId))
      .where(eq(giftListings.status, 'active'))
      .orderBy(desc(giftListings.createdAt));
    return rows.map((row) => this.serializeListing(row.listing, row.gift, row.seller));
  }

  async listMyListings(userId: string) {
    const rows = await this.db
      .select({ listing: giftListings, gift: gifts, seller: users })
      .from(giftListings)
      .innerJoin(gifts, eq(gifts.id, giftListings.giftId))
      .innerJoin(users, eq(users.id, giftListings.sellerUserId))
      .where(eq(giftListings.sellerUserId, userId))
      .orderBy(desc(giftListings.createdAt));
    return rows.map((row) => this.serializeListing(row.listing, row.gift, row.seller));
  }

  async createListing(userId: string, giftId: string, priceRaw: string) {
    const price = parseNanotons(priceRaw, 'price_nanotons');
    const min = await this.readMinListing();
    if (price < min) {
      throw new ApiException(400, 'HTTP_ERROR', 'Цена лота ниже минимальной.');
    }
    const feeBps = await this.readFeeBps(MARKETPLACE_FEE_BPS_KEY, DEFAULT_MARKETPLACE_FEE_BPS);
    const listing = await this.db.transaction(async (tx) => {
      const gift = await this.custody.lockGift(tx, giftId);
      this.assertOwnedActive(gift, userId);
      await this.custody.assertUnlocked(tx, gift.id);
      const [created] = await tx
        .insert(giftListings)
        .values({
          giftId: gift.id,
          sellerUserId: userId,
          priceNanotons: price,
          feeBps,
          status: 'active',
        })
        .returning();
      await this.custody.insertLock(tx, { giftId: gift.id, reason: 'listing', refId: created.id });
      await tx
        .update(gifts)
        .set({ custodyStatus: 'listed', updatedAt: new Date() })
        .where(eq(gifts.id, gift.id));
      return created;
    });
    return this.getListing(listing.id);
  }

  async cancelListing(userId: string, listingId: string) {
    await this.db.transaction(async (tx) => {
      const listing = await this.lockListing(tx, listingId);
      if (listing.sellerUserId !== userId) {
        throw new ApiException(403, 'FORBIDDEN', 'Это не ваш лот.');
      }
      if (listing.status !== 'active') {
        throw new ApiException(409, 'INVALID_STATE', 'Лот уже закрыт.');
      }
      await this.releaseListingOffers(tx, listing.id);
      await tx
        .update(giftListings)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(eq(giftListings.id, listing.id));
      await tx.delete(giftLocks).where(eq(giftLocks.giftId, listing.giftId));
      await tx
        .update(gifts)
        .set({ custodyStatus: 'active', updatedAt: new Date() })
        .where(eq(gifts.id, listing.giftId));
    });
    return this.getListing(listingId);
  }

  async buyListing(userId: string, listingId: string) {
    await this.ensureMarketplaceAccount();
    let pendingTx: DbTransaction | undefined;
    try {
    await this.db.transaction(async (tx) => {
      pendingTx = tx;
      const listing = await this.lockListing(tx, listingId);
      if (listing.status !== 'active') {
        throw new ApiException(409, 'INVALID_STATE', 'Лот уже недоступен.');
      }
      if (listing.sellerUserId === userId) {
        throw new ApiException(409, 'SELF_TRADE', 'Нельзя купить собственный лот.');
      }
      const gift = await this.custody.lockGift(tx, listing.giftId);
      if (gift.custodyStatus !== 'listed') {
        throw new ApiException(409, 'ITEM_LOCKED', 'Подарок сейчас нельзя купить.');
      }
      await this.ensureUserWallets(tx, userId, listing.sellerUserId);
      const reserveRef = `gift:list:reserve:${listing.id}:${userId}`;
      await this.reserveToMarketplace(tx, userId, listing.priceNanotons, reserveRef);
      await this.settleMarketplaceSale(tx, {
        buyerUserId: userId,
        sellerUserId: listing.sellerUserId,
        amount: listing.priceNanotons,
        feeBps: listing.feeBps,
        businessRef: `gift:list:settle:${listing.id}`,
        reserveRef,
        title: 'Покупка подарка',
      });
      await this.releaseListingOffers(tx, listing.id);
      await tx
        .update(giftListings)
        .set({
          status: 'sold',
          buyerUserId: userId,
          updatedAt: new Date(),
        })
        .where(eq(giftListings.id, listing.id));
      await tx.delete(giftLocks).where(eq(giftLocks.giftId, gift.id));
      await tx
        .update(gifts)
        .set({ ownerUserId: userId, custodyStatus: 'active', updatedAt: new Date() })
        .where(eq(gifts.id, gift.id));
      const priceLabel = formatTonFromNanotons(listing.priceNanotons);
      await this.notifications?.enqueue(tx, {
        userId,
        kind: 'gift',
        title: 'Подарок куплен',
        preview: `${gift.title} · ${priceLabel}`,
        body: `Покупка unique Gift ${gift.telegramUniqueId} завершена. Владение перешло покупателю.`,
        businessRef: `notify:gift:buy:${listing.id}:${userId}`,
        deepLink: { type: 'gifts' },
        metaLabel: priceLabel,
      });
      await this.notifications?.enqueue(tx, {
        userId: listing.sellerUserId,
        kind: 'gift',
        title: 'Подарок продан',
        preview: `${gift.title} · ${priceLabel}`,
        body: `Лот unique Gift ${gift.telegramUniqueId} продан. Выплата зачислена через ledger.`,
        businessRef: `notify:gift:sell:${listing.id}:${listing.sellerUserId}`,
        deepLink: { type: 'gifts' },
        metaLabel: priceLabel,
      });
      await this.realtime?.publish(
        `user:${userId}`,
        'GIFT_TRANSFERRED',
        { gift_id: gift.id, telegram_unique_id: gift.telegramUniqueId, reason: 'listing_buy' },
        tx,
      );
      await this.realtime?.publish(
        `user:${listing.sellerUserId}`,
        'GIFT_TRANSFERRED',
        { gift_id: gift.id, telegram_unique_id: gift.telegramUniqueId, reason: 'listing_sold' },
        tx,
      );
    });
    if (pendingTx) this.realtime?.flush(pendingTx);
    } catch (error) {
      if (pendingTx) this.realtime?.discard(pendingTx);
      throw error;
    }
    return this.getListing(listingId);
  }

  async createOffer(userId: string, listingId: string, amountRaw: string) {
    const amount = parseNanotons(amountRaw, 'amount_nanotons');
    const min = await this.readMinListing();
    if (amount < min) {
      throw new ApiException(400, 'HTTP_ERROR', 'Сумма предложения ниже минимальной.');
    }
    const feeBps = await this.readFeeBps(MARKETPLACE_FEE_BPS_KEY, DEFAULT_MARKETPLACE_FEE_BPS);
    const ttl = await this.readIntSetting(GIFT_OFFER_TTL_KEY, DEFAULT_GIFT_OFFER_TTL_SEC);
    await this.ensureMarketplaceAccount();
    const offer = await this.db.transaction(async (tx) => {
      const listing = await this.lockListing(tx, listingId);
      if (listing.status !== 'active') {
        throw new ApiException(409, 'INVALID_STATE', 'Лот уже недоступен.');
      }
      if (listing.sellerUserId === userId) {
        throw new ApiException(409, 'SELF_TRADE', 'Нельзя предложить цену по собственному лоту.');
      }
      const [existingOffer] = await tx
        .select()
        .from(giftOffers)
        .where(
          and(eq(giftOffers.listingId, listing.id), eq(giftOffers.fromUserId, userId), eq(giftOffers.status, 'pending')),
        )
        .limit(1);
      if (existingOffer) {
        throw new ApiException(409, 'INVALID_STATE', 'По этому лоту уже есть ваше открытое предложение.');
      }
      await this.ensureUserWallets(tx, userId, listing.sellerUserId);
      let created;
      try {
        const [row] = await tx
          .insert(giftOffers)
          .values({
            listingId: listing.id,
            fromUserId: userId,
            amountNanotons: amount,
            feeBps,
            status: 'pending',
            expiresAt: new Date(Date.now() + ttl * 1000),
          })
          .returning();
        created = row;
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ApiException(409, 'INVALID_STATE', 'По этому лоту уже есть ваше открытое предложение.');
        }
        throw error;
      }
      if (!created) {
        throw new ApiException(500, 'INTERNAL_ERROR', 'Не удалось создать предложение.');
      }
      const posting = await this.reserveToMarketplace(
        tx,
        userId,
        amount,
        `gift:offer:reserve:${created.id}`,
      );
      await tx
        .update(giftOffers)
        .set({ reserveLedgerTransactionId: posting.transactionId, updatedAt: new Date() })
        .where(eq(giftOffers.id, created.id));
      return created;
    });
    return this.getOffer(offer.id);
  }

  async acceptOffer(userId: string, offerId: string) {
    await this.ensureMarketplaceAccount();
    await this.db.transaction(async (tx) => {
      const offer = await this.lockOffer(tx, offerId);
      if (offer.status !== 'pending') {
        throw new ApiException(409, 'INVALID_STATE', 'Предложение уже закрыто.');
      }
      if (offer.expiresAt.getTime() <= Date.now()) {
        throw new ApiException(409, 'INVALID_STATE', 'Предложение истекло.');
      }
      const listing = await this.lockListing(tx, offer.listingId);
      if (listing.sellerUserId !== userId || listing.status !== 'active') {
        throw new ApiException(403, 'FORBIDDEN', 'Принять предложение может только продавец активного лота.');
      }
      const gift = await this.custody.lockGift(tx, listing.giftId);
      await this.ensureUserWallets(tx, offer.fromUserId, listing.sellerUserId);
      await this.settleMarketplaceSale(tx, {
        buyerUserId: offer.fromUserId,
        sellerUserId: listing.sellerUserId,
        amount: offer.amountNanotons,
        feeBps: offer.feeBps,
        businessRef: `gift:offer:settle:${offer.id}`,
        reserveRef: `gift:offer:reserve:${offer.id}`,
        title: 'Продажа по предложению',
        alreadyEscrowed: true,
      });
      await this.releaseListingOffers(tx, listing.id, offer.id);
      await tx
        .update(giftOffers)
        .set({ status: 'accepted', updatedAt: new Date() })
        .where(eq(giftOffers.id, offer.id));
      await tx
        .update(giftListings)
        .set({ status: 'sold', buyerUserId: offer.fromUserId, updatedAt: new Date() })
        .where(eq(giftListings.id, listing.id));
      await tx.delete(giftLocks).where(eq(giftLocks.giftId, gift.id));
      await tx
        .update(gifts)
        .set({ ownerUserId: offer.fromUserId, custodyStatus: 'active', updatedAt: new Date() })
        .where(eq(gifts.id, gift.id));
    });
    return this.getOffer(offerId);
  }

  async declineOffer(userId: string, offerId: string) {
    await this.db.transaction(async (tx) => {
      const offer = await this.lockOffer(tx, offerId);
      if (offer.status !== 'pending') {
        throw new ApiException(409, 'INVALID_STATE', 'Предложение уже закрыто.');
      }
      const listing = await this.lockListing(tx, offer.listingId);
      if (offer.fromUserId !== userId && listing.sellerUserId !== userId) {
        throw new ApiException(403, 'FORBIDDEN', 'Недостаточно прав для отклонения предложения.');
      }
      await this.releaseOfferReserve(tx, offer, `gift:offer:release:${offer.id}`, `gift:offer:reserve:${offer.id}`);
      await tx
        .update(giftOffers)
        .set({ status: 'declined', updatedAt: new Date() })
        .where(eq(giftOffers.id, offer.id));
    });
    return this.getOffer(offerId);
  }

  async createSwap(userId: string, offeredGiftId: string, requestedGiftId: string, extraRaw?: string) {
    const extra = extraRaw ? parseNanotons(extraRaw, 'extra_nanotons') : 0n;
    await this.ensureMarketplaceAccount();
    const swap = await this.db.transaction(async (tx) => {
      const [firstId, secondId] = [offeredGiftId, requestedGiftId].sort();
      const first = await this.custody.lockGift(tx, firstId);
      const second = await this.custody.lockGift(tx, secondId);
      const offered = first.id === offeredGiftId ? first : second;
      const requested = first.id === requestedGiftId ? first : second;
      this.assertOwnedActive(offered, userId);
      if (!requested.ownerUserId || requested.ownerUserId === userId) {
        throw new ApiException(409, 'SELF_TRADE', 'Нельзя обменять подарок с самим собой.');
      }
      if (requested.custodyStatus !== 'active') {
        throw new ApiException(409, 'ITEM_LOCKED', 'Запрошенный подарок сейчас нельзя обменять.');
      }
      await this.custody.assertUnlocked(tx, offered.id);
      await this.custody.assertUnlocked(tx, requested.id);
      const [created] = await tx
        .insert(giftSwaps)
        .values({
          fromUserId: userId,
          toUserId: requested.ownerUserId,
          offeredGiftId: offered.id,
          requestedGiftId: requested.id,
          extraNanotons: extra,
          extraPayerUserId: extra > 0n ? userId : null,
          status: 'pending',
        })
        .returning();
      await this.custody.insertLock(tx, [
        { giftId: offered.id, reason: 'swap', refId: created.id },
        { giftId: requested.id, reason: 'swap', refId: created.id },
      ]);
      await tx
        .update(gifts)
        .set({ custodyStatus: 'swap', updatedAt: new Date() })
        .where(inArray(gifts.id, [offered.id, requested.id]));
      if (extra > 0n) {
        await this.ensureUserWallets(tx, userId, requested.ownerUserId);
        const posting = await this.reserveToMarketplace(tx, userId, extra, `gift:swap:reserve:${created.id}`);
        await tx
          .update(giftSwaps)
          .set({ reserveLedgerTransactionId: posting.transactionId, updatedAt: new Date() })
          .where(eq(giftSwaps.id, created.id));
      }
      return created;
    });
    return this.getSwap(swap.id);
  }

  async acceptSwap(userId: string, swapId: string) {
    await this.ensureMarketplaceAccount();
    await this.db.transaction(async (tx) => {
      const swap = await this.lockSwap(tx, swapId);
      if (swap.status !== 'pending' || swap.toUserId !== userId) {
        throw new ApiException(409, 'INVALID_STATE', 'Обмен сейчас нельзя подтвердить.');
      }
      const [firstId, secondId] = [swap.offeredGiftId, swap.requestedGiftId].sort();
      const first = await this.custody.lockGift(tx, firstId);
      const second = await this.custody.lockGift(tx, secondId);
      const offered = first.id === swap.offeredGiftId ? first : second;
      const requested = first.id === swap.requestedGiftId ? first : second;
      if (offered.ownerUserId !== swap.fromUserId || requested.ownerUserId !== swap.toUserId) {
        throw new ApiException(409, 'ITEM_LOCKED', 'Владение подарками изменилось.');
      }
      if (swap.extraNanotons > 0n) {
        await this.ensureUserWallets(tx, swap.fromUserId, swap.toUserId);
        await this.settleMarketplaceSale(tx, {
          buyerUserId: swap.fromUserId,
          sellerUserId: swap.toUserId,
          amount: swap.extraNanotons,
          feeBps: 0,
          businessRef: `gift:swap:settle:${swap.id}`,
          reserveRef: `gift:swap:reserve:${swap.id}`,
          title: 'Доплата за обмен подарков',
          alreadyEscrowed: true,
        });
      }
      await tx
        .update(gifts)
        .set({ ownerUserId: swap.toUserId, custodyStatus: 'active', updatedAt: new Date() })
        .where(eq(gifts.id, offered.id));
      await tx
        .update(gifts)
        .set({ ownerUserId: swap.fromUserId, custodyStatus: 'active', updatedAt: new Date() })
        .where(eq(gifts.id, requested.id));
      await tx.delete(giftLocks).where(inArray(giftLocks.giftId, [offered.id, requested.id]));
      await tx
        .update(giftSwaps)
        .set({ status: 'accepted', updatedAt: new Date() })
        .where(eq(giftSwaps.id, swap.id));
    });
    return this.getSwap(swapId);
  }

  async declineSwap(userId: string, swapId: string) {
    await this.db.transaction(async (tx) => {
      const swap = await this.lockSwap(tx, swapId);
      if (swap.status !== 'pending') {
        throw new ApiException(409, 'INVALID_STATE', 'Обмен уже закрыт.');
      }
      if (swap.fromUserId !== userId && swap.toUserId !== userId) {
        throw new ApiException(403, 'FORBIDDEN', 'Недостаточно прав для отклонения обмена.');
      }
      const [firstId, secondId] = [swap.offeredGiftId, swap.requestedGiftId].sort();
      await this.custody.lockGift(tx, firstId);
      await this.custody.lockGift(tx, secondId);
      if (swap.extraNanotons > 0n) {
        await this.releaseEscrowToUser(
          tx,
          swap.fromUserId,
          swap.extraNanotons,
          `gift:swap:release:${swap.id}`,
          `gift:swap:reserve:${swap.id}`,
        );
      }
      await tx
        .update(gifts)
        .set({ custodyStatus: 'active', updatedAt: new Date() })
        .where(inArray(gifts.id, [swap.offeredGiftId, swap.requestedGiftId]));
      await tx.delete(giftLocks).where(inArray(giftLocks.giftId, [swap.offeredGiftId, swap.requestedGiftId]));
      await tx
        .update(giftSwaps)
        .set({ status: 'declined', updatedAt: new Date() })
        .where(eq(giftSwaps.id, swap.id));
    });
    return this.getSwap(swapId);
  }

  async createAuction(userId: string, giftId: string, startRaw: string, durationHours?: number) {
    const start = parseNanotons(startRaw, 'start_bid_nanotons');
    const min = await this.readMinListing();
    if (start < min) {
      throw new ApiException(400, 'HTTP_ERROR', 'Стартовая ставка ниже минимальной.');
    }
    const hours = durationHours && durationHours > 0 ? durationHours : await this.readIntSetting(GIFT_AUCTION_DEFAULT_HOURS_KEY, DEFAULT_AUCTION_HOURS);
    const feeBps = await this.readFeeBps(AUCTION_FEE_BPS_KEY, DEFAULT_AUCTION_FEE_BPS);
    const auction = await this.db.transaction(async (tx) => {
      const gift = await this.custody.lockGift(tx, giftId);
      this.assertOwnedActive(gift, userId);
      await this.custody.assertUnlocked(tx, gift.id);
      const [created] = await tx
        .insert(giftAuctions)
        .values({
          giftId: gift.id,
          sellerUserId: userId,
          startBidNanotons: start,
          minStepNanotons: DEFAULT_AUCTION_STEP_NANOTONS,
          currentBidNanotons: start,
          feeBps,
          status: 'active',
          endsAt: new Date(Date.now() + hours * 3600_000),
        })
        .returning();
      await this.custody.insertLock(tx, { giftId: gift.id, reason: 'auction', refId: created.id });
      await tx
        .update(gifts)
        .set({ custodyStatus: 'auction', updatedAt: new Date() })
        .where(eq(gifts.id, gift.id));
      return created;
    });
    return this.getAuction(auction.id, userId);
  }

  async placeBid(userId: string, auctionId: string, amountRaw: string) {
    const amount = parseNanotons(amountRaw, 'amount_nanotons');
    await this.ensureMarketplaceAccount();
    let outbidUserId: string | null = null;
    await this.db.transaction(async (tx) => {
      const auction = await this.lockAuction(tx, auctionId);
      if (auction.status !== 'active' || auction.endsAt.getTime() <= Date.now()) {
        throw new ApiException(409, 'INVALID_STATE', 'Аукцион уже закрыт.');
      }
      if (auction.sellerUserId === userId) {
        throw new ApiException(409, 'SELF_TRADE', 'Нельзя ставить на собственный лот.');
      }
      const minBid =
        auction.highestBidderUserId == null
          ? auction.currentBidNanotons
          : auction.currentBidNanotons + auction.minStepNanotons;
      if (amount < minBid) {
        throw new ApiException(409, 'BID_TOO_LOW', 'Ставка слишком низкая.');
      }
      await this.ensureUserWallets(tx, userId, auction.sellerUserId);
      if (auction.highestBidId) {
        const [prev] = await tx.select().from(giftBids).where(eq(giftBids.id, auction.highestBidId)).limit(1);
        if (prev && prev.status === 'active') {
          outbidUserId = prev.userId;
          await this.releaseEscrowToUser(
            tx,
            prev.userId,
            prev.amountNanotons,
            `gift:auction:outbid:${prev.id}`,
            `gift:auction:bid:${prev.id}`,
          );
          await tx.update(giftBids).set({ status: 'outbid' }).where(eq(giftBids.id, prev.id));
        }
      }
      const [bid] = await tx
        .insert(giftBids)
        .values({
          auctionId: auction.id,
          userId,
          amountNanotons: amount,
          status: 'active',
        })
        .returning();
      const posting = await this.reserveToMarketplace(tx, userId, amount, `gift:auction:bid:${bid.id}`);
      await tx
        .update(giftBids)
        .set({ reserveLedgerTransactionId: posting.transactionId })
        .where(eq(giftBids.id, bid.id));
      await tx
        .update(giftAuctions)
        .set({
          currentBidNanotons: amount,
          highestBidId: bid.id,
          highestBidderUserId: userId,
          updatedAt: new Date(),
        })
        .where(eq(giftAuctions.id, auction.id));
    });
    const payload = {
      auction_id: auctionId,
      bidder_user_id: userId,
      amount_nanotons: nanotonsToString(amount),
      outbid_user_id: outbidUserId,
    };
    await this.realtime?.publish(`auction:${auctionId}`, 'AUCTION_OUTBID', payload);
    await this.realtime?.publish(`user:${userId}`, 'BALANCE_CHANGED', {
      reason: 'auction_bid',
      auction_id: auctionId,
    });
    if (outbidUserId && outbidUserId !== userId) {
      await this.realtime?.publish(`user:${outbidUserId}`, 'AUCTION_OUTBID', payload);
      await this.realtime?.publish(`user:${outbidUserId}`, 'BALANCE_CHANGED', {
        reason: 'auction_outbid',
        auction_id: auctionId,
      });
    }
    return this.getAuction(auctionId, userId);
  }

  async expireOffers() {
    const due = await this.db
      .select()
      .from(giftOffers)
      .where(and(eq(giftOffers.status, 'pending'), lte(giftOffers.expiresAt, new Date())));
    for (const offer of due) {
      await this.db.transaction(async (tx) => {
        const locked = await this.lockOffer(tx, offer.id);
        if (locked.status !== 'pending') return;
        await this.releaseOfferReserve(tx, locked, `gift:offer:expire:${locked.id}`, `gift:offer:reserve:${locked.id}`);
        await tx
          .update(giftOffers)
          .set({ status: 'expired', updatedAt: new Date() })
          .where(eq(giftOffers.id, locked.id));
      });
    }
  }

  async closeDueAuctions() {
    const due = await this.db
      .select()
      .from(giftAuctions)
      .where(and(eq(giftAuctions.status, 'active'), lte(giftAuctions.endsAt, new Date())));
    for (const auction of due) {
      await this.finalizeAuction(auction.id);
    }
  }

  private async finalizeAuction(auctionId: string) {
    await this.ensureMarketplaceAccount();
    let pendingTx: DbTransaction | undefined;
    try {
    await this.db.transaction(async (tx) => {
      pendingTx = tx;
      const auction = await this.lockAuction(tx, auctionId);
      if (auction.status !== 'active') return;
      const gift = await this.custody.lockGift(tx, auction.giftId);
      if (auction.highestBidId && auction.highestBidderUserId) {
        const [bid] = await tx.select().from(giftBids).where(eq(giftBids.id, auction.highestBidId)).limit(1);
        if (!bid) return;
        await this.ensureUserWallets(tx, bid.userId, auction.sellerUserId);
        await this.settleMarketplaceSale(tx, {
          buyerUserId: bid.userId,
          sellerUserId: auction.sellerUserId,
          amount: bid.amountNanotons,
          feeBps: auction.feeBps,
          businessRef: `gift:auction:settle:${auction.id}`,
          reserveRef: `gift:auction:bid:${bid.id}`,
          title: 'Покупка на аукционе',
          alreadyEscrowed: true,
        });
        await tx.update(giftBids).set({ status: 'won' }).where(eq(giftBids.id, bid.id));
        await tx
          .update(gifts)
          .set({
            ownerUserId: bid.userId,
            custodyStatus: 'active',
            updatedAt: new Date(),
          })
          .where(eq(gifts.id, gift.id));
      } else {
        await tx
          .update(gifts)
          .set({ custodyStatus: 'active', updatedAt: new Date() })
          .where(eq(gifts.id, gift.id));
      }
      await tx.delete(giftLocks).where(eq(giftLocks.giftId, gift.id));
      await tx
        .update(giftAuctions)
        .set({ status: 'ended', updatedAt: new Date() })
        .where(eq(giftAuctions.id, auction.id));
      if (auction.highestBidderUserId) {
        await this.realtime?.publish(
          `user:${auction.highestBidderUserId}`,
          'GIFT_TRANSFERRED',
          { gift_id: gift.id, telegram_unique_id: gift.telegramUniqueId, reason: 'auction_won' },
          tx,
        );
        await this.realtime?.publish(
          `user:${auction.sellerUserId}`,
          'GIFT_TRANSFERRED',
          { gift_id: gift.id, telegram_unique_id: gift.telegramUniqueId, reason: 'auction_sold' },
          tx,
        );
      }
      await this.realtime?.publish(
        `auction:${auction.id}`,
        'ROUND_SETTLED',
        { auction_id: auction.id, gift_id: gift.id },
        tx,
      );
    });
    if (pendingTx) this.realtime?.flush(pendingTx);
    } catch (error) {
      if (pendingTx) this.realtime?.discard(pendingTx);
      throw error;
    }
  }

  private async listOffers(userId: string) {
    const rows = await this.db
      .select({ offer: giftOffers, listing: giftListings, fromUser: users })
      .from(giftOffers)
      .innerJoin(giftListings, eq(giftListings.id, giftOffers.listingId))
      .innerJoin(users, eq(users.id, giftOffers.fromUserId))
      .where(sql`${giftOffers.fromUserId} = ${userId} OR ${giftListings.sellerUserId} = ${userId}`)
      .orderBy(desc(giftOffers.createdAt));
    return rows.map((row) => ({
      id: row.offer.id,
      listing_id: row.offer.listingId,
      from_user_id: row.offer.fromUserId,
      from_display_name: row.fromUser.displayName,
      amount_nanotons: nanotonsToString(row.offer.amountNanotons),
      status: row.offer.status,
      expires_at: row.offer.expiresAt.toISOString(),
      created_at: row.offer.createdAt.toISOString(),
      listing_seller_user_id: row.listing.sellerUserId,
    }));
  }

  private async listSwaps(userId: string) {
    const rows = await this.db
      .select({ swap: giftSwaps, fromUser: users })
      .from(giftSwaps)
      .innerJoin(users, eq(users.id, giftSwaps.fromUserId))
      .where(sql`${giftSwaps.fromUserId} = ${userId} OR ${giftSwaps.toUserId} = ${userId}`)
      .orderBy(desc(giftSwaps.createdAt));
    return rows.map((row) => ({
      id: row.swap.id,
      from_user_id: row.swap.fromUserId,
      to_user_id: row.swap.toUserId,
      from_display_name: row.fromUser.displayName,
      offered_gift_id: row.swap.offeredGiftId,
      requested_gift_id: row.swap.requestedGiftId,
      extra_nanotons: nanotonsToString(row.swap.extraNanotons),
      status: row.swap.status,
      created_at: row.swap.createdAt.toISOString(),
    }));
  }

  private async listAuctions(userId: string) {
    const rows = await this.db
      .select({ auction: giftAuctions, gift: gifts, seller: users })
      .from(giftAuctions)
      .innerJoin(gifts, eq(gifts.id, giftAuctions.giftId))
      .innerJoin(users, eq(users.id, giftAuctions.sellerUserId))
      .where(eq(giftAuctions.status, 'active'))
      .orderBy(desc(giftAuctions.createdAt));
    const items = [];
    for (const row of rows) {
      items.push(await this.serializeAuction(row.auction, row.gift, row.seller, userId));
    }
    return items;
  }

  private async collectMarketGifts(
    userId: string,
    inventory: Array<ReturnType<GiftCustodyService['serializeGift']>>,
    listings: Array<{ gift_id: string }>,
    auctions: Array<{ gift_id: string }>,
    swaps: Array<{ offered_gift_id: string; requested_gift_id: string }>,
  ) {
    const ids = new Set<string>([
      ...inventory.map((item) => item.id),
      ...listings.map((item) => item.gift_id),
      ...auctions.map((item) => item.gift_id),
      ...swaps.flatMap((item) => [item.offered_gift_id, item.requested_gift_id]),
    ]);
    if (ids.size === 0) return [];
    const rows = await this.db.select().from(gifts).where(inArray(gifts.id, [...ids]));
    return rows.map((row) => this.custody.serializeGift(row, userId));
  }

  private async getListing(listingId: string) {
    const [row] = await this.db
      .select({ listing: giftListings, gift: gifts, seller: users })
      .from(giftListings)
      .innerJoin(gifts, eq(gifts.id, giftListings.giftId))
      .innerJoin(users, eq(users.id, giftListings.sellerUserId))
      .where(eq(giftListings.id, listingId))
      .limit(1);
    if (!row) throw new ApiException(404, 'HTTP_ERROR', 'Лот не найден.');
    return this.serializeListing(row.listing, row.gift, row.seller);
  }

  private async getOffer(offerId: string) {
    const [row] = await this.db
      .select({ offer: giftOffers, fromUser: users })
      .from(giftOffers)
      .innerJoin(users, eq(users.id, giftOffers.fromUserId))
      .where(eq(giftOffers.id, offerId))
      .limit(1);
    if (!row) throw new ApiException(404, 'HTTP_ERROR', 'Предложение не найдено.');
    return {
      id: row.offer.id,
      listing_id: row.offer.listingId,
      from_user_id: row.offer.fromUserId,
      from_display_name: row.fromUser.displayName,
      amount_nanotons: nanotonsToString(row.offer.amountNanotons),
      status: row.offer.status,
      expires_at: row.offer.expiresAt.toISOString(),
      created_at: row.offer.createdAt.toISOString(),
    };
  }

  private async getSwap(swapId: string) {
    const [row] = await this.db.select().from(giftSwaps).where(eq(giftSwaps.id, swapId)).limit(1);
    if (!row) throw new ApiException(404, 'HTTP_ERROR', 'Обмен не найден.');
    return {
      id: row.id,
      from_user_id: row.fromUserId,
      to_user_id: row.toUserId,
      offered_gift_id: row.offeredGiftId,
      requested_gift_id: row.requestedGiftId,
      extra_nanotons: nanotonsToString(row.extraNanotons),
      status: row.status,
      created_at: row.createdAt.toISOString(),
    };
  }

  private async getAuction(auctionId: string, userId: string) {
    const [row] = await this.db
      .select({ auction: giftAuctions, gift: gifts, seller: users })
      .from(giftAuctions)
      .innerJoin(gifts, eq(gifts.id, giftAuctions.giftId))
      .innerJoin(users, eq(users.id, giftAuctions.sellerUserId))
      .where(eq(giftAuctions.id, auctionId))
      .limit(1);
    if (!row) throw new ApiException(404, 'HTTP_ERROR', 'Аукцион не найден.');
    return this.serializeAuction(row.auction, row.gift, row.seller, userId);
  }

  private serializeListing(
    listing: typeof giftListings.$inferSelect,
    gift: typeof gifts.$inferSelect,
    seller: typeof users.$inferSelect,
  ) {
    return {
      id: listing.id,
      gift_id: listing.giftId,
      seller_user_id: listing.sellerUserId,
      seller_name: seller.displayName,
      price_nanotons: nanotonsToString(listing.priceNanotons),
      fee_bps: listing.feeBps,
      status: listing.status,
      views: listing.views,
      created_at: listing.createdAt.toISOString(),
      gift: this.custody.serializeGift(gift, null),
    };
  }

  private async serializeAuction(
    auction: typeof giftAuctions.$inferSelect,
    gift: typeof gifts.$inferSelect,
    seller: typeof users.$inferSelect,
    userId: string,
  ) {
    let highestName: string | null = null;
    if (auction.highestBidderUserId) {
      const [bidder] = await this.db
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, auction.highestBidderUserId))
        .limit(1);
      highestName = bidder?.displayName ?? null;
    }
    const [myBid] = await this.db
      .select()
      .from(giftBids)
      .where(
        and(eq(giftBids.auctionId, auction.id), eq(giftBids.userId, userId), eq(giftBids.status, 'active')),
      )
      .limit(1);
    return {
      id: auction.id,
      gift_id: auction.giftId,
      seller_user_id: auction.sellerUserId,
      seller_name: seller.displayName,
      current_bid_nanotons: nanotonsToString(auction.currentBidNanotons),
      min_step_nanotons: nanotonsToString(auction.minStepNanotons),
      start_bid_nanotons: nanotonsToString(auction.startBidNanotons),
      ends_at: auction.endsAt.toISOString(),
      status: auction.status,
      highest_bidder_id: auction.highestBidderUserId,
      highest_bidder_name: highestName,
      my_bid_nanotons: myBid ? nanotonsToString(myBid.amountNanotons) : null,
      gift: this.custody.serializeGift(gift, userId),
    };
  }

  private assertOwnedActive(gift: typeof gifts.$inferSelect, userId: string) {
    if (gift.ownerUserId !== userId) {
      throw new ApiException(403, 'FORBIDDEN', 'Это не ваш подарок.');
    }
    if (gift.custodyStatus !== 'active') {
      throw new ApiException(409, 'ITEM_LOCKED', 'Подарок сейчас нельзя выставить.');
    }
  }

  private async lockListing(tx: DbTransaction, listingId: string) {
    const [row] = await tx.select().from(giftListings).where(eq(giftListings.id, listingId)).for('update').limit(1);
    if (!row) throw new ApiException(404, 'HTTP_ERROR', 'Лот не найден.');
    return row;
  }

  private async lockOffer(tx: DbTransaction, offerId: string) {
    const [row] = await tx.select().from(giftOffers).where(eq(giftOffers.id, offerId)).for('update').limit(1);
    if (!row) throw new ApiException(404, 'HTTP_ERROR', 'Предложение не найдено.');
    return row;
  }

  private async lockSwap(tx: DbTransaction, swapId: string) {
    const [row] = await tx.select().from(giftSwaps).where(eq(giftSwaps.id, swapId)).for('update').limit(1);
    if (!row) throw new ApiException(404, 'HTTP_ERROR', 'Обмен не найден.');
    return row;
  }

  private async lockAuction(tx: DbTransaction, auctionId: string) {
    const [row] = await tx.select().from(giftAuctions).where(eq(giftAuctions.id, auctionId)).for('update').limit(1);
    if (!row) throw new ApiException(404, 'HTTP_ERROR', 'Аукцион не найден.');
    return row;
  }

  private async ensureMarketplaceAccount() {
    await this.db.transaction(async (tx) => {
      await this.ledger.ensureSystemAccounts(tx);
      await tx
        .insert(tonLedgerAccounts)
        .values({ code: TON_MARKETPLACE_ESCROW_CODE, kind: 'marketplace_escrow', ownerUserId: null })
        .onConflictDoNothing({ target: tonLedgerAccounts.code });
    });
  }

  private async ensureUserWallets(tx: DbTransaction, ...userIds: string[]) {
    for (const userId of userIds) {
      await this.ledger.ensureUserWallet(tx, userId);
    }
  }

  private async marketplaceEscrow(tx: DbTransaction) {
    await this.ledger.ensureSystemAccounts(tx);
    await tx
      .insert(tonLedgerAccounts)
      .values({ code: TON_MARKETPLACE_ESCROW_CODE, kind: 'marketplace_escrow', ownerUserId: null })
      .onConflictDoNothing({ target: tonLedgerAccounts.code });
    return this.ledger.getSystemAccount(tx, TON_MARKETPLACE_ESCROW_CODE);
  }

  private async reserveToMarketplace(tx: DbTransaction, userId: string, amount: bigint, businessRef: string) {
    const wallet = await this.ledger.getWallet(tx, userId);
    const escrow = await this.marketplaceEscrow(tx);
    const posting = await this.ledger.post(tx, {
      businessRef,
      entryType: 'marketplace_reserve',
      metadata: { user_id: userId, amount_nanotons: nanotonsToString(amount) },
      lines: [
        { accountId: wallet.availableAccountId, debit: amount, credit: 0n },
        { accountId: escrow.id, debit: 0n, credit: amount },
      ],
    });
    if (!posting.replayed) {
      await this.ledger.applyWalletDelta(tx, userId, -amount, 0n);
      await tx.insert(walletOperations).values({
        userId,
        kind: 'marketplace',
        title: 'Резерв маркетплейса',
        deltaAvailableNanotons: -amount,
        deltaLockedNanotons: 0n,
        status: 'pending',
        reference: businessRef,
      });
    }
    return posting;
  }

  private async releaseEscrowToUser(
    tx: DbTransaction,
    userId: string,
    amount: bigint,
    businessRef: string,
    reserveRef?: string,
  ) {
    const wallet = await this.ledger.ensureUserWallet(tx, userId);
    const escrow = await this.marketplaceEscrow(tx);
    const posting = await this.ledger.post(tx, {
      businessRef,
      entryType: 'marketplace_release',
      metadata: { user_id: userId, amount_nanotons: nanotonsToString(amount) },
      lines: [
        { accountId: escrow.id, debit: amount, credit: 0n },
        { accountId: wallet.availableAccountId, debit: 0n, credit: amount },
      ],
    });
    if (!posting.replayed) {
      await this.ledger.applyWalletDelta(tx, userId, amount, 0n);
      await tx.insert(walletOperations).values({
        userId,
        kind: 'marketplace',
        title: 'Возврат резерва маркетплейса',
        deltaAvailableNanotons: amount,
        deltaLockedNanotons: 0n,
        status: 'success',
        reference: businessRef,
      });
      if (reserveRef) {
        await tx
          .update(walletOperations)
          .set({ status: 'failed', updatedAt: new Date() })
          .where(
            and(
              eq(walletOperations.userId, userId),
              eq(walletOperations.kind, 'marketplace'),
              eq(walletOperations.status, 'pending'),
              eq(walletOperations.reference, reserveRef),
            ),
          );
      }
    }
  }

  private async settleMarketplaceSale(
    tx: DbTransaction,
    input: {
      buyerUserId: string;
      sellerUserId: string;
      amount: bigint;
      feeBps: number;
      businessRef: string;
      reserveRef: string;
      title: string;
      alreadyEscrowed?: boolean;
    },
  ) {
    if (!input.alreadyEscrowed) {
      // buyListing already reserved into escrow before calling settle
    }
    const fee = computeGameFee(input.amount, BigInt(input.feeBps));
    const sellerAmount = input.amount - fee;
    const escrow = await this.marketplaceEscrow(tx);
    const sellerWallet = await this.ledger.ensureUserWallet(tx, input.sellerUserId);
    const feeAccount = await this.ledger.getSystemAccount(tx, TON_PLATFORM_FEE_CODE);
    const lines = [
      { accountId: escrow.id, debit: input.amount, credit: 0n },
      { accountId: sellerWallet.availableAccountId, debit: 0n, credit: sellerAmount },
    ];
    if (fee > 0n) {
      lines.push({ accountId: feeAccount.id, debit: 0n, credit: fee });
    }
    const posting = await this.ledger.post(tx, {
      businessRef: input.businessRef,
      entryType: 'marketplace_settle',
      metadata: {
        buyer_user_id: input.buyerUserId,
        seller_user_id: input.sellerUserId,
        amount_nanotons: nanotonsToString(input.amount),
        fee_nanotons: nanotonsToString(fee),
        fee_bps: input.feeBps,
      },
      lines,
    });
    if (!posting.replayed) {
      await this.ledger.applyWalletDelta(tx, input.sellerUserId, sellerAmount, 0n);
      await tx.insert(walletOperations).values({
        userId: input.sellerUserId,
        kind: 'marketplace',
        title: input.title,
        deltaAvailableNanotons: sellerAmount,
        deltaLockedNanotons: 0n,
        status: 'success',
        reference: `${input.businessRef}:seller`,
      });
      await tx
        .update(walletOperations)
        .set({ status: 'success', title: input.title, updatedAt: new Date() })
        .where(
          and(
            eq(walletOperations.userId, input.buyerUserId),
            eq(walletOperations.kind, 'marketplace'),
            eq(walletOperations.status, 'pending'),
            eq(walletOperations.reference, input.reserveRef),
          ),
        );
    }
    return posting;
  }

  private async releaseListingOffers(tx: DbTransaction, listingId: string, exceptOfferId?: string) {
    const pending = await tx
      .select()
      .from(giftOffers)
      .where(and(eq(giftOffers.listingId, listingId), eq(giftOffers.status, 'pending')));
    for (const offer of pending) {
      if (exceptOfferId && offer.id === exceptOfferId) continue;
      await this.releaseOfferReserve(tx, offer, `gift:offer:release:${offer.id}`, `gift:offer:reserve:${offer.id}`);
      await tx
        .update(giftOffers)
        .set({ status: 'expired', updatedAt: new Date() })
        .where(eq(giftOffers.id, offer.id));
    }
  }

  private async releaseOfferReserve(
    tx: DbTransaction,
    offer: typeof giftOffers.$inferSelect,
    businessRef: string,
    reserveRef: string,
  ) {
    await this.releaseEscrowToUser(tx, offer.fromUserId, offer.amountNanotons, businessRef, reserveRef);
  }

  private async readFeeBps(key: string, fallback: number) {
    const [row] = await this.db.select().from(platformSettings).where(eq(platformSettings.key, key)).limit(1);
    const value = row?.value;
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10_000) {
      return value;
    }
    return fallback;
  }

  private async readMinListing() {
    const [row] = await this.db
      .select()
      .from(platformSettings)
      .where(eq(platformSettings.key, GIFT_MIN_LISTING_KEY))
      .limit(1);
    return readSettingNanotons(row?.value, DEFAULT_GIFT_MIN_LISTING_NANOTONS);
  }

  private async readIntSetting(key: string, fallback: number) {
    const [row] = await this.db.select().from(platformSettings).where(eq(platformSettings.key, key)).limit(1);
    const value = row?.value;
    if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
    if (typeof value === 'string' && /^[1-9][0-9]*$/.test(value)) return Number(value);
    return fallback;
  }
}
