import type { BallSector } from '../../lib/ballMath';

export interface SectorChipProps {
  sector: BallSector;
  selected?: boolean;
  disabled?: boolean;
  /** Компактный режим (список / итог). */
  size?: 'md' | 'sm';
  onClick?: () => void;
  className?: string;
}

const SECTOR_COLORS: Record<BallSector, string> = {
  1: '#7A4DFF',
  2: '#00D1FF',
  3: '#FF4DCE',
  4: '#24E5B5',
  5: '#AEE1FF',
  6: '#B84DFF',
};

/**
 * Чип сектора 1…6 (UI Kit SectorChip) — мультивыбор в «Игре с шаром».
 */
export function SectorChip({
  sector,
  selected = false,
  disabled = false,
  size = 'md',
  onClick,
  className = '',
}: SectorChipProps) {
  const color = SECTOR_COLORS[sector];
  const interactive = Boolean(onClick) && !disabled;
  const dim = size === 'sm' ? 'h-9 min-w-9 px-2.5 text-[13px]' : 'h-11 min-w-11 px-3.5 text-[15px]';

  return (
    <button
      type="button"
      disabled={disabled || !onClick}
      aria-pressed={selected}
      aria-label={`Сектор ${sector}${selected ? ', выбран' : ''}`}
      onClick={onClick}
      className={[
        'inline-flex items-center justify-center rounded-full border font-extrabold transition-transform',
        dim,
        interactive ? 'cursor-pointer active:scale-95' : 'cursor-default',
        disabled ? 'opacity-40' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        borderColor: selected ? color : 'rgba(122, 77, 255, 0.35)',
        background: selected
          ? `linear-gradient(145deg, ${color}55 0%, rgba(23, 27, 62, 0.95) 100%)`
          : 'rgba(23, 27, 62, 0.9)',
        color: selected ? '#F8F9FF' : '#ADB2D5',
        boxShadow: selected ? `0 0 14px -2px ${color}99` : undefined,
      }}
    >
      {sector}
    </button>
  );
}

export { SECTOR_COLORS };
