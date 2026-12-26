import type { ReactNode } from 'react';
import { cosmeticAssetUrl } from '../../lib/cosmeticVisuals';
import type { EquippedCosmetics } from './SparkProvider';

export interface ProfileAvatarStageProps {
  equipped: EquippedCosmetics;
  size?: 'lg' | 'xl';
  children: ReactNode;
  className?: string;
}

/**
 * Слот аватара: аура, крылья и корона якорятся к фото, а не к полям карточки.
 */
export function ProfileAvatarStage({
  equipped,
  size = 'xl',
  children,
  className = '',
}: ProfileAvatarStageProps) {
  const effect = equipped.profile_effect;
  const decoration = equipped.animated_decoration;

  return (
    <div className={`spk-avatar-slot spk-avatar-slot--${size} ${className}`.trim()}>
      {decoration?.slug === 'light-wings' && decoration.asset_url ? (
        <img
          src={cosmeticAssetUrl(decoration.asset_url)}
          alt=""
          className="spk-avatar-wings"
        />
      ) : null}
      {effect?.asset_url ? (
        <img
          src={cosmeticAssetUrl(effect.asset_url)}
          alt=""
          className={`spk-avatar-effect spk-avatar-effect--${effect.slug}`}
        />
      ) : null}
      <div className="relative z-[2]">{children}</div>
      {decoration && decoration.slug !== 'light-wings' && decoration.asset_url ? (
        <img
          src={cosmeticAssetUrl(decoration.asset_url)}
          alt=""
          className="spk-avatar-crown"
        />
      ) : null}
    </div>
  );
}
