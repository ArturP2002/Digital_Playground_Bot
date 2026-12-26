import { Package } from 'lucide-react';
import { useState } from 'react';
import {
  GiftCard,
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
  VisualAsset,
} from '../../components/ui';
import {
  getGiftById,
  getMyInventory,
  GIFT_CUSTODY_STATUS_LABELS,
  toggleFavoriteGift,
  useDemoGifts,
} from '../../data/demoGifts';
import { triggerHaptic } from '../../lib/telegram';
import { GiftsSubNav, type GiftsHubTab } from './GiftsSubNav';

export interface GiftInventoryScreenProps {
  onOpenHub: (tab: GiftsHubTab) => void;
  onOpenGift: (giftId: string) => void;
  onSellGift: (giftId: string) => void;
  /** Фокус на конкретный экземпляр (детали). */
  focusedGiftId?: string | null;
  onBackFromDetail?: () => void;
}

/**
 * Экран 37: инвентарь — каждый Gift отдельной карточкой (unique ID, без x2).
 */
export function GiftInventoryScreen({
  onOpenHub,
  onOpenGift,
  onSellGift,
  focusedGiftId,
  onBackFromDetail,
}: GiftInventoryScreenProps) {
  const state = useDemoGifts();
  const inventory = getMyInventory(state);
  const [filter, setFilter] = useState<'all' | 'active' | 'listed'>('all');

  if (focusedGiftId) {
    return (
      <InventoryDetail
        giftId={focusedGiftId}
        onBack={onBackFromDetail ?? (() => onOpenHub('inventory'))}
        onSell={() => onSellGift(focusedGiftId)}
      />
    );
  }

  const filtered = inventory.filter((g) => {
    if (filter === 'active') return g.status === 'ACTIVE';
    if (filter === 'listed') return g.status === 'LISTED' || g.status === 'AUCTION';
    return true;
  });

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-3.5 px-4 pt-3 pb-4">
      <header>
        <h1 className="text-[24px] font-extrabold tracking-tight text-[#F8F9FF]">
          Мои подарки
        </h1>
        <p className="mt-0.5 text-[12px] text-[#ADB2D5]">
          {inventory.length} экз. · каждый со своим уникальным идентификатором
        </p>
      </header>

      <GiftsSubNav active="inventory" onSelect={onOpenHub} />

      <div className="flex gap-2">
        {(
          [
            { id: 'all' as const, label: 'Все' },
            { id: 'active' as const, label: 'Свободные' },
            { id: 'listed' as const, label: 'В сделках' },
          ] as const
        ).map((item) => {
          const active = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setFilter(item.id);
              }}
              className={[
                'min-h-10 flex-1 rounded-full border text-[11px] font-bold cursor-pointer',
                active
                  ? 'border-[#7A4DFF] bg-[#7A4DFF]/25 text-[#F8F9FF]'
                  : 'border-[#7A4DFF]/30 text-[#ADB2D5]',
              ].join(' ')}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <GlassCard className="py-10 text-center">
          <Package className="mx-auto h-8 w-8 text-[#ADB2D5]" />
          <p className="mt-2 text-[14px] font-bold text-[#F8F9FF]">Инвентарь пуст</p>
          <p className="mt-1 text-[12px] text-[#ADB2D5]">
            Купите подарок на маркетплейсе — он появится здесь как отдельный экземпляр.
          </p>
          <PrimaryButton className="mt-4" fullWidth onClick={() => onOpenHub('catalog')}>
            Открыть каталог
          </PrimaryButton>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {filtered.map((gift) => (
            <GiftCard
              key={gift.id}
              gift={gift}
              favorite={state.favoriteGiftIds.includes(gift.id)}
              onFavoriteToggle={() => {
                triggerHaptic('light');
                toggleFavoriteGift(gift.id);
              }}
              onClick={() => {
                triggerHaptic('light');
                onOpenGift(gift.id);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function InventoryDetail({
  giftId,
  onBack,
  onSell,
}: {
  giftId: string;
  onBack: () => void;
  onSell: () => void;
}) {
  const state = useDemoGifts();
  const gift = getGiftById(giftId, state);

  if (!gift) {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Инвентарь" onBack={onBack} />
        <GlassCard>
          <p className="text-[14px] text-[#ADB2D5]">Подарок не найден</p>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title={gift.name} onBack={onBack} />

      <GlassCard variant="hero" className="flex flex-col items-center text-center">
        <VisualAsset src={gift.imageSrc} placement="inline" className="h-32 w-32 object-contain" />
        <p className="mt-3 text-[18px] font-extrabold text-[#F8F9FF]">{gift.name}</p>
        <p className="dp-tabular mt-1 text-[14px] font-bold text-[#AEE1FF]">
          Идентификатор подарка · #{gift.telegramUniqueId}
        </p>
        <StatusBadge
          tone={gift.status === 'ACTIVE' ? 'success' : 'pending'}
          label={GIFT_CUSTODY_STATUS_LABELS[gift.status]}
          className="mt-2"
        />
      </GlassCard>

      <GlassCard>
        <p className="text-[12px] font-semibold text-[#ADB2D5]">
          Экземпляр учитывается отдельно. Одинаковые названия не объединяются.
        </p>
        <div className="mt-3 space-y-2 text-[13px]">
          <Row label="Статус хранения" value={GIFT_CUSTODY_STATUS_LABELS[gift.status]} />
          <Row label="Рейтинг" value={gift.rating.toFixed(1)} />
        </div>
      </GlassCard>

      {gift.status === 'ACTIVE' ? (
        <PrimaryButton fullWidth size="lg" onClick={onSell}>
          Выставить на продажу
        </PrimaryButton>
      ) : (
        <SecondaryButton fullWidth disabled>
          Заблокирован ({GIFT_CUSTODY_STATUS_LABELS[gift.status]})
        </SecondaryButton>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#7A4DFF]/15 py-2 last:border-0">
      <span className="text-[#ADB2D5]">{label}</span>
      <span className="dp-tabular font-bold text-[#F8F9FF]">{value}</span>
    </div>
  );
}
