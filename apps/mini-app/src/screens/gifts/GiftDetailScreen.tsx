import { Star, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
  VisualAsset,
} from '../../components/ui';
import {
  DEMO_ME_USER_ID,
  getActiveListingForGift,
  getGiftById,
  GIFT_CUSTODY_STATUS_LABELS,
  MARKETPLACE_FEE_LABEL,
  RARITY_COLORS,
  RARITY_LABELS,
  useGiftsMarket,
} from '../../data/giftsMarket';
import { formatTonLabel } from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface GiftDetailScreenProps {
  giftId: string;
  listingId?: string | null;
  onBack: () => void;
  onBuy: (listingId: string) => void;
  onSell: (giftId: string) => void;
  onOffer: (listingId: string) => void;
  onSwap?: (giftId: string) => void;
}

/**
 * Экран 31: карточка Gift (unique ID, rarity, CTA покупки / продажи).
 */
export function GiftDetailScreen({
  giftId,
  listingId,
  onBack,
  onBuy,
  onSell,
  onOffer,
  onSwap,
}: GiftDetailScreenProps) {
  const state = useGiftsMarket();
  const gift = getGiftById(giftId, state);
  const listing =
    (listingId ? state.listings.find((l) => l.id === listingId) : null) ??
    getActiveListingForGift(giftId, state);

  if (!gift) {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Подарок" onBack={onBack} />
        <GlassCard>
          <p className="text-[14px] font-semibold text-[#ADB2D5]">Подарок не найден</p>
        </GlassCard>
      </div>
    );
  }

  const rarityColor = RARITY_COLORS[gift.rarity];
  const isMine = gift.ownerId === DEMO_ME_USER_ID;
  const canBuy = Boolean(listing && listing.status === 'active' && !isMine);
  const canSell = isMine && gift.status === 'ACTIVE';

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title={gift.name} onBack={onBack} />

      <GlassCard
        variant="hero"
        overflow="visible"
        className="flex flex-col items-center text-center"
        style={{
          background:
            'linear-gradient(160deg, rgba(33,32,77,0.95) 0%, rgba(17,19,47,0.98) 100%)',
        }}
      >
        <div className="relative flex w-full flex-col items-center gap-3">
          <div className="flex h-40 w-full items-center justify-center">
            <VisualAsset
              src={gift.imageSrc}
              placement="inline"
              className="h-36 w-36 object-contain"
              style={{ filter: `drop-shadow(0 0 22px ${rarityColor}99)` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <StatusBadge tone="info" label={RARITY_LABELS[gift.rarity]} />
            {gift.collectible ? <StatusBadge tone="success" label="Коллекционный" /> : null}
            {gift.limited ? <StatusBadge tone="pending" label="Лимитированный" /> : null}
          </div>
          <p className="dp-tabular text-[13px] font-bold text-[#AEE1FF]">
            Уникальный идентификатор · #{gift.telegramUniqueId}
          </p>
        </div>
      </GlassCard>

      <div className="grid grid-cols-3 gap-2">
        <MetaTile label="Владельцев" value={String(gift.ownersCount)} icon={<Users className="h-3.5 w-3.5" />} />
        <MetaTile
          label="Рейтинг"
          value={gift.rating.toFixed(1)}
          icon={<Star className="h-3.5 w-3.5 text-[#FFC94A]" />}
        />
        <MetaTile label="Статус" value={GIFT_CUSTODY_STATUS_LABELS[gift.status]} />
      </div>

      <GlassCard>
        <p className="text-[13px] leading-relaxed text-[#ADB2D5]">{gift.description}</p>
        <p className="mt-3 text-[11px] font-semibold text-[#ADB2D5]">
          Комиссия маркетплейса: {MARKETPLACE_FEE_LABEL} (не 4% игровой)
        </p>
      </GlassCard>

      {listing && listing.status === 'active' ? (
        <GlassCard variant="cyan" className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold text-[#ADB2D5]">Цена лота</p>
            <p className="dp-tabular text-[22px] font-extrabold text-[#00D1FF]">
              {formatTonLabel(listing.priceNanotons)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#ADB2D5]">Продавец · {listing.sellerName}</p>
          </div>
        </GlassCard>
      ) : null}

      {canBuy && listing ? (
        <div className="flex flex-col gap-2.5">
          <PrimaryButton
            fullWidth
            size="lg"
            onClick={() => {
              triggerHaptic('light');
              onBuy(listing.id);
            }}
          >
            Купить сейчас
          </PrimaryButton>
          <SecondaryButton
            fullWidth
            onClick={() => {
              triggerHaptic('light');
              onOffer(listing.id);
            }}
          >
            Сделать предложение
          </SecondaryButton>
        </div>
      ) : null}

      {!isMine && gift.status === 'ACTIVE' && onSwap ? (
        <SecondaryButton
          fullWidth
          onClick={() => {
            triggerHaptic('light');
            onSwap(gift.id);
          }}
        >
          Предложить обмен
        </SecondaryButton>
      ) : null}

      {canSell ? (
        <PrimaryButton
          fullWidth
          size="lg"
          onClick={() => {
            triggerHaptic('light');
            onSell(gift.id);
          }}
        >
          Выставить на продажу
        </PrimaryButton>
      ) : null}

      {isMine && gift.status !== 'ACTIVE' ? (
        <GlassCard>
          <p className="text-[13px] font-semibold text-[#AEE1FF]">
            Подарок заблокирован статусом «{GIFT_CUSTODY_STATUS_LABELS[gift.status]}». Параллельные сделки и вывод запрещены.
          </p>
        </GlassCard>
      ) : null}
    </div>
  );
}

function MetaTile({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-[#7A4DFF]/30 bg-[#171B3E]/85 px-2.5 py-3 text-center">
      {icon ? <div className="mb-1 flex justify-center text-[#ADB2D5]">{icon}</div> : null}
      <p className="dp-tabular text-[14px] font-extrabold text-[#F8F9FF]">{value}</p>
      <p className="mt-0.5 text-[10px] font-semibold text-[#ADB2D5]">{label}</p>
    </div>
  );
}
