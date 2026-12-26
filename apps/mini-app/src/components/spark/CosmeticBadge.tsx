import type { CosmeticItem } from '../../lib/api';
import { cosmeticAssetUrl } from '../../lib/cosmeticVisuals';

export interface CosmeticBadgeProps {
  item: CosmeticItem | null | undefined;
  className?: string;
}

/**
 * Экипированный бейдж SPARK рядом с именем игрока.
 */
export function CosmeticBadge({ item, className = '' }: CosmeticBadgeProps) {
  if (!item) return null;

  return (
    <span
      className={[
        'inline-flex max-w-full items-center gap-1 rounded-full border border-[#FFC94A]/40 bg-[#FFC94A]/15 px-2 py-0.5 text-[10px] font-bold tracking-wide text-[#FFD66B]',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      title={item.title}
    >
      {item.asset_url ? (
        <img
          src={cosmeticAssetUrl(item.asset_url)}
          alt=""
          className="h-4 w-4 object-contain"
        />
      ) : null}
      <span className="truncate">{item.title}</span>
    </span>
  );
}
