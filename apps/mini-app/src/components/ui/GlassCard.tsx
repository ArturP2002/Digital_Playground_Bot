import type { HTMLAttributes, ReactNode } from 'react';

export type GlassCardVariant = 'default' | 'purple' | 'cyan' | 'magenta' | 'hero';

export interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  variant?: GlassCardVariant;
  padded?: boolean;
  /** По умолчанию hidden; visible — для 3D-ассетов / бейджей без обрезки. */
  overflow?: 'hidden' | 'visible';
}

const VARIANT_STYLES: Record<GlassCardVariant, { border: string; shadow?: string }> = {
  default: {
    border: 'var(--dp-border-subtle)',
  },
  purple: {
    border: 'var(--dp-border-purple)',
    shadow: 'var(--dp-glow-purple)',
  },
  cyan: {
    border: 'var(--dp-border-cyan)',
    shadow: 'var(--dp-glow-cyan)',
  },
  magenta: {
    border: 'var(--dp-border-magenta)',
    shadow: 'var(--dp-glow-magenta)',
  },
  hero: {
    border: 'rgba(122, 77, 255, 0.45)',
    shadow:
      '0 18px 42px -14px rgba(122, 77, 255, 0.48), 0 0 22px -6px rgba(0, 209, 255, 0.28)',
  },
};

/**
 * Базовая карточка со стеклянной тёмно-индиговой подложкой и неоновым контуром.
 */
export function GlassCard({
  children,
  variant = 'default',
  padded = true,
  overflow = 'hidden',
  className = '',
  style,
  ...rest
}: GlassCardProps) {
  const visual = VARIANT_STYLES[variant];

  return (
    <div
      className={[
        'dp-glass relative rounded-[22px]',
        overflow === 'hidden' ? 'overflow-hidden' : 'overflow-visible',
        padded ? 'p-4' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        border: `1px solid ${visual.border}`,
        boxShadow: visual.shadow,
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
}
