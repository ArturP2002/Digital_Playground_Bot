import {
  Gamepad2,
  Gift,
  Shield,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { DemoNotification, NotificationKind } from '../../data/demoNotifications';

export interface NotificationRowProps {
  item: DemoNotification;
  onClick?: () => void;
}

const KIND_META: Record<
  NotificationKind,
  { label: string; Icon: LucideIcon; color: string; border: string; bg: string }
> = {
  game: {
    label: 'Игра',
    Icon: Gamepad2,
    color: '#AEE1FF',
    border: 'rgba(0, 209, 255, 0.4)',
    bg: 'rgba(0, 209, 255, 0.12)',
  },
  wallet: {
    label: 'Баланс',
    Icon: Wallet,
    color: '#24E5B5',
    border: 'rgba(36, 229, 181, 0.4)',
    bg: 'rgba(36, 229, 181, 0.12)',
  },
  gift: {
    label: 'Подарки',
    Icon: Gift,
    color: '#FF4DCE',
    border: 'rgba(255, 77, 206, 0.4)',
    bg: 'rgba(255, 77, 206, 0.12)',
  },
  system: {
    label: 'Система',
    Icon: Shield,
    color: '#C4ABFF',
    border: 'rgba(122, 77, 255, 0.45)',
    bg: 'rgba(122, 77, 255, 0.14)',
  },
};

/**
 * Строка списка уведомлений (UI Kit NotificationRow).
 */
export function NotificationRow({ item, onClick }: NotificationRowProps) {
  const meta = KIND_META[item.kind];
  const Icon = meta.Icon;
  const interactive = Boolean(onClick);

  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        'flex w-full min-h-[72px] items-start gap-3 px-4 py-3.5 text-left transition-colors',
        interactive ? 'cursor-pointer active:bg-[#21204D]/55' : '',
        item.read ? 'opacity-90' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <span
        aria-hidden="true"
        className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border"
        style={{
          borderColor: meta.border,
          background: meta.bg,
          color: meta.color,
        }}
      >
        <Icon className="h-5 w-5" />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p
            className={[
              'truncate text-[14px] font-extrabold',
              item.read ? 'text-[#F8F9FF]' : 'text-[#F8F9FF]',
            ].join(' ')}
          >
            {!item.read ? (
              <span
                aria-hidden="true"
                className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#FF4DCE] align-middle"
                style={{ boxShadow: '0 0 8px rgba(255, 77, 206, 0.9)' }}
              />
            ) : null}
            {item.title}
          </p>
          <span className="shrink-0 text-[10px] font-semibold text-[#ADB2D5]">
            {item.timeLabel}
          </span>
        </div>
        <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-[#ADB2D5]">
          {item.preview}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <span
            className="rounded-full border px-2 py-0.5 text-[10px] font-bold"
            style={{
              borderColor: meta.border,
              color: meta.color,
              background: meta.bg,
            }}
          >
            {meta.label}
          </span>
          {item.metaLabel ? (
            <span className="dp-tabular text-[11px] font-extrabold text-[#00D1FF]">
              {item.metaLabel}
            </span>
          ) : null}
        </div>
      </div>
    </button>
  );
}
