import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { triggerHaptic } from '../../lib/telegram';

export interface PrimaryButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  icon?: ReactNode;
  fullWidth?: boolean;
  size?: 'md' | 'lg';
}

/**
 * Основная неоновая CTA-кнопка (Градиент A: cyan -> purple -> magenta).
 */
export function PrimaryButton({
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
}: PrimaryButtonProps) {
  const heightClass = size === 'lg' ? 'h-14 text-[15px]' : 'h-12 text-sm';

  const handleClick: PrimaryButtonProps['onClick'] = (event) => {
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
        'relative inline-flex items-center justify-center gap-2 rounded-[22px] px-5 font-bold tracking-[0.01em] text-[#F8F9FF]',
        'transition-transform duration-200 active:scale-[0.98] select-none cursor-pointer',
        'disabled:opacity-40 disabled:pointer-events-none',
        heightClass,
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        background: 'var(--dp-gradient-a)',
        boxShadow: 'var(--dp-glow-primary)',
        ...style,
      }}
      {...rest}
    >
      {icon && <span className="inline-flex shrink-0 items-center">{icon}</span>}
      <span>{children}</span>
    </button>
  );
}
