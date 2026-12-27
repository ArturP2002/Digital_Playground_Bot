import { Inject, Injectable, Optional } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { ApiException } from '../common/api';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { cosmetics, ledgerTransactions, userCosmetics, userEquipment } from '../db/schema';
import type { DbTransaction } from '../db/tx';
import { SpkLedgerService } from '../spk/ledger.service';
import { COSMETIC_SLOTS, isCosmeticSlot, type CosmeticSlot } from '../spk/spk.constants';
import { NotificationsService } from '../notifications/notifications.service';

type CosmeticRow = typeof cosmetics.$inferSelect;

@Injectable()
export class CosmeticsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(SpkLedgerService) private readonly ledger: SpkLedgerService,
    @Optional() @Inject(NotificationsService) private readonly notifications?: NotificationsService,
  ) {}

  async listCatalog(userId: string, slotRaw?: string) {
    const slot = this.parseOptionalSlot(slotRaw);
    const rows = await this.db
      .select()
      .from(cosmetics)
      .where(
        slot
          ? and(eq(cosmetics.status, 'published'), eq(cosmetics.slot, slot))
          : eq(cosmetics.status, 'published'),
      )
      .orderBy(cosmetics.sortOrder, cosmetics.priceSpk);

    const ownership = await this.loadOwnership(userId);
    return rows.map((row) => this.toCatalogItem(row, ownership));
  }

  async getCatalogItem(userId: string, itemId: string) {
    const [row] = await this.db.select().from(cosmetics).where(eq(cosmetics.id, itemId)).limit(1);
    if (!row || (row.status !== 'published' && !(await this.owns(userId, itemId)))) {
      throw new ApiException(404, 'HTTP_ERROR', 'Предмет не найден.');
    }
    const ownership = await this.loadOwnership(userId);
    return this.toCatalogItem(row, ownership);
  }

  async listInventory(userId: string) {
    const rows = await this.db
      .select({
        owned: userCosmetics,
        item: cosmetics,
      })
      .from(userCosmetics)
      .innerJoin(cosmetics, eq(cosmetics.id, userCosmetics.itemId))
      .where(eq(userCosmetics.userId, userId))
      .orderBy(userCosmetics.acquiredAt);

    const equipmentRows = await this.db
      .select()
      .from(userEquipment)
      .where(eq(userEquipment.userId, userId));

    const equippedBySlot = new Map(equipmentRows.map((row) => [row.slot, row.itemId]));
    const equipment = Object.fromEntries(
      COSMETIC_SLOTS.map((slot) => [slot, equippedBySlot.get(slot) ?? null]),
    ) as Record<CosmeticSlot, string | null>;

    return {
      items: rows.map((row) => ({
        id: row.item.id,
        slug: row.item.slug,
        title: row.item.title,
        description: row.item.description,
        slot: row.item.slot,
        price_spk: row.owned.priceSpkSnapshot,
        asset_url: row.item.assetUrl,
        asset_version: row.item.assetVersion,
        status: row.item.status,
        acquired_at: row.owned.acquiredAt.toISOString(),
        equipped: equippedBySlot.get(row.item.slot) === row.item.id,
      })),
      equipment,
    };
  }

  async purchase(userId: string, itemId: string, idempotencyKey: string) {
    try {
      return await this.db.transaction(async (tx) => {
        const [item] = await tx.select().from(cosmetics).where(eq(cosmetics.id, itemId)).limit(1);
        if (!item) {
          throw new ApiException(404, 'HTTP_ERROR', 'Предмет недоступен для покупки.');
        }

        await this.ledger.lockWallet(tx, userId);

        const [owned] = await tx
          .select()
          .from(userCosmetics)
          .where(and(eq(userCosmetics.userId, userId), eq(userCosmetics.itemId, itemId)))
          .limit(1);
        if (owned) {
          const replay = await this.replayOwnedPurchase(tx, userId, item, owned, idempotencyKey);
          if (replay) return replay;
          throw new ApiException(409, 'ITEM_ALREADY_OWNED', 'Этот предмет уже куплен.');
        }
        if (item.status !== 'published') {
          throw new ApiException(404, 'HTTP_ERROR', 'Предмет недоступен для покупки.');
        }

        let transactionId: string | null = null;
        let balanceAfter: number;
        if (item.priceSpk > 0) {
          const posting = await this.ledger.debit(tx, {
            userId,
            amount: item.priceSpk,
            entryType: 'cosmetic_purchase',
            businessRef: `cosmetic_purchase:${userId}:${itemId}`,
            referenceType: 'cosmetic_item',
            referenceId: itemId,
            reason: `Покупка «${item.title}»`,
            idempotencyKey,
            extra: { item_slug: item.slug, price_spk: item.priceSpk },
          });
          transactionId = posting.transactionId;
          balanceAfter = posting.balanceAfter;
        } else {
          const wallet = await this.ledger.lockWallet(tx, userId);
          balanceAfter = wallet.balance;
        }

        const [granted] = await tx
          .insert(userCosmetics)
          .values({
            userId,
            itemId,
            priceSpkSnapshot: item.priceSpk,
            purchaseTransactionId: transactionId,
          })
          .returning();

        await this.notifications?.enqueue(tx, {
          userId,
          kind: 'system',
          title: 'Улучшение куплено',
          preview: `${item.title} · ${item.priceSpk} SPK`,
          body: `Предмет «${item.title}» добавлен в инвентарь SPARK. Покупка списывает только SPARK, без TON.`,
          businessRef: `notify:cosmetic:${userId}:${item.id}`,
          deepLink: { type: 'spark' },
          metaLabel: `${item.priceSpk} SPK`,
          sendDm: false,
        });

        return {
          item: {
            id: item.id,
            slug: item.slug,
            title: item.title,
            description: item.description,
            slot: item.slot,
            price_spk: item.priceSpk,
            asset_url: item.assetUrl,
            asset_version: item.assetVersion,
            owned: true,
            equipped: false,
          },
          inventory_id: granted.id,
          price_spk_snapshot: granted.priceSpkSnapshot,
          transaction_id: transactionId,
          balance: balanceAfter,
        };
      });
    } catch (error) {
      if (this.isUniqueViolation(error) || (error instanceof ApiException && error.code === 'ITEM_ALREADY_OWNED')) {
        const replay = await this.db.transaction(async (tx) => {
          const [item] = await tx.select().from(cosmetics).where(eq(cosmetics.id, itemId)).limit(1);
          const [owned] = await tx
            .select()
            .from(userCosmetics)
            .where(and(eq(userCosmetics.userId, userId), eq(userCosmetics.itemId, itemId)))
            .limit(1);
          if (!item || !owned) return null;
          return this.replayOwnedPurchase(tx, userId, item, owned, idempotencyKey);
        });
        if (replay) return replay;
        throw new ApiException(409, 'ITEM_ALREADY_OWNED', 'Этот предмет уже куплен.');
      }
      throw error;
    }
  }

  async setEquipment(userId: string, slotRaw: string, itemId: string | null) {
    if (!isCosmeticSlot(slotRaw)) {
      throw new ApiException(400, 'HTTP_ERROR', 'Некорректная ячейка экипировки.');
    }
    const slot = slotRaw;

    return this.db.transaction(async (tx) => {
      if (itemId == null) {
        await tx
          .delete(userEquipment)
          .where(and(eq(userEquipment.userId, userId), eq(userEquipment.slot, slot)));
        return { slot, item_id: null, equipped: false };
      }

      const [item] = await tx.select().from(cosmetics).where(eq(cosmetics.id, itemId)).limit(1);
      if (!item) {
        throw new ApiException(404, 'HTTP_ERROR', 'Предмет не найден.');
      }
      if (item.slot !== slot) {
        throw new ApiException(400, 'HTTP_ERROR', 'Предмет не подходит к этой ячейке.');
      }

      const [owned] = await tx
        .select()
        .from(userCosmetics)
        .where(and(eq(userCosmetics.userId, userId), eq(userCosmetics.itemId, itemId)))
        .limit(1);
      if (!owned) {
        throw new ApiException(403, 'FORBIDDEN', 'Нельзя применить предмет, которым вы не владеете.');
      }

      await tx
        .insert(userEquipment)
        .values({
          userId,
          slot,
          itemId,
          equippedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [userEquipment.userId, userEquipment.slot],
          set: { itemId, equippedAt: new Date() },
        });

      return {
        slot,
        item_id: itemId,
        equipped: true,
        item: {
          id: item.id,
          slug: item.slug,
          title: item.title,
          slot: item.slot,
          asset_url: item.assetUrl,
          asset_version: item.assetVersion,
        },
      };
    });
  }

  private async replayOwnedPurchase(
    tx: DbTransaction,
    userId: string,
    item: CosmeticRow,
    owned: typeof userCosmetics.$inferSelect,
    idempotencyKey: string,
  ) {
    const businessRef = `cosmetic_purchase:${userId}:${item.id}`;
    const [ledgerTx] = owned.purchaseTransactionId
      ? await tx
          .select()
          .from(ledgerTransactions)
          .where(eq(ledgerTransactions.id, owned.purchaseTransactionId))
          .limit(1)
      : await tx
          .select()
          .from(ledgerTransactions)
          .where(eq(ledgerTransactions.businessRef, businessRef))
          .limit(1);

    const storedKey =
      ledgerTx && typeof ledgerTx.metadata?.idempotency_key === 'string'
        ? ledgerTx.metadata.idempotency_key
        : null;
    if (!storedKey || storedKey !== idempotencyKey) {
      return null;
    }

    const balanceAfter =
      typeof ledgerTx?.metadata?.balance_after === 'number'
        ? ledgerTx.metadata.balance_after
        : (await this.ledger.lockWallet(tx, userId)).balance;

    return {
      item: {
        id: item.id,
        slug: item.slug,
        title: item.title,
        description: item.description,
        slot: item.slot,
        price_spk: owned.priceSpkSnapshot,
        asset_url: item.assetUrl,
        asset_version: item.assetVersion,
        owned: true,
        equipped: false,
      },
      inventory_id: owned.id,
      price_spk_snapshot: owned.priceSpkSnapshot,
      transaction_id: ledgerTx?.id ?? owned.purchaseTransactionId,
      balance: balanceAfter,
    };
  }

  private parseOptionalSlot(slotRaw?: string): CosmeticSlot | null {
    if (slotRaw == null || slotRaw === '') return null;
    if (!isCosmeticSlot(slotRaw)) {
      throw new ApiException(400, 'HTTP_ERROR', 'Некорректный фильтр ячейки.');
    }
    return slotRaw;
  }

  private async loadOwnership(userId: string) {
    const ownedRows = await this.db
      .select({ itemId: userCosmetics.itemId })
      .from(userCosmetics)
      .where(eq(userCosmetics.userId, userId));
    const equippedRows = await this.db
      .select()
      .from(userEquipment)
      .where(eq(userEquipment.userId, userId));
    return {
      owned: new Set(ownedRows.map((row) => row.itemId)),
      equipped: new Set(equippedRows.map((row) => row.itemId)),
    };
  }

  private async owns(userId: string, itemId: string) {
    const [row] = await this.db
      .select({ id: userCosmetics.id })
      .from(userCosmetics)
      .where(and(eq(userCosmetics.userId, userId), eq(userCosmetics.itemId, itemId)))
      .limit(1);
    return Boolean(row);
  }

  private toCatalogItem(
    row: CosmeticRow,
    ownership: { owned: Set<string>; equipped: Set<string> },
  ) {
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      slot: row.slot,
      price_spk: row.priceSpk,
      asset_url: row.assetUrl,
      asset_version: row.assetVersion,
      sort_order: row.sortOrder,
      owned: ownership.owned.has(row.id),
      equipped: ownership.equipped.has(row.id),
    };
  }

  private isUniqueViolation(error: unknown): boolean {
    let current: unknown = error;
    while (current && typeof current === 'object') {
      if ('code' in current && (current as { code?: string }).code === '23505') {
        return true;
      }
      current = 'cause' in current ? (current as { cause?: unknown }).cause : null;
    }
    return false;
  }
}
