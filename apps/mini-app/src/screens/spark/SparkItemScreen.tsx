import { useEffect, useRef, useState } from 'react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton, StatusBadge } from '../../components/ui';
import { CosmeticArt } from '../../components/spark/CosmeticArt';
import { CosmeticPreview } from '../../components/spark/CosmeticPreview';
import { useSpark } from '../../components/spark/SparkProvider';
import {
  fetchCosmetic,
  getStoredSessionToken,
  setCosmeticEquipment,
  type CosmeticItem,
} from '../../lib/api';
import {
  COSMETIC_RARITY_COLORS,
  COSMETIC_RARITY_LABELS,
  cosmeticRarity,
} from '../../lib/cosmeticVisuals';
import { COSMETIC_SLOT_LABELS, formatSpk, isAbortError, sparkErrorMessage } from '../../lib/sparkFormat';
import { SparkAuthRequired, SparkError, SparkLoading } from './SparkStatus';

export interface SparkItemScreenProps {
  itemId: string;
  backLabel?: string;
  displayName?: string;
  photoUrl?: string;
  onBack: () => void;
  onBuy: (item: CosmeticItem) => void;
  onApplied: (title: string) => void;
}

/**
 * Экран 47: карточка предмета.
 */
export function SparkItemScreen({
  itemId,
  backLabel = 'Назад в магазин',
  displayName = 'Вы',
  photoUrl,
  onBack,
  onBuy,
  onApplied,
}: SparkItemScreenProps) {
  const spark = useSpark();
  const authenticated = Boolean(getStoredSessionToken());
  const [item, setItem] = useState<CosmeticItem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const requestGen = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const load = () => {
    if (!authenticated) {
      setLoading(false);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const gen = ++requestGen.current;
    setLoading(true);
    void fetchCosmetic(itemId, controller.signal)
      .then((row) => {
        if (gen !== requestGen.current) return;
        setItem(row);
        setError(null);
      })
      .catch((err) => {
        if (gen !== requestGen.current || isAbortError(err)) return;
        setError(sparkErrorMessage(err, 'Предмет не найден.'));
      })
      .finally(() => {
        if (gen !== requestGen.current) return;
        setLoading(false);
      });
  };

  useEffect(() => {
    setItem(null);
    setError(null);
    load();
    return () => {
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId, authenticated]);

  const apply = async () => {
    if (!item) return;
    setBusy(true);
    try {
      await setCosmeticEquipment(item.slot, item.equipped ? null : item.id);
      await spark.refresh();
      if (!item.equipped) onApplied(item.title);
      else load();
    } catch (err) {
      setError(sparkErrorMessage(err, 'Не удалось изменить экипировку.'));
    } finally {
      setBusy(false);
    }
  };

  const rarity = item ? cosmeticRarity(item) : null;

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Карточка предмета" onBack={onBack} />

      {!authenticated ? (
        <SparkAuthRequired onRetry={load} />
      ) : loading ? (
        <SparkLoading />
      ) : error && !item ? (
        <SparkError message={error} onRetry={load} />
      ) : item && rarity ? (
        <>
          <GlassCard variant="hero" overflow="visible" className="flex flex-col items-center text-center">
            <CosmeticArt item={item} size={112} />
            <h2 className="mt-3 text-[20px] font-extrabold text-[#F8F9FF]">{item.title}</h2>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <span
                className="rounded-full border px-2 py-0.5 text-[10px] font-bold"
                style={{
                  borderColor: `${COSMETIC_RARITY_COLORS[rarity]}66`,
                  color: COSMETIC_RARITY_COLORS[rarity],
                }}
              >
                {COSMETIC_RARITY_LABELS[rarity]}
              </span>
              <span className="text-[12px] text-[#ADB2D5]">{COSMETIC_SLOT_LABELS[item.slot]}</span>
            </div>
            {item.owned || item.equipped ? (
              <div className="mt-2">
                <StatusBadge
                  tone={item.equipped ? 'success' : 'info'}
                  label={item.equipped ? 'Активно' : 'Куплено'}
                />
              </div>
            ) : (
              <p className="dp-tabular mt-2 text-[18px] font-extrabold text-[#AEE1FF]">
                {formatSpk(item.price_spk)}
              </p>
            )}
            <p className="mt-3 text-[13px] leading-snug text-[#C7CBE8]">
              {item.description || 'Косметическое улучшение без игровых преимуществ.'}
            </p>
          </GlassCard>

          <CosmeticPreview
            item={item}
            equipped={spark.equipped}
            displayName={displayName}
            photoUrl={photoUrl}
          />

          {error ? (
            <GlassCard>
              <p className="text-[13px] text-[#FF4D7E]">{error}</p>
            </GlassCard>
          ) : null}

          {item.owned || item.equipped ? (
            <PrimaryButton fullWidth disabled={busy} onClick={() => void apply()}>
              {item.equipped ? 'Снять' : 'Применить'}
            </PrimaryButton>
          ) : (
            <PrimaryButton fullWidth onClick={() => onBuy(item)}>
              Купить за {formatSpk(item.price_spk)}
            </PrimaryButton>
          )}
          <SecondaryButton fullWidth onClick={onBack}>
            {backLabel}
          </SecondaryButton>
        </>
      ) : null}
    </div>
  );
}
