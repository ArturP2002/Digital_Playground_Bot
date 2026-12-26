import { Inject, Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { ApiException } from '../common/api';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { cosmetics, spkPackages } from '../db/schema';
import type { AuthenticatedAdmin } from './admin-auth.service';
import { AdminAuditService } from './admin-audit.service';
import type { AdminCosmeticUpsertDto, AdminPackageUpsertDto } from './admin.dto';

@Injectable()
export class AdminCatalogService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(AdminAuditService) private readonly audit: AdminAuditService,
  ) {}

  async listPackages() {
    const rows = await this.db.select().from(spkPackages).orderBy(asc(spkPackages.sortOrder), asc(spkPackages.spkAmount));
    return rows.map((row) => this.toPackage(row));
  }

  async createPackage(actor: AuthenticatedAdmin, input: AdminPackageUpsertDto, ip?: string) {
    try {
      const [created] = await this.db
        .insert(spkPackages)
        .values({
          sku: input.sku.trim().toLowerCase(),
          title: input.title.trim(),
          description: input.description?.trim() || null,
          spkAmount: input.spk_amount,
          starsPrice: input.stars_price,
          imageUrl: input.image_url?.trim() || null,
          isFeatured: Boolean(input.is_featured),
          status: 'draft',
          sortOrder: input.sort_order ?? 0,
        })
        .returning();
      await this.audit.record({
        adminUserId: actor.id,
        action: 'spk.package.create',
        resource: 'spk_package',
        resourceId: created.id,
        payload: { sku: created.sku, spk_amount: created.spkAmount, stars_price: created.starsPrice },
        ip,
      });
      return this.toPackage(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiException(409, 'DUPLICATE_REQUEST', 'Пакет с таким артикулом уже существует.');
      }
      throw error;
    }
  }

  async updatePackage(actor: AuthenticatedAdmin, id: string, input: AdminPackageUpsertDto, ip?: string) {
    const [existing] = await this.db.select().from(spkPackages).where(eq(spkPackages.id, id)).limit(1);
    if (!existing) {
      throw new ApiException(404, 'HTTP_ERROR', 'Пакет не найден.');
    }
    let updated;
    try {
      [updated] = await this.db
        .update(spkPackages)
        .set({
          sku: input.sku.trim().toLowerCase(),
          title: input.title.trim(),
          description: input.description?.trim() || null,
          spkAmount: input.spk_amount,
          starsPrice: input.stars_price,
          imageUrl: input.image_url?.trim() || null,
          isFeatured: Boolean(input.is_featured),
          sortOrder: input.sort_order ?? existing.sortOrder,
          updatedAt: new Date(),
        })
        .where(eq(spkPackages.id, id))
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiException(409, 'DUPLICATE_REQUEST', 'Пакет с таким артикулом уже существует.');
      }
      throw error;
    }
    if (!updated) {
      throw new ApiException(404, 'HTTP_ERROR', 'Пакет не найден.');
    }
    await this.audit.record({
      adminUserId: actor.id,
      action: 'spk.package.update',
      resource: 'spk_package',
      resourceId: id,
      payload: {
        previous: { spk_amount: existing.spkAmount, stars_price: existing.starsPrice },
        next: { spk_amount: updated.spkAmount, stars_price: updated.starsPrice },
        note: 'Цены уже созданных заказов Stars остаются в снимке и не пересчитываются.',
      },
      ip,
    });
    return this.toPackage(updated);
  }

  async setPackageStatus(
    actor: AuthenticatedAdmin,
    id: string,
    status: 'draft' | 'published' | 'archived',
    ip?: string,
  ) {
    const [existing] = await this.db.select().from(spkPackages).where(eq(spkPackages.id, id)).limit(1);
    if (!existing) {
      throw new ApiException(404, 'HTTP_ERROR', 'Пакет не найден.');
    }
    const [updated] = await this.db
      .update(spkPackages)
      .set({ status, updatedAt: new Date() })
      .where(eq(spkPackages.id, id))
      .returning();
    await this.audit.record({
      adminUserId: actor.id,
      action: 'spk.package.status',
      resource: 'spk_package',
      resourceId: id,
      payload: { previous: existing.status, next: status },
      ip,
    });
    return this.toPackage(updated);
  }

  async listCosmetics() {
    const rows = await this.db.select().from(cosmetics).orderBy(asc(cosmetics.sortOrder), asc(cosmetics.priceSpk));
    return rows.map((row) => this.toCosmetic(row));
  }

  async createCosmetic(actor: AuthenticatedAdmin, input: AdminCosmeticUpsertDto, ip?: string) {
    try {
      const [created] = await this.db
        .insert(cosmetics)
        .values({
          slug: input.slug.trim().toLowerCase(),
          title: input.title.trim(),
          description: input.description?.trim() || null,
          slot: input.slot,
          priceSpk: input.price_spk,
          assetUrl: input.asset_url?.trim() || null,
          status: 'draft',
          sortOrder: input.sort_order ?? 0,
        })
        .returning();
      await this.audit.record({
        adminUserId: actor.id,
        action: 'spk.cosmetic.create',
        resource: 'cosmetic',
        resourceId: created.id,
        payload: { slug: created.slug, price_spk: created.priceSpk, slot: created.slot },
        ip,
      });
      return this.toCosmetic(created);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiException(409, 'DUPLICATE_REQUEST', 'Предмет с таким кодом уже существует.');
      }
      throw error;
    }
  }

  async updateCosmetic(actor: AuthenticatedAdmin, id: string, input: AdminCosmeticUpsertDto, ip?: string) {
    const [existing] = await this.db.select().from(cosmetics).where(eq(cosmetics.id, id)).limit(1);
    if (!existing) {
      throw new ApiException(404, 'HTTP_ERROR', 'Предмет не найден.');
    }
    let updated;
    try {
      [updated] = await this.db
        .update(cosmetics)
        .set({
          slug: input.slug.trim().toLowerCase(),
          title: input.title.trim(),
          description: input.description?.trim() || null,
          slot: input.slot,
          priceSpk: input.price_spk,
          assetUrl: input.asset_url?.trim() || null,
          assetVersion: input.asset_url && input.asset_url !== existing.assetUrl ? existing.assetVersion + 1 : existing.assetVersion,
          sortOrder: input.sort_order ?? existing.sortOrder,
          updatedAt: new Date(),
        })
        .where(eq(cosmetics.id, id))
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiException(409, 'DUPLICATE_REQUEST', 'Предмет с таким кодом уже существует.');
      }
      throw error;
    }
    if (!updated) {
      throw new ApiException(404, 'HTTP_ERROR', 'Предмет не найден.');
    }
    await this.audit.record({
      adminUserId: actor.id,
      action: 'spk.cosmetic.update',
      resource: 'cosmetic',
      resourceId: id,
      payload: {
        previous_price_spk: existing.priceSpk,
        next_price_spk: updated.priceSpk,
        note: 'Уже купленные предметы хранят снимок цены в SPARK.',
      },
      ip,
    });
    return this.toCosmetic(updated);
  }

  async setCosmeticStatus(
    actor: AuthenticatedAdmin,
    id: string,
    status: 'draft' | 'published' | 'archived',
    ip?: string,
  ) {
    const [existing] = await this.db.select().from(cosmetics).where(eq(cosmetics.id, id)).limit(1);
    if (!existing) {
      throw new ApiException(404, 'HTTP_ERROR', 'Предмет не найден.');
    }
    const [updated] = await this.db
      .update(cosmetics)
      .set({ status, updatedAt: new Date() })
      .where(eq(cosmetics.id, id))
      .returning();
    await this.audit.record({
      adminUserId: actor.id,
      action: 'spk.cosmetic.status',
      resource: 'cosmetic',
      resourceId: id,
      payload: { previous: existing.status, next: status },
      ip,
    });
    return this.toCosmetic(updated);
  }

  private toPackage(row: typeof spkPackages.$inferSelect) {
    return {
      id: row.id,
      sku: row.sku,
      title: row.title,
      description: row.description,
      spk_amount: row.spkAmount,
      stars_price: row.starsPrice,
      image_url: row.imageUrl,
      is_featured: row.isFeatured,
      status: row.status,
      sort_order: row.sortOrder,
      updated_at: row.updatedAt.toISOString(),
    };
  }

  private toCosmetic(row: typeof cosmetics.$inferSelect) {
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      description: row.description,
      slot: row.slot,
      price_spk: row.priceSpk,
      asset_url: row.assetUrl,
      asset_version: row.assetVersion,
      status: row.status,
      sort_order: row.sortOrder,
      updated_at: row.updatedAt.toISOString(),
    };
  }
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  while (current && typeof current === 'object') {
    if ('code' in current && (current as { code?: string }).code === '23505') {
      return true;
    }
    current = 'cause' in current ? (current as { cause?: unknown }).cause : null;
  }
  return false;
}
