import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { signTelegramInitData } from '../auth/telegram-init-data';
import { ApiExceptionFilter } from '../common/http-exception.filter';
import { requestIdMiddleware } from '../common/request-id.middleware';
import { eq } from 'drizzle-orm';
import { createDb, type Database } from '../db/client';
import { giftAuctions } from '../db/schema';
import { seedPlatform } from '../db/seed';
import { TonLedgerService } from '../ton/ton-ledger.service';
import { TON_PENDING_EXTERNAL_CODE } from '../ton/ton.constants';
import { GiftCustodyService } from './gift-custody.service';
import { MarketplaceService } from './marketplace.service';
import { sharedFakeGiftsClient } from './telegram-gifts.client';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

process.env.STARS_RECONCILE_ENABLED = '0';
process.env.TON_WORKERS_ENABLED = '0';
process.env.DUEL_WORKERS_ENABLED = '0';
process.env.GAME_WORKERS_ENABLED = '0';
process.env.GIFT_WORKERS_ENABLED = '0';
process.env.GIFT_FAKE_CUSTODY = '1';

const BOT_TOKEN = process.env.BOT_TOKEN?.trim() || '';
const hasDb = Boolean(process.env.DATABASE_URL);
const canRun = hasDb && Boolean(BOT_TOKEN);
const FIVE_TON = '5000000000';
const TWO_TON = '2000000000';

interface ApiOk<T> {
  data: T;
  meta: Record<string, unknown>;
}

