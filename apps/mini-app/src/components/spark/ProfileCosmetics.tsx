import type { ReactNode } from 'react';
import type { EquippedCosmetics } from './SparkProvider';

export interface ProfileCosmeticsProps {
  equipped: EquippedCosmetics;
  children: ReactNode;
  className?: string;
}

/**
 * Карточка профиля с неоновым свечением экипированного эффекта.
 * Посадка предметов вокруг аватара — в `ProfileAvatarStage`.
 */
export function ProfileCosmetics({
  equipped,
  children,
  className = '',
}: ProfileCosmeticsProps) {
  const effectSlug = equipped.profile_effect?.slug;

  return (
    <div
      className={[
        'spk-profile-stage relative overflow-visible',
        effectSlug ? `spk-profile-effect spk-profile-effect--${effectSlug}` : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {children}
    </div>
  );
}
