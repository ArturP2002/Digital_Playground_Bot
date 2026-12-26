import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { triggerHaptic } from '../../lib/telegram';

export interface SecondaryButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  icon?: ReactNode;
  fullWidth?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Вторичная кнопка на тёмно-фиолетовой подложке с полупрозрачной неоновой обводкой.
 */
export function SecondaryButton({
  children,
  icon,
  fullWidth = false,
  size = 'md',
  className = '',
  disabled = false,
  onClick,
  style,
  type = 'button',
  ...rest
}: SecondaryButtonProps) {
  const sizeClass =
    size === 'lg'
      ? 'h-14 px-5 text-[15px]'
      : size === 'sm'
        ? 'h-9 px-3 text-[12px]'
        : 'h-12 px-5 text-sm';

  const handleClick: SecondaryButtonProps['onClick'] = (event) => {
    if (!disabled) {
      triggerHaptic('light');
    }
    onClick?.(event);
  };

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={handleClick}
      className={[
        'relative inline-flex items-center justify-center gap-2 rounded-[22px] font-semibold text-[#F8F9FF]',
        'bg-[#21204D]/90 border border-[#7A4DFF]/40 hover:border-[#00D1FF]/50',
        'transition-all duration-200 active:scale-[0.98] select-none cursor-pointer',
        'disabled:opacity-40 disabled:pointer-events-none',
        sizeClass,
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        boxShadow: 'inset 0 1px 0 rgba(174, 225, 255, 0.12)',
        ...style,
      }}
      {...rest}
    >
      {icon && <span className="inline-flex shrink-0 items-center">{icon}</span>}
      <span>{children}</span>
    </button>
  );
}
