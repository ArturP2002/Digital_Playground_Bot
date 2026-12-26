import type { CSSProperties } from 'react';

/**
 * Компонент отображения 3D-ассетов на карточках главного экрана.
 * Не перехватывает клики и сохраняет чёткость на Retina-дисплеях.
 *
 * `placement="absolute"` — поверх карточки (hero / game cards).
 * `placement="inline"` — в потоке (детали Gift и т.п.), без absolute.
 */
export interface VisualAssetProps {
  src: string;
  className: string;
  alt?: string;
  style?: CSSProperties;
  placement?: 'absolute' | 'inline';
}

export function VisualAsset({
  src,
  className,
  alt = '',
  style,
  placement = 'absolute',
}: VisualAssetProps) {
  return (
    <img
      src={src}
      alt={alt}
      aria-hidden={alt === ''}
      className={
        placement === 'absolute'
          ? `visual-asset ${className}`
          : `visual-asset-inline ${className}`
      }
      style={style}
      draggable={false}
      decoding="async"
    />
  );
}