describe('gifts custody and marketplace', { skip: !canRun }, () => {
  let db: Database;
  let sql: ReturnType<typeof createDb>['sql'];
  let app: INestApplication;
  let baseUrl: string;

  before(async () => {
    const created = createDb();
    db = created.db;
    sql = created.sql;
    await migrate(db, { migrationsFolder: path.resolve(__dirname, '../../drizzle') });
    await seedPlatform(db);

    app = await NestFactory.create(AppModule, { logger: false });
    app.setGlobalPrefix('v1');
    app.use(requestIdMiddleware);
    app.useGlobalFilters(new ApiExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.listen(0);
    const address = app.getHttpServer().address();
    const port = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await app.close();
    await sql.end({ timeout: 5 });
  });

  it('keeps unique gifts unstacked and blocks parallel sale and withdrawal', async () => {
    const seller = await authUser('Seller');
    const buyer = await authUser('Buyer');
    await credit(buyer.userId, FIVE_TON);
    const uniqueA = `Crown-${randomInt(10000, 99999)}`;
    const uniqueB = `Crown-${randomInt(10000, 99999)}`;

    const giftA = await depositGift(seller, uniqueA);
    const giftB = await depositGift(seller, uniqueB);
    assert.notEqual(giftA.id, giftB.id);
    assert.equal(giftA.telegram_unique_id, uniqueA);
    assert.equal(giftB.telegram_unique_id, uniqueB);

    const listing = await jsonPost<{ id: string }>(seller.token, '/v1/market/listings', {
      gift_id: giftA.id,
      price_nanotons: TWO_TON,
    });

    const withdrawListed = await fetch(`${baseUrl}/v1/gifts/${giftA.id}/withdrawals`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${seller.token}`,
        'Idempotency-Key': randomUUID(),
      },
    });
    assert.equal(withdrawListed.status, 409);

    const bought = await jsonPost<{ status: string }>(buyer.token, `/v1/market/listings/${listing.id}/buy`, {});
    assert.equal(bought.status, 'sold');

    const buyerInventory = await jsonGet<Array<{ id: string; telegram_unique_id: string }>>(
      buyer.token,
      '/v1/gifts/inventory',
    );
    assert.equal(buyerInventory.some((item) => item.telegram_unique_id === uniqueA), true);
    const sellerInventory = await jsonGet<Array<{ telegram_unique_id: string; owned_gift_id?: string }>>(
      seller.token,
      '/v1/gifts/inventory',
    );
    assert.equal(sellerInventory.some((item) => item.telegram_unique_id === uniqueA), false);
    assert.equal(sellerInventory.some((item) => item.telegram_unique_id === uniqueB), true);
    assert.equal(sellerInventory.some((item) => item.owned_gift_id != null), false);

    const catalog = await jsonGet<Array<{ telegram_unique_id: string }>>(seller.token, '/v1/gifts');
    assert.equal(catalog.some((item) => item.telegram_unique_id === uniqueB), false);

    const balances = await jsonGet<{ ton: { available_nanotons: string } }>(buyer.token, '/v1/wallet/balances');
    assert.equal(balances.ton.available_nanotons, '3000000000');
  });

  it('sends unavailable Telegram transfer to MANUAL_REVIEW without faking success', async () => {
    const owner = await authUser('Manual');
    const uniqueId = `Rocket-${randomInt(10000, 99999)}`;
    const gift = await depositGift(owner, uniqueId);
    const fake = sharedFakeGiftsClient();
    fake.failTransfer = true;
    const withdrawal = await jsonPost<{ status: string; last_error: string | null }>(
      owner.token,
      `/v1/gifts/${gift.id}/withdrawals`,
      {},
    );
    fake.failTransfer = false;
    assert.equal(withdrawal.status, 'manual_review');
    const inventory = await jsonGet<Array<{ id: string; custody_status: string }>>(owner.token, '/v1/gifts/inventory');
    const row = inventory.find((item) => item.id === gift.id);
    assert.equal(row?.custody_status, 'MANUAL_REVIEW');
  });

  it('settles an accepted offer and an auction from the server ledger', async () => {
    const seller = await authUser('OfferSeller');
    const bidder = await authUser('Bidder');
    await credit(bidder.userId, FIVE_TON);
    const offerGift = await depositGift(seller, `Plush-${randomInt(10000, 99999)}`);
    const listing = await jsonPost<{ id: string }>(seller.token, '/v1/market/listings', {
      gift_id: offerGift.id,
      price_nanotons: TWO_TON,
    });
    const offer = await jsonPost<{ id: string }>(bidder.token, '/v1/market/offers', {
      listing_id: listing.id,
      amount_nanotons: TWO_TON,
    });
    const accepted = await jsonPost<{ status: string }>(seller.token, `/v1/market/offers/${offer.id}/accept`, {});
    assert.equal(accepted.status, 'accepted');

    const auctionGift = await depositGift(seller, `Pepe-${randomInt(10000, 99999)}`);
    const auction = await jsonPost<{ id: string }>(seller.token, '/v1/market/auctions', {
      gift_id: auctionGift.id,
      start_bid_nanotons: TWO_TON,
      duration_hours: 1,
    });
    await jsonPost(bidder.token, `/v1/market/auctions/${auction.id}/bids`, { amount_nanotons: TWO_TON });
    await db
      .update(giftAuctions)
      .set({ endsAt: new Date(Date.now() - 1000) })
      .where(eq(giftAuctions.id, auction.id));
    await app.get(MarketplaceService).closeDueAuctions();
    const inventory = await jsonGet<Array<{ telegram_unique_id: string }>>(bidder.token, '/v1/gifts/inventory');
    assert.equal(
      inventory.some((item) => item.telegram_unique_id === offerGift.telegram_unique_id),
      true,
    );
    assert.equal(
      inventory.some((item) => item.telegram_unique_id === auctionGift.telegram_unique_id),
      true,
    );
  });

  it('marks deposit MANUAL_REVIEW when business custody is unavailable', async () => {
    const user = await authUser('NoBiz');
    const fake = sharedFakeGiftsClient();
    fake.connected = false;
    const uniqueId = `Desk-${randomInt(10000, 99999)}`;
    const deposit = await jsonPost<{ status: string; gift_id: string | null }>(user.token, '/v1/gifts/deposits', {
      telegram_unique_id: uniqueId,
    });
    fake.connected = true;
    assert.equal(deposit.status, 'manual_review');
    assert.equal(deposit.gift_id, null);
    const inventory = await jsonGet<unknown[]>(user.token, '/v1/gifts/inventory');
    assert.equal(inventory.length, 0);
  });

  it('does not credit a gift deposited by another sender and allows cancelling review locks', async () => {
    const owner = await authUser('Owner');
    const stranger = await authUser('Stranger');
    const uniqueId = `Gift-${randomInt(10000, 99999)}`;
    const fake = sharedFakeGiftsClient();
    fake.connected = true;
    fake.receive({
      telegramUniqueId: uniqueId,
      ownedGiftId: `owned-${uniqueId}`,
      title: uniqueId,
      baseName: 'Gift',
      number: 1,
      senderTelegramId: stranger.telegramId,
      canBeTransferred: true,
      transferStarCount: 0,
      nextTransferDate: null,
      fromBlockchain: false,
    });
    const mismatched = await jsonPost<{ id: string; status: string; gift_id: string | null }>(
      owner.token,
      '/v1/gifts/deposits',
      { telegram_unique_id: uniqueId },
    );
    assert.equal(mismatched.status, 'manual_review');
    assert.equal(mismatched.gift_id, null);
    const cancelledDeposit = await jsonPost<{ status: string }>(
      owner.token,
      `/v1/gifts/deposits/${mismatched.id}/cancel`,
      {},
    );
    assert.equal(cancelledDeposit.status, 'expired');

    const ownedId = `Owned-${randomInt(10000, 99999)}`;
    const gift = await depositGift(owner, ownedId);
    fake.connected = false;
    const withdrawal = await jsonPost<{
      id: string;
      status: string;
      transfer_attempted: boolean;
    }>(owner.token, `/v1/gifts/${gift.id}/withdrawals`, {});
    fake.connected = true;
    assert.equal(withdrawal.status, 'manual_review');
    assert.equal(withdrawal.transfer_attempted, false);
    const cancelledWithdrawal = await jsonPost<{ status: string }>(
      owner.token,
      `/v1/gifts/withdrawals/${withdrawal.id}/cancel`,
      {},
    );
    assert.equal(cancelledWithdrawal.status, 'cancelled');
    const inventory = await jsonGet<Array<{ id: string; custody_status: string }>>(owner.token, '/v1/gifts/inventory');
    assert.equal(inventory.find((item) => item.id === gift.id)?.custody_status, 'ACTIVE');
  });

  it('rejects a second pending offer from the same buyer', async () => {
    const seller = await authUser('OfferDupSeller');
    const buyer = await authUser('OfferDupBuyer');
    await credit(buyer.userId, FIVE_TON);
    const gift = await depositGift(seller, `Offer-${randomInt(10000, 99999)}`);
    const listing = await jsonPost<{ id: string }>(seller.token, '/v1/market/listings', {
      gift_id: gift.id,
      price_nanotons: TWO_TON,
    });
    await jsonPost(buyer.token, '/v1/market/offers', {
      listing_id: listing.id,
      amount_nanotons: TWO_TON,
    });
    const duplicate = await fetch(`${baseUrl}/v1/market/offers`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${buyer.token}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(),
      },
      body: JSON.stringify({ listing_id: listing.id, amount_nanotons: TWO_TON }),
    });
    assert.equal(duplicate.status, 409);
  });

  async function depositGift(user: { token: string; telegramId: number }, uniqueId: string) {
    const fake = sharedFakeGiftsClient();
    fake.connected = true;
    fake.receive({
      telegramUniqueId: uniqueId,
      ownedGiftId: `owned-${uniqueId}`,
      title: uniqueId,
      baseName: uniqueId.split('-')[0] ?? uniqueId,
      number: Number(uniqueId.split('-').at(-1)) || 1,
      senderTelegramId: user.telegramId,
      canBeTransferred: true,
      transferStarCount: 0,
      nextTransferDate: null,
      fromBlockchain: false,
    });
    const deposit = await jsonPost<{ status: string; gift_id: string | null }>(user.token, '/v1/gifts/deposits', {
      telegram_unique_id: uniqueId,
    });
    assert.equal(deposit.status, 'active');
    assert.ok(deposit.gift_id);
    await app.get(GiftCustodyService).verifyPendingDeposits();
    const inventory = await jsonGet<Array<{ id: string; telegram_unique_id: string; custody_status: string }>>(
      user.token,
      '/v1/gifts/inventory',
    );
    const gift = inventory.find((item) => item.telegram_unique_id === uniqueId);
    assert.ok(gift);
    assert.equal(gift?.custody_status, 'ACTIVE');
    return gift!;
  }

  async function credit(userId: string, amount: string) {
    const ledger = app.get(TonLedgerService);
    await db.transaction(async (tx) => {
      const wallet = await ledger.ensureUserWallet(tx, userId);
      const pending = await ledger.getSystemAccount(tx, TON_PENDING_EXTERNAL_CODE);
      const value = BigInt(amount);
      await ledger.post(tx, {
        businessRef: `test:gift-credit:${userId}:${randomUUID()}`,
        entryType: 'test_credit',
        lines: [
          { accountId: pending.id, debit: value, credit: 0n },
          { accountId: wallet.availableAccountId, debit: 0n, credit: value },
        ],
      });
      await ledger.applyWalletDelta(tx, userId, value, 0n);
    });
  }

  async function authUser(firstName: string) {
    const telegramId = 8_100_000_000 + randomInt(1, 1_000_000_000);
    const initData = signTelegramInitData(
      {
        auth_date: String(Math.floor(Date.now() / 1000)),
        user: JSON.stringify({ id: telegramId, first_name: firstName, username: `gift_${telegramId}` }),
      },
      BOT_TOKEN,
    );
    const response = await fetch(`${baseUrl}/v1/auth/telegram`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData }),
    });
    assert.equal(response.ok, true, `auth -> ${response.status}`);
    const body = (await response.json()) as ApiOk<{ token: string; user_id: string }>;
    return { token: body.data.token, userId: body.data.user_id, telegramId };
  }

  async function jsonGet<T>(token: string, pathName: string): Promise<T> {
    const response = await fetch(`${baseUrl}${pathName}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = (await response.json()) as ApiOk<T> & { error?: { message: string } };
    assert.equal(response.status, 200, body.error?.message || pathName);
    return body.data;
  }

  async function jsonPost<T>(token: string, pathName: string, payload: unknown): Promise<T> {
    const response = await fetch(`${baseUrl}${pathName}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(),
      },
      body: JSON.stringify(payload),
    });
    const body = (await response.json()) as ApiOk<T> & { error?: { message: string } };
    assert.equal(response.status, 200, `${pathName}: ${body.error?.message || response.status}`);
    return body.data;
  }
});
