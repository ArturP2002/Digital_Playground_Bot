import type { ReactNode } from 'react';
import { formatTonLabel } from '../../lib/nanotons';
import { GlassCard, type GlassCardVariant } from './GlassCard';

export interface BalanceTileProps {
  label: string;
  amountNanotons: number | null;
  /** Подпись единицы / хинт под суммой. */
  hint?: string;
  variant?: GlassCardVariant;
  icon?: ReactNode;
  className?: string;
}

/**
 * Плитка баланса available / locked (UI Kit BalanceTile).
 * Отображает целочисленные nanotons через formatTonLabel.
 */
export function BalanceTile({
  label,
  amountNanotons,
  hint,
  variant = 'default',
  icon,
  className = '',
}: BalanceTileProps) {
  return (
    <GlassCard
      variant={variant}
      className={['flex min-h-[88px] flex-col justify-center gap-1', className]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="flex items-center gap-2">
        {icon ? <span className="shrink-0">{icon}</span> : null}
        <p className="text-[12px] font-semibold text-[#ADB2D5]">{label}</p>
      </div>
      <p className="dp-tabular text-[18px] font-extrabold leading-tight tracking-tight text-[#F8F9FF]">
        {amountNanotons == null ? '—' : formatTonLabel(amountNanotons)}
      </p>
      {hint ? <p className="text-[11px] font-medium text-[#ADB2D5]">{hint}</p> : null}
    </GlassCard>
  );
}
