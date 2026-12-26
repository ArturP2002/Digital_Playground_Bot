import type { CosmeticItem, CosmeticSlot } from './api';

export const COSMETIC_ASSET_VERSION = 6;

export type CosmeticRarity = 'common' | 'rare' | 'epic' | 'legendary';

export const COSMETIC_RARITY_LABELS: Record<CosmeticRarity, string> = {
  common: 'Обычный',
  rare: 'Редкий',
  epic: 'Эпический',
  legendary: 'Легендарный',
};

export const COSMETIC_RARITY_COLORS: Record<CosmeticRarity, string> = {
  common: '#AEE1FF',
  rare: '#00D1FF',
  epic: '#FF4DCE',
  legendary: '#FFD66B',
};

const SLUG_RARITY: Record<string, CosmeticRarity> = {
  'cyan-frame': 'rare',
  'neon-frame': 'rare',
  'rocket-badge': 'rare',
  'gold-frame': 'epic',
  'legend-title': 'epic',
  'spark-aura': 'epic',
  'rocket-effect': 'epic',
  'vip-crown': 'legendary',
  'light-wings': 'legendary',
};

export function cosmeticAssetUrl(
  url?: string | null,
  fallback = '/assets/spark/spk-coin.svg?v=2',
): string {
  const src = url?.trim() || fallback;
  if (src.includes('?')) return src;
  return `${src}?v=${COSMETIC_ASSET_VERSION}`;
}

export function cosmeticRarity(item: Pick<CosmeticItem, 'slug' | 'price_spk'>): CosmeticRarity {
  const known = SLUG_RARITY[item.slug];
  if (known) return known;
  if (item.price_spk >= 1000) return 'legendary';
  if (item.price_spk >= 500) return 'epic';
  if (item.price_spk >= 300) return 'rare';
  return 'common';
}

export function cosmeticSlotAccent(slot: CosmeticSlot): string {
  if (slot === 'avatar_frame') return '#00D1FF';
  if (slot === 'badge') return '#FFD66B';
  if (slot === 'profile_effect') return '#FF4DCE';
  return '#C4ABFF';
}
