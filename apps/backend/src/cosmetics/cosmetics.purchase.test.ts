import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import dotenv from 'dotenv';
import { eq, sql as dsql } from 'drizzle-orm';
import { ApiException } from '../common/api';
import { createDb, type Database } from '../db/client';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { seedPlatform } from '../db/seed';
import { cosmetics, ledgerTransactions, spkWallets, userCosmetics } from '../db/schema';
import { SpkLedgerService } from '../spk/ledger.service';
import { SpkService, assertLedgerBalanced } from '../spk/spk.service';
import { UsersService } from '../users/users.service';
import { CosmeticsService } from './cosmetics.service';

dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
dotenv.config();

const hasDb = Boolean(process.env.DATABASE_URL);

describe('SPK cosmetics purchase', { skip: !hasDb }, () => {
  let db: Database;
  let sql: ReturnType<typeof createDb>['sql'];
  let users: UsersService;
  let ledger: SpkLedgerService;
  let cosmeticsService: CosmeticsService;
  let spk: SpkService;

  before(async () => {
    const created = createDb();
    db = created.db;
    sql = created.sql;
    await migrate(db, { migrationsFolder: path.resolve(__dirname, '../../drizzle') });
    await seedPlatform(db);
    users = new UsersService(db);
    ledger = new SpkLedgerService(db);
    cosmeticsService = new CosmeticsService(db, ledger);
    spk = new SpkService(db, users);
  });

  after(async () => {
    await sql.end({ timeout: 5 });
  });

  async function createUser() {
    return users.upsertFromTelegram({
      id: 9_000_000_000 + randomInt(1, 1_000_000_000),
      first_name: 'Тестер SPARK',
    });
  }

  async function credit(userId: string, amount: number, ref: string) {
    return db.transaction((tx) =>
      ledger.credit(tx, {
        userId,
        amount,
        entryType: 'admin_credit',
        businessRef: ref,
        referenceType: 'test',
        referenceId: ref,
        reason: 'тестовое начисление',
      }),
    );
  }

  async function itemBySlug(slug: string) {
    const [item] = await db.select().from(cosmetics).where(eq(cosmetics.slug, slug)).limit(1);
    assert.ok(item);
    return item;
  }

  it('seeds published packages and catalog from server prices', async () => {
    const packages = await spk.listPackages();
    assert.equal(packages.length >= 4, true);
    assert.equal(packages[0]?.sku, 'starter');
    assert.equal(packages[0]?.spk_amount, 100);
    assert.equal(packages[0]?.stars_price, 50);

    const user = await createUser();
    const catalog = await cosmeticsService.listCatalog(user.id);
    assert.equal(catalog.some((item) => item.slug === 'neon-frame' && item.price_spk === 300), true);
  });

  it('purchases a cosmetic in one transaction and writes a balanced ledger posting', async () => {
    const user = await createUser();
    await credit(user.id, 1000, `test-credit:${user.id}:buy`);
    const item = await itemBySlug('neon-frame');

    const result = await cosmeticsService.purchase(user.id, item.id, `idem-${user.id}-1`);
    assert.equal(result.balance, 700);
    assert.equal(result.item.slug, 'neon-frame');
    assert.ok(result.transaction_id);
    await assertLedgerBalanced(db, result.transaction_id!);

    const wallet = await spk.getWallet(user.id);
    assert.equal(wallet.balance, 700);

    const inventory = await cosmeticsService.listInventory(user.id);
    assert.equal(inventory.items.length, 1);
    assert.equal(inventory.items[0]?.slug, 'neon-frame');

    const history = await spk.listTransactions(user.id, { type: 'cosmetic_purchase' });
    assert.equal(history.items.length, 1);
    assert.equal(history.items[0]?.amount, -300);
    assert.equal(history.items[0]?.balance_after, 700);
  });

  it('rejects purchase when SPARK balance is insufficient and does not grant the item', async () => {
    const user = await createUser();
    await credit(user.id, 100, `test-credit:${user.id}:low`);
    const item = await itemBySlug('vip-crown');

    await assert.rejects(
      () => cosmeticsService.purchase(user.id, item.id, `idem-${user.id}-low`),
      (error: unknown) => error instanceof ApiException && error.code === 'INSUFFICIENT_SPK',
    );

    const wallet = await spk.getWallet(user.id);
    assert.equal(wallet.balance, 100);
    const owned = await db
      .select()
      .from(userCosmetics)
      .where(eq(userCosmetics.userId, user.id));
    assert.equal(owned.length, 0);
  });

  it('does not sell the same non-consumable item twice', async () => {
    const user = await createUser();
    await credit(user.id, 1000, `test-credit:${user.id}:dup`);
    const item = await itemBySlug('cyan-frame');
    await cosmeticsService.purchase(user.id, item.id, `idem-${user.id}-a`);

    await assert.rejects(
      () => cosmeticsService.purchase(user.id, item.id, `idem-${user.id}-b`),
      (error: unknown) => error instanceof ApiException && error.code === 'ITEM_ALREADY_OWNED',
    );

    const wallet = await spk.getWallet(user.id);
    assert.equal(wallet.balance, 750);
  });

  it('serializes concurrent purchases of the same item', async () => {
    const user = await createUser();
    await credit(user.id, 1000, `test-credit:${user.id}:race`);
    const item = await itemBySlug('gold-frame');

    const results = await Promise.allSettled([
      cosmeticsService.purchase(user.id, item.id, `idem-${user.id}-race-1`),
      cosmeticsService.purchase(user.id, item.id, `idem-${user.id}-race-2`),
    ]);

    const fulfilled = results.filter((row) => row.status === 'fulfilled');
    const rejected = results.filter((row) => row.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);

    const wallet = await db.select().from(spkWallets).where(eq(spkWallets.userId, user.id)).limit(1);
    assert.equal(wallet[0]?.balance, 400);
    const owned = await db.select().from(userCosmetics).where(eq(userCosmetics.userId, user.id));
    assert.equal(owned.length, 1);
  });

  it('equips only owned items and keeps one active item per slot', async () => {
    const user = await createUser();
    await credit(user.id, 2000, `test-credit:${user.id}:equip`);
    const neon = await itemBySlug('neon-frame');
    const cyan = await itemBySlug('cyan-frame');
    const rocket = await itemBySlug('rocket-badge');

    await assert.rejects(
      () => cosmeticsService.setEquipment(user.id, 'avatar_frame', neon.id),
      (error: unknown) => error instanceof ApiException && error.code === 'FORBIDDEN',
    );

    await cosmeticsService.purchase(user.id, neon.id, `idem-${user.id}-eq-1`);
    await cosmeticsService.purchase(user.id, cyan.id, `idem-${user.id}-eq-2`);
    await cosmeticsService.purchase(user.id, rocket.id, `idem-${user.id}-eq-3`);

    await cosmeticsService.setEquipment(user.id, 'avatar_frame', neon.id);
    const switched = await cosmeticsService.setEquipment(user.id, 'avatar_frame', cyan.id);
    assert.equal(switched.item_id, cyan.id);

    await assert.rejects(
      () => cosmeticsService.setEquipment(user.id, 'badge', neon.id),
      (error: unknown) => error instanceof ApiException && error.status === 400,
    );

    const inventory = await cosmeticsService.listInventory(user.id);
    assert.equal(inventory.equipment.avatar_frame, cyan.id);
    assert.equal(inventory.items.find((row) => row.slug === 'cyan-frame')?.equipped, true);
    assert.equal(inventory.items.find((row) => row.slug === 'neon-frame')?.equipped, false);

    const unequipped = await cosmeticsService.setEquipment(user.id, 'avatar_frame', null);
    assert.equal(unequipped.item_id, null);
  });

  it('replays a completed purchase for the same idempotency key', async () => {
    const user = await createUser();
    await credit(user.id, 1000, `test-credit:${user.id}:replay`);
    const item = await itemBySlug('legend-title');
    const key = `idem-${user.id}-replay`;

    const first = await cosmeticsService.purchase(user.id, item.id, key);
    const second = await cosmeticsService.purchase(user.id, item.id, key);
    assert.equal(second.inventory_id, first.inventory_id);
    assert.equal(second.transaction_id, first.transaction_id);
    assert.equal(second.balance, first.balance);

    const wallet = await spk.getWallet(user.id);
    assert.equal(wallet.balance, 600);
  });

  it('does not let extra metadata overwrite ledger history fields', async () => {
    const user = await createUser();
    await db.transaction((tx) =>
      ledger.credit(tx, {
        userId: user.id,
        amount: 50,
        entryType: 'admin_credit',
        businessRef: `test-extra:${user.id}`,
        referenceType: 'test',
        extra: { amount: 999, balance_after: 1, user_id: 'spoof', note: 'ok' },
      }),
    );

    const history = await spk.listTransactions(user.id, {});
    assert.equal(history.items[0]?.amount, 50);
    assert.equal(history.items[0]?.balance_after, 50);
    const [txRow] = await db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.businessRef, `test-extra:${user.id}`))
      .limit(1);
    assert.equal(txRow?.metadata.user_id, user.id);
    assert.equal(txRow?.metadata.note, 'ok');
  });

  it('paginates history without skipping rows that share a millisecond', async () => {
    const user = await createUser();
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const posted = await credit(user.id, 10, `test-page:${user.id}:${i}`);
      ids.push(posted.transactionId);
    }

    await db.execute(dsql`update ledger_transactions set created_at = '2026-12-21 16:00:00.123100+00' where id = ${ids[0]}::uuid`);
    await db.execute(dsql`update ledger_transactions set created_at = '2026-12-21 16:00:00.123900+00' where id = ${ids[1]}::uuid`);
    await db.execute(dsql`update ledger_transactions set created_at = '2026-12-21 16:00:00.122000+00' where id = ${ids[2]}::uuid`);
    await db.execute(dsql`update ledger_transactions set created_at = '2026-12-21 16:00:00.121000+00' where id = ${ids[3]}::uuid`);

    const seen: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 4; i++) {
      const page = await spk.listTransactions(user.id, { limit: 1, cursor });
      assert.equal(page.items.length, 1);
      seen.push(page.items[0]!.id);
      cursor = page.next_cursor;
    }
    assert.equal(new Set(seen).size, 4);
    assert.deepEqual(new Set(seen), new Set(ids));
  });

  it('rejects SPK credit that would overflow the integer balance', async () => {
    const user = await createUser();
    await credit(user.id, 2_147_483_647, `test-max:${user.id}`);
    await assert.rejects(
      () => credit(user.id, 1, `test-max-plus:${user.id}`),
      (error: unknown) => error instanceof ApiException && error.code === 'SPK_BALANCE_LIMIT',
    );
    const wallet = await spk.getWallet(user.id);
    assert.equal(wallet.balance, 2_147_483_647);
  });
});
