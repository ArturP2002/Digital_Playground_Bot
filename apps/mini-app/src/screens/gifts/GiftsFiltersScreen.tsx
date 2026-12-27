import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
} from '../../components/ui';
import {
  listCatalogListings,
  resetGiftFilters,
  setGiftFilters,
  useGiftsMarket,
  type GiftRarity,
  type GiftSort,
} from '../../data/giftsMarket';
import {
  demoTonLiteralToNanotons,
  formatNanotons,
  nanotonsToInputString,
  parseTonInputToNanotons,
} from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface GiftsFiltersScreenProps {
  onBack: () => void;
  onApply: () => void;
}

const RARITIES: Array<{ id: GiftRarity | 'all'; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'common', label: 'Обычный' },
  { id: 'rare', label: 'Редкий' },
  { id: 'epic', label: 'Эпический' },
  { id: 'legendary', label: 'Легендарный' },
];

const SORTS: Array<{ id: GiftSort; label: string }> = [
  { id: 'popularity', label: 'По популярности' },
  { id: 'price_asc', label: 'Цена ↑' },
  { id: 'price_desc', label: 'Цена ↓' },
  { id: 'newest', label: 'Сначала новые' },
];

/**
 * Экран 30: фильтры и сортировка каталога.
 */
export function GiftsFiltersScreen({ onBack, onApply }: GiftsFiltersScreenProps) {
  const giftsState = useGiftsMarket();
  const { filters } = giftsState;
  const matchCount = listCatalogListings(giftsState).length;

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Фильтры" onBack={onBack} />

      <GlassCard>
        <p className="text-[13px] font-bold text-[#F8F9FF]">Редкость</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {RARITIES.map((item) => {
            const active = filters.rarity === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setGiftFilters({ rarity: item.id });
                }}
                className={[
                  'rounded-full border px-3 py-1.5 text-[12px] font-bold cursor-pointer',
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
      </GlassCard>

      <GlassCard>
        <p className="text-[13px] font-bold text-[#F8F9FF]">Цена, TON</p>
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-[#ADB2D5]">От</span>
            <input
              inputMode="decimal"
              value={nanotonsToInputString(filters.minPriceNanotons)}
              onChange={(event) => {
                const parsed = parseTonInputToNanotons(event.target.value);
                if (parsed != null) setGiftFilters({ minPriceNanotons: parsed });
                if (event.target.value.trim() === '') {
                  setGiftFilters({ minPriceNanotons: 0 });
                }
              }}
              className="dp-tabular h-11 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F]/80 px-3 text-[14px] font-bold text-[#F8F9FF] outline-none"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-[#ADB2D5]">До</span>
            <input
              inputMode="decimal"
              value={nanotonsToInputString(filters.maxPriceNanotons)}
              onChange={(event) => {
                const parsed = parseTonInputToNanotons(event.target.value);
                if (parsed != null) setGiftFilters({ maxPriceNanotons: parsed });
              }}
              className="dp-tabular h-11 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F]/80 px-3 text-[14px] font-bold text-[#F8F9FF] outline-none"
            />
          </label>
        </div>
        <p className="mt-2 text-[11px] text-[#ADB2D5]">
          Диапазон демо: 0 … {formatNanotons(demoTonLiteralToNanotons('50'))} TON
        </p>
      </GlassCard>

      <GlassCard>
        <p className="text-[13px] font-bold text-[#F8F9FF]">Сортировка</p>
        <div className="mt-2.5 flex flex-col gap-2">
          {SORTS.map((item) => {
            const active = filters.sort === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setGiftFilters({ sort: item.id });
                }}
                className={[
                  'flex min-h-11 items-center justify-between rounded-2xl border px-3 text-[13px] font-semibold cursor-pointer',
                  active
                    ? 'border-[#00D1FF]/50 bg-[#00D1FF]/10 text-[#F8F9FF]'
                    : 'border-[#7A4DFF]/25 text-[#ADB2D5]',
                ].join(' ')}
              >
                {item.label}
                {active ? <span className="text-[#00D1FF]">✓</span> : null}
              </button>
            );
          })}
        </div>
      </GlassCard>

      <GlassCard className="flex flex-col gap-3">
        <ToggleRow
          label="Только в наличии"
          checked={filters.inStockOnly}
          onChange={(checked) => setGiftFilters({ inStockOnly: checked })}
        />
        <ToggleRow
          label="Только коллекционные"
          checked={filters.collectibleOnly}
          onChange={(checked) => setGiftFilters({ collectibleOnly: checked })}
        />
      </GlassCard>

      <PrimaryButton fullWidth onClick={onApply}>
        Применить ({matchCount})
      </PrimaryButton>
      <SecondaryButton
        fullWidth
        onClick={() => {
          resetGiftFilters();
          triggerHaptic('light');
        }}
      >
        Сбросить
      </SecondaryButton>

      <p className="text-center text-[11px] text-[#ADB2D5]">
        По умолчанию: редкость «все», сортировка «популярность»
      </p>
    </div>
  );
}

const TOGGLE_THUMB_PX = 22;
const TOGGLE_TRACK_PAD_PX = 3;
/** Смещение ползунка во включённом состоянии: track 48px − pad − thumb. */
const TOGGLE_ON_TRANSLATE_PX = 48 - TOGGLE_TRACK_PAD_PX * 2 - TOGGLE_THUMB_PX;

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => {
        triggerHaptic('light');
        onChange(!checked);
      }}
      className="flex min-h-11 w-full items-center justify-between gap-3 cursor-pointer"
    >
      <span className="min-w-0 flex-1 text-left text-[13px] font-semibold text-[#F8F9FF]">
        {label}
      </span>
      <span
        aria-hidden="true"
        className={[
          'relative isolate h-7 w-12 shrink-0 overflow-hidden rounded-full border transition-colors',
          checked ? 'border-[#24E5B5]/55 bg-[#24E5B5]/35' : 'border-[#7A4DFF]/35 bg-[#11132F]',
        ].join(' ')}
      >
        <span
          className="absolute rounded-full bg-[#F8F9FF] shadow-sm transition-transform duration-200"
          style={{
            width: TOGGLE_THUMB_PX,
            height: TOGGLE_THUMB_PX,
            top: TOGGLE_TRACK_PAD_PX,
            left: TOGGLE_TRACK_PAD_PX,
            transform: checked
              ? `translateX(${TOGGLE_ON_TRANSLATE_PX}px)`
              : 'translateX(0)',
          }}
        />
      </span>
    </button>
  );
}
