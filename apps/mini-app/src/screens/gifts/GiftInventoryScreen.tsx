import { Package } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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
  isGiftsLive,
  marketCancelDeposit,
  marketCancelWithdrawal,
  marketDepositGift,
  marketListWithdrawals,
  marketWithdrawGift,
  useGiftsMarket,
  getGiftsCustodyMeta,
} from '../../data/giftsMarket';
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
  const state = useGiftsMarket();
  const inventory = getMyInventory(state);
  const [filter, setFilter] = useState<'all' | 'active' | 'listed'>('all');
  const [depositId, setDepositId] = useState('');
  const [depositNotice, setDepositNotice] = useState<string | null>(null);
  const [openDepositId, setOpenDepositId] = useState<string | null>(null);
  const depositSubmittingRef = useRef(false);
  const live = isGiftsLive();
  const custody = getGiftsCustodyMeta();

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

      {live ? (
        <GlassCard className="flex flex-col gap-2">
          <p className="text-[12px] font-semibold text-[#ADB2D5]">
            {custody?.deposit_instruction ??
              'Передайте уникальный Gift кастодиану. Зачисление только после серверной проверки.'}
          </p>
          <input
            value={depositId}
            onChange={(event) => setDepositId(event.target.value)}
            placeholder="Уникальный ID, например PlushPepe-1"
            className="h-11 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F] px-3 text-[13px] font-semibold text-[#F8F9FF] outline-none"
          />
          <PrimaryButton
            fullWidth
            onClick={() => {
              if (depositSubmittingRef.current) return;
              depositSubmittingRef.current = true;
              void marketDepositGift(depositId.trim()).then((result) => {
                depositSubmittingRef.current = false;
                if (result.ok) setOpenDepositId(result.data.id);
                setDepositNotice(
                  result.ok
                    ? result.data.status === 'manual_review'
                      ? result.data.last_error || 'Заявка ушла на ручную проверку'
                      : `Статус депозита: ${result.data.status}`
                    : result.message || 'Не удалось создать заявку',
                );
              });
            }}
          >
            Запросить депозит
          </PrimaryButton>
          {openDepositId ? (
            <SecondaryButton
              fullWidth
              onClick={() => {
                void marketCancelDeposit(openDepositId).then((result) => {
                  setDepositNotice(
                    result.ok ? 'Заявка на депозит отменена' : result.message || 'Не удалось отменить заявку',
                  );
                  if (result.ok) setOpenDepositId(null);
                });
              }}
            >
              Отменить заявку на депозит
            </SecondaryButton>
          ) : null}
          {depositNotice ? <p className="text-[12px] text-[#AEE1FF]">{depositNotice}</p> : null}
        </GlassCard>
      ) : null}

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
  const state = useGiftsMarket();
  const gift = getGiftById(giftId, state);
  const [withdrawNotice, setWithdrawNotice] = useState<string | null>(null);
  const [openWithdrawalId, setOpenWithdrawalId] = useState<string | null>(null);
  const [canCancelWithdrawal, setCanCancelWithdrawal] = useState(false);
  const withdrawSubmittingRef = useRef(false);

  useEffect(() => {
    if (!isGiftsLive()) return;
    void marketListWithdrawals()
      .then((rows) => {
        const open = rows.find(
          (row) =>
            row.gift_id === giftId &&
            (row.status === 'locked' || row.status === 'manual_review' || row.status === 'transferring'),
        );
        setOpenWithdrawalId(open?.id ?? null);
        setCanCancelWithdrawal(Boolean(open && !open.transfer_attempted && open.status !== 'transferring'));
      })
      .catch(() => {
        setOpenWithdrawalId(null);
        setCanCancelWithdrawal(false);
      });
  }, [giftId, gift?.status]);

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
        <>
          <PrimaryButton fullWidth size="lg" onClick={onSell}>
            Выставить на продажу
          </PrimaryButton>
          {isGiftsLive() ? (
            <SecondaryButton
              fullWidth
              onClick={() => {
                if (withdrawSubmittingRef.current) return;
                withdrawSubmittingRef.current = true;
                void marketWithdrawGift(gift.id).then((result) => {
                  withdrawSubmittingRef.current = false;
                  if (result.ok) {
                    setOpenWithdrawalId(result.data.id);
                    setCanCancelWithdrawal(!result.data.transfer_attempted);
                  }
                  setWithdrawNotice(
                    result.ok
                      ? result.data.status === 'manual_review'
                        ? result.data.last_error || 'Вывод ушёл на ручную проверку'
                        : `Статус вывода: ${result.data.status}`
                      : result.message || 'Вывод недоступен',
                  );
                });
              }}
            >
              Вывести из custody
            </SecondaryButton>
          ) : null}
          {withdrawNotice ? <p className="text-[12px] text-[#AEE1FF]">{withdrawNotice}</p> : null}
        </>
      ) : (
        <>
          <SecondaryButton fullWidth disabled>
            Заблокирован ({GIFT_CUSTODY_STATUS_LABELS[gift.status]})
          </SecondaryButton>
          {isGiftsLive() && canCancelWithdrawal && openWithdrawalId ? (
            <SecondaryButton
              fullWidth
              onClick={() => {
                void marketCancelWithdrawal(openWithdrawalId).then((result) => {
                  setWithdrawNotice(
                    result.ok ? 'Вывод отменён, подарок снова свободен' : result.message || 'Не удалось отменить вывод',
                  );
                  if (result.ok) {
                    setOpenWithdrawalId(null);
                    setCanCancelWithdrawal(false);
                  }
                });
              }}
            >
              Отменить вывод
            </SecondaryButton>
          ) : null}
          {withdrawNotice ? <p className="text-[12px] text-[#AEE1FF]">{withdrawNotice}</p> : null}
        </>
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
