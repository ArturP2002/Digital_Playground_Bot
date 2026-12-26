import type { CSSProperties } from 'react';
import type { CosmeticItem } from '../../lib/api';
import {
  COSMETIC_RARITY_COLORS,
  cosmeticAssetUrl,
  cosmeticRarity,
} from '../../lib/cosmeticVisuals';

export interface CosmeticArtProps {
  item?: Pick<CosmeticItem, 'asset_url' | 'slug' | 'price_spk' | 'title'> | null;
  src?: string | null;
  alt?: string;
  size?: number;
  className?: string;
}

/**
 * Витринный ассет улучшения: без квадратной подложки, с неоновым glow редкости.
 */
export function CosmeticArt({
  item,
  src,
  alt = '',
  size = 96,
  className = '',
}: CosmeticArtProps) {
  const rarity = item ? cosmeticRarity(item) : 'rare';
  const color = COSMETIC_RARITY_COLORS[rarity];
  const style: CSSProperties = {
    width: size,
    height: size,
    filter: `drop-shadow(0 0 14px ${color}88)`,
  };

  return (
    <img
      src={cosmeticAssetUrl(src ?? item?.asset_url)}
      alt={alt}
      aria-hidden={alt === ''}
      className={`object-contain ${className}`}
      style={style}
      draggable={false}
    />
  );
}
