import { useMemo, useState } from 'react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton, StatusBadge } from '../../components/ui';
import { CosmeticArt } from '../../components/spark/CosmeticArt';
import { CosmeticBadge } from '../../components/spark/CosmeticBadge';
import { ProfileAvatarStage } from '../../components/spark/ProfileAvatarStage';
import { ProfileCosmetics } from '../../components/spark/ProfileCosmetics';
import { useSpark } from '../../components/spark/SparkProvider';
import { PlayerAvatar } from '../../components/ui';
import { getStoredSessionToken, setCosmeticEquipment, type CosmeticItem } from '../../lib/api';
import {
  COSMETIC_RARITY_COLORS,
  COSMETIC_RARITY_LABELS,
  cosmeticRarity,
} from '../../lib/cosmeticVisuals';
import { COSMETIC_SLOT_LABELS, COSMETIC_SLOT_ORDER, sparkErrorMessage } from '../../lib/sparkFormat';
import { triggerHaptic } from '../../lib/telegram';
import { SparkAuthRequired, SparkError, SparkLoading } from './SparkStatus';

export interface SparkInventoryScreenProps {
  onBack: () => void;
  onOpenShop: () => void;
  onOpenItem: (itemId: string) => void;
  onApplied: (title: string) => void;
  displayName?: string;
  photoUrl?: string;
}

/**
 * Экран 48: мои улучшения, apply / unequip.
 */
export function SparkInventoryScreen({
  onBack,
  onOpenShop,
  onOpenItem,
  onApplied,
  displayName = 'Вы',
  photoUrl,
}: SparkInventoryScreenProps) {
  const spark = useSpark();
  const authenticated = Boolean(getStoredSessionToken());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const grouped = useMemo(() => {
    const items = spark.inventory?.items ?? [];
    return COSMETIC_SLOT_ORDER.map((slot) => ({
      slot,
      items: items.filter((item) => item.slot === slot),
    })).filter((group) => group.items.length > 0);
  }, [spark.inventory]);

  const toggle = async (item: CosmeticItem) => {
    triggerHaptic('light');
    setBusyId(item.id);
    setError(null);
    try {
      await setCosmeticEquipment(item.slot, item.equipped ? null : item.id);
      await spark.refresh();
      if (!item.equipped) onApplied(item.title);
    } catch (err) {
      setError(sparkErrorMessage(err, 'Не удалось изменить экипировку.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Мои улучшения" onBack={onBack} />

      {!authenticated ? (
        <SparkAuthRequired onRetry={() => void spark.refresh()} />
      ) : spark.loading && !spark.inventory ? (
        <SparkLoading />
      ) : spark.error && !spark.inventory ? (
        <SparkError message={spark.error} onRetry={() => void spark.refresh()} />
      ) : grouped.length === 0 ? (
        <GlassCard className="py-8 text-center">
          <p className="text-[14px] font-bold text-[#F8F9FF]">Пока нет улучшений</p>
          <p className="mt-1.5 text-[12px] text-[#ADB2D5]">
            Купите рамку, значок или эффект в магазине SPARK.
          </p>
          <div className="mx-auto mt-4 max-w-[220px]">
            <PrimaryButton fullWidth onClick={onOpenShop}>
              Открыть магазин
            </PrimaryButton>
          </div>
        </GlassCard>
      ) : (
        <>
          <GlassCard variant="hero" overflow="visible" className="flex flex-col items-center text-center">
            <ProfileCosmetics equipped={spark.equipped} className="flex w-full flex-col items-center pt-5 pb-1">
              <ProfileAvatarStage equipped={spark.equipped} size="xl">
                <PlayerAvatar
                  name={displayName}
                  photoUrl={photoUrl}
                  size="xl"
                  frameSlug={spark.equipped.avatar_frame?.slug}
                />
              </ProfileAvatarStage>
              <p className="mt-3 text-[15px] font-extrabold text-[#F8F9FF]">{displayName}</p>
              {spark.equipped.badge ? (
                <CosmeticBadge item={spark.equipped.badge} className="mt-1.5" />
              ) : (
                <span className="mt-1.5 text-[11px] font-semibold text-[#ADB2D5]">Без титула</span>
              )}
            </ProfileCosmetics>
            <p className="mt-1 text-[11px] font-medium text-[#ADB2D5]">Сейчас в профиле</p>
          </GlassCard>

          {grouped.map((group) => (
            <section key={group.slot} className="flex flex-col gap-2">
              <h2 className="text-[15px] font-extrabold text-[#F8F9FF]">
                {COSMETIC_SLOT_LABELS[group.slot]}
              </h2>
              <GlassCard padded={false} className="divide-y divide-[#7A4DFF]/15">
                {group.items.map((item) => (
                  <div key={item.id} className="flex items-center gap-3 px-3 py-3">
                    <button
                      type="button"
                      onClick={() => onOpenItem(item.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                    >
                      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#11132F]/80">
                        <CosmeticArt item={item} size={48} />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] font-bold text-[#F8F9FF]">
                          {item.title}
                        </span>
                        <span
                          className="mt-0.5 block text-[10px] font-bold"
                          style={{ color: COSMETIC_RARITY_COLORS[cosmeticRarity(item)] }}
                        >
                          {COSMETIC_RARITY_LABELS[cosmeticRarity(item)]}
                        </span>
                        <span className="mt-1 inline-flex">
                          <StatusBadge
                            tone={item.equipped ? 'success' : 'info'}
                            label={item.equipped ? 'Активно' : 'Не применено'}
                          />
                        </span>
                      </span>
                    </button>
                    <SecondaryButton
                      size="sm"
                      disabled={busyId === item.id}
                      onClick={() => void toggle(item)}
                    >
                      {item.equipped ? 'Снять' : 'Применить'}
                    </SecondaryButton>
                  </div>
                ))}
              </GlassCard>
            </section>
          ))}
        </>
      )}

      {error ? (
        <GlassCard>
          <p className="text-[13px] text-[#FF4D7E]">{error}</p>
        </GlassCard>
      ) : null}
    </div>
  );
}

export function SparkAppliedScreen({
  title,
  displayName = 'Вы',
  photoUrl,
  onDone,
}: {
  title: string;
  displayName?: string;
  photoUrl?: string;
  onDone: () => void;
}) {
  const spark = useSpark();

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Применено" onBack={onDone} />
      <GlassCard variant="hero" overflow="visible" className="py-6 text-center">
        <ProfileCosmetics equipped={spark.equipped} className="flex flex-col items-center pt-5">
          <ProfileAvatarStage equipped={spark.equipped} size="xl">
            <PlayerAvatar
              name={displayName}
              photoUrl={photoUrl}
              size="xl"
              frameSlug={spark.equipped.avatar_frame?.slug}
            />
          </ProfileAvatarStage>
          <p className="mt-3 text-[15px] font-extrabold text-[#F8F9FF]">{displayName}</p>
          {spark.equipped.badge ? (
            <CosmeticBadge item={spark.equipped.badge} className="mt-1.5" />
          ) : null}
        </ProfileCosmetics>
        <p className="mt-3 text-[20px] font-extrabold text-[#F8F9FF]">Улучшение применено</p>
        <p className="mt-2 text-[13px] text-[#ADB2D5]">{title} теперь отображается в профиле.</p>
      </GlassCard>
      <PrimaryButton fullWidth onClick={onDone}>
        Готово
      </PrimaryButton>
    </div>
  );
}
