import type { CosmeticItem } from '../../lib/api';
import { COSMETIC_SLOT_LABELS, formatSpk } from '../../lib/sparkFormat';
import {
  COSMETIC_RARITY_COLORS,
  COSMETIC_RARITY_LABELS,
  cosmeticRarity,
} from '../../lib/cosmeticVisuals';
import { CosmeticArt } from './CosmeticArt';

export interface CosmeticShopCardProps {
  item: CosmeticItem;
  onClick: () => void;
}

/**
 * Карточка витрины SPARK: редкость, слот, цена или статус владения.
 */
export function CosmeticShopCard({ item, onClick }: CosmeticShopCardProps) {
  const rarity = cosmeticRarity(item);
  const color = COSMETIC_RARITY_COLORS[rarity];
  const status = item.equipped ? 'Применено' : item.owned ? 'Куплено' : formatSpk(item.price_spk);

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col overflow-hidden rounded-[20px] border bg-[#171B3E]/92 text-left cursor-pointer transition-transform active:scale-[0.98]"
      style={{
        borderColor: `${color}66`,
        boxShadow: `0 12px 28px -16px ${color}77`,
      }}
    >
      <div className="relative isolate flex aspect-square items-center justify-center bg-gradient-to-b from-[#21204D]/70 to-[#11132F]/80 p-3">
        <CosmeticArt item={item} size={92} />
        <span
          className="absolute left-2 top-2 rounded-full border px-2 py-0.5 text-[10px] font-bold backdrop-blur-sm"
          style={{
            borderColor: `${color}66`,
            background: 'rgba(11, 15, 36, 0.82)',
            color,
          }}
        >
          {COSMETIC_RARITY_LABELS[rarity]}
        </span>
        {item.owned ? (
          <span className="absolute right-2 top-2 rounded-full border border-[#24E5B5]/40 bg-[#0B0F24]/85 px-2 py-0.5 text-[10px] font-bold text-[#24E5B5]">
            {item.equipped ? 'Надето' : 'Есть'}
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3 pt-2.5">
        <p className="line-clamp-2 text-[13px] font-extrabold text-[#F8F9FF]">{item.title}</p>
        <p className="text-[11px] text-[#ADB2D5]">{COSMETIC_SLOT_LABELS[item.slot]}</p>
        <p
          className={`dp-tabular mt-auto pt-1 text-[13px] font-extrabold ${
            item.owned ? 'text-[#24E5B5]' : 'text-[#AEE1FF]'
          }`}
        >
          {status}
        </p>
      </div>
    </button>
  );
}
