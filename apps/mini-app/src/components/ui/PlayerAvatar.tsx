import { useEffect, useState } from 'react';
import { cosmeticAssetUrl } from '../../lib/cosmeticVisuals';

export interface PlayerAvatarProps {
  name: string;
  photoUrl?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  className?: string;
  /** Slug экипированной SPK-рамки (`neon-frame`, `cyan-frame`, `gold-frame`). */
  frameSlug?: string | null;
}

const SIZE_MAP: Record<
  NonNullable<PlayerAvatarProps['size']>,
  { box: string; text: string; frameBox: string }
> = {
  sm: { box: 'h-8 w-8', text: 'text-xs', frameBox: 'h-[42px] w-[42px]' },
  md: { box: 'h-10 w-10', text: 'text-sm', frameBox: 'h-[52px] w-[52px]' },
  lg: { box: 'h-12 w-12', text: 'text-base', frameBox: 'h-[62px] w-[62px]' },
  xl: { box: 'h-16 w-16', text: 'text-xl', frameBox: 'h-[84px] w-[84px]' },
};

const FRAME_ASSETS: Record<string, string> = {
  'neon-frame': '/assets/cosmetics/neon-frame.svg',
  'cyan-frame': '/assets/cosmetics/cyan-frame.svg',
  'gold-frame': '/assets/cosmetics/gold-frame.svg',
};

/**
 * Извлекает 1–2 символа инициалов из имени игрока.
 */
function getInitials(name: string): string {
  const cleaned = name.replace(/^@/, '').trim();
  if (!cleaned) return 'DP';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function PlayerAvatar({
  name,
  photoUrl,
  size = 'md',
  online = false,
  className = '',
  frameSlug,
}: PlayerAvatarProps) {
  const { box, text, frameBox } = SIZE_MAP[size];
  const [imgError, setImgError] = useState(false);
  const frameSrc = frameSlug ? FRAME_ASSETS[frameSlug] : undefined;

  useEffect(() => {
    setImgError(false);
  }, [photoUrl]);

  const showImage = Boolean(photoUrl) && !imgError;

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center ${
        frameSrc ? frameBox : ''
      } ${className}`}
    >
      <div
        className={`rounded-full ${box}`}
        style={{
          padding: frameSrc ? '0px' : '2px',
          background: frameSrc ? 'transparent' : 'var(--dp-gradient-a)',
          boxShadow: frameSrc ? 'none' : '0 0 14px -2px rgba(0, 209, 255, 0.5)',
        }}
      >
        <div className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-[#171B3E]">
          {showImage ? (
            <img
              src={photoUrl}
              alt={name}
              className="h-full w-full object-cover"
              loading="lazy"
              onError={() => setImgError(true)}
            />
          ) : (
            <span className={`font-extrabold tracking-tight text-[#F8F9FF] ${text}`}>
              {getInitials(name)}
            </span>
          )}
        </div>
      </div>

      {frameSrc ? (
        <img
          src={cosmeticAssetUrl(frameSrc)}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[2] h-full w-full object-contain"
        />
      ) : null}

      {online && (
        <span
          aria-label="В сети"
          className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#0B0F24] bg-[#24E5B5]"
          style={{ boxShadow: '0 0 8px rgba(36, 229, 181, 0.8)' }}
        />
      )}
    </div>
  );
}
