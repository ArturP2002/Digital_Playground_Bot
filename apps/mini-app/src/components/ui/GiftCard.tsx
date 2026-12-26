import { Heart, Star } from 'lucide-react';
import type { DemoGift, GiftRarity } from '../../data/demoGifts';
import { RARITY_COLORS, RARITY_LABELS } from '../../data/demoGifts';
import { formatTonLabel } from '../../lib/nanotons';
import { VisualAsset } from './VisualAsset';

export interface GiftCardProps {
  gift: DemoGift;
  /** Цена лота; без цены — карточка инвентаря. */
  priceNanotons?: number;
  favorite?: boolean;
  onFavoriteToggle?: () => void;
  onClick?: () => void;
  /** Компактная подпись unique ID (обязательна для уникальности). */
  showUniqueId?: boolean;
  className?: string;
}

/** Короткие бейджи для узкой сетки 2 колонки. */
const RARITY_BADGE_LABELS: Record<GiftRarity, string> = {
  common: 'Обычный',
  rare: 'Редкий',
  epic: 'Эпический',
  legendary: 'Легендарный',
};

/**
 * Карточка Gift (UI Kit): один экземпляр = один unique ID, без стака xN.
 * Ассет под бейджем/избранным (z-index), чтобы glow не перекрывал контролы.
 */
export function GiftCard({
  gift,
  priceNanotons,
  favorite = false,
  onFavoriteToggle,
  onClick,
  showUniqueId = true,
  className = '',
}: GiftCardProps) {
  const rarityColor = RARITY_COLORS[gift.rarity as GiftRarity];
  const interactive = Boolean(onClick);

  return (
    <article
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        interactive
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      className={[
        'relative flex flex-col overflow-hidden rounded-[20px] border bg-[#171B3E]/92',
        interactive ? 'cursor-pointer transition-transform active:scale-[0.98]' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        borderColor: `${rarityColor}55`,
        boxShadow: `0 12px 28px -16px ${rarityColor}66`,
      }}
    >
      <div className="relative isolate flex aspect-square items-center justify-center overflow-hidden bg-gradient-to-b from-[#21204D]/80 to-[#11132F]/95 p-3">
        {/* z-0: картинка и glow строго под бейджем и сердцем */}
        <VisualAsset
          src={gift.imageSrc}
          placement="inline"
          className="pointer-events-none relative z-0 h-[56%] w-[56%] object-contain"
          style={{ filter: `drop-shadow(0 0 12px ${rarityColor}66)` }}
        />

        <span
          title={RARITY_LABELS[gift.rarity]}
          className="absolute left-2 top-2 z-20 max-w-[calc(100%-3.25rem)] truncate rounded-full border px-2 py-0.5 text-[10px] font-bold backdrop-blur-sm"
          style={{
            borderColor: `${rarityColor}66`,
            background: 'rgba(11, 15, 36, 0.82)',
            color: rarityColor,
          }}
        >
          {RARITY_BADGE_LABELS[gift.rarity]}
        </span>

        {onFavoriteToggle ? (
          <button
            type="button"
            aria-label={favorite ? 'Убрать из избранного' : 'В избранное'}
            aria-pressed={favorite}
            onClick={(event) => {
              event.stopPropagation();
              onFavoriteToggle();
            }}
            className="absolute right-2 top-2 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-[#7A4DFF]/45 bg-[#0B0F24]/88 text-[#F8F9FF] shadow-[0_2px_10px_rgba(0,0,0,0.45)] backdrop-blur-sm cursor-pointer active:scale-95"
          >
            <Heart
              className="h-4 w-4"
              fill={favorite ? '#FF4DCE' : 'none'}
              stroke={favorite ? '#FF4DCE' : 'currentColor'}
            />
          </button>
        ) : null}
      </div>

      <div className="relative z-10 flex flex-1 flex-col gap-1 p-3 pt-2.5">
        <h3 className="truncate text-[14px] font-extrabold text-[#F8F9FF]">{gift.name}</h3>
        {showUniqueId ? (
          <p className="dp-tabular truncate text-[11px] font-semibold text-[#ADB2D5]">
            #{gift.telegramUniqueId}
          </p>
        ) : null}

        <div className="mt-auto flex items-end justify-between gap-2 pt-1.5">
          {priceNanotons != null ? (
            <p className="dp-tabular text-[14px] font-extrabold text-[#00D1FF]">
              {formatTonLabel(priceNanotons)}
            </p>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#ADB2D5]">
              <Star className="h-3 w-3 text-[#FFC94A]" />
              {gift.rating.toFixed(1)}
            </span>
          )}
          {gift.limited ? (
            <span className="shrink-0 rounded-full border border-[#FF4DCE]/35 bg-[#FF4DCE]/12 px-1.5 py-0.5 text-[9px] font-bold text-[#FF4DCE]">
              Лимит
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}
