import { AlertTriangle, CheckCircle2, Clock3, Info } from 'lucide-react';
import type { ReactNode } from 'react';

export type StatusBadgeTone = 'success' | 'pending' | 'failed' | 'info';

export interface StatusBadgeProps {
  tone: StatusBadgeTone;
  label: string;
  icon?: ReactNode;
  className?: string;
}

const TONE_STYLES: Record<
  StatusBadgeTone,
  { border: string; bg: string; text: string; Icon: typeof CheckCircle2 }
> = {
  success: {
    border: 'rgba(36, 229, 181, 0.45)',
    bg: 'rgba(36, 229, 181, 0.12)',
    text: '#24E5B5',
    Icon: CheckCircle2,
  },
  pending: {
    border: 'rgba(174, 225, 255, 0.4)',
    bg: 'rgba(0, 209, 255, 0.1)',
    text: '#AEE1FF',
    Icon: Clock3,
  },
  failed: {
    border: 'rgba(255, 77, 126, 0.45)',
    bg: 'rgba(255, 77, 126, 0.12)',
    text: '#FF4D7E',
    Icon: AlertTriangle,
  },
  info: {
    border: 'rgba(122, 77, 255, 0.4)',
    bg: 'rgba(122, 77, 255, 0.12)',
    text: '#AEE1FF',
    Icon: Info,
  },
};

/**
 * Компактный статус с иконкой (UI Kit StatusBadge).
 */
export function StatusBadge({ tone, label, icon, className = '' }: StatusBadgeProps) {
  const visual = TONE_STYLES[tone];
  const Icon = visual.Icon;

  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        borderColor: visual.border,
        background: visual.bg,
        color: visual.text,
      }}
    >
      {icon ?? <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
      {label}
    </span>
  );
}
