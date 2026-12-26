import { PlayerAvatar } from '../ui';
import type { CosmeticItem } from '../../lib/api';
import { CosmeticBadge } from './CosmeticBadge';
import { ProfileAvatarStage } from './ProfileAvatarStage';
import { ProfileCosmetics } from './ProfileCosmetics';
import type { EquippedCosmetics } from './SparkProvider';

export interface CosmeticPreviewProps {
  item: CosmeticItem;
  equipped: EquippedCosmetics;
  displayName?: string;
  photoUrl?: string;
}

/**
 * Примерка улучшения на карточке профиля до покупки или применения.
 */
export function CosmeticPreview({
  item,
  equipped,
  displayName = 'Вы',
  photoUrl,
}: CosmeticPreviewProps) {
  const preview: EquippedCosmetics = {
    ...equipped,
    [item.slot]: item,
  };

  return (
    <div className="cosmetic-preview-stage">
      <ProfileCosmetics equipped={preview} className="flex flex-col items-center pt-6 pb-3">
        <ProfileAvatarStage equipped={preview} size="xl">
          <PlayerAvatar
            name={displayName}
            photoUrl={photoUrl}
            size="xl"
            frameSlug={preview.avatar_frame?.slug}
          />
        </ProfileAvatarStage>
        <p className="mt-3 text-[15px] font-extrabold text-[#F8F9FF]">{displayName}</p>
        {preview.badge ? (
          <CosmeticBadge item={preview.badge} className="mt-1.5" />
        ) : (
          <span className="mt-1.5 text-[11px] font-semibold text-[#ADB2D5]">Без титула</span>
        )}
      </ProfileCosmetics>
      <p className="mt-1 text-center text-[11px] font-medium text-[#ADB2D5]">
        Так предмет будет выглядеть в профиле
      </p>
    </div>
  );
}
