import { ArrowUpRight, History, Lock, Plus } from 'lucide-react';
import {
  type WalletOperation,
  type WalletOperationKind,
  type WalletOperationStatus,
} from '../../data/demoWallet';
import { formatTonLabel } from '../../lib/nanotons';
import { StatusBadge, type StatusBadgeTone } from '../../components/ui';

const KIND_ACCENT: Record<WalletOperationKind, string> = {
  deposit: '#24E5B5',
  withdrawal: '#FF4D7E',
  game_lock: '#AEE1FF',
  game_settle: '#24E5B5',
  game_refund: '#AEE1FF',
  marketplace: '#FF4DCE',
};

function statusTone(status: WalletOperationStatus): StatusBadgeTone | null {
  if (status === 'pending') return 'pending';
  if (status === 'failed') return 'failed';
  return null;
}

function statusLabel(status: WalletOperationStatus): string {
  if (status === 'pending') return 'В обработке';
  if (status === 'failed') return 'Ошибка';
  return '';
}

export interface WalletOperationRowProps {
  op: WalletOperation;
  /** Показать StatusBadge рядом со временем. */
  showStatusBadge?: boolean;
}

export function WalletOperationRow({ op, showStatusBadge = false }: WalletOperationRowProps) {
  const accent = KIND_ACCENT[op.kind];
  const delta = op.deltaAvailableNanotons;
  const showDelta = delta !== 0;
  const pending = op.status === 'pending';
  const tone = statusTone(op.status);

  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#7A4DFF]/30 bg-[#21204D]/80"
          style={{ color: accent }}
        >
          {op.kind === 'deposit' || op.kind === 'game_settle' ? (
            <Plus className="h-4 w-4" />
          ) : op.kind === 'withdrawal' ? (
            <ArrowUpRight className="h-4 w-4" />
          ) : op.kind === 'game_lock' ? (
            <Lock className="h-4 w-4" />
          ) : (
            <History className="h-4 w-4" />
          )}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[14px] font-bold text-[#F8F9FF]">{op.title}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            <p className="text-[11px] text-[#ADB2D5]">
              {op.timeLabel}
              {!showStatusBadge && statusLabel(op.status)
                ? ` · ${statusLabel(op.status)}`
                : ''}
            </p>
            {showStatusBadge && tone ? (
              <StatusBadge tone={tone} label={statusLabel(op.status)} />
            ) : null}
          </div>
        </div>
      </div>
      {showDelta ? (
        <span
          className={[
            'dp-tabular shrink-0 text-[13px] font-extrabold',
            pending ? 'text-[#ADB2D5]' : delta > 0 ? 'text-[#24E5B5]' : 'text-[#FF4D7E]',
          ].join(' ')}
        >
          {formatTonLabel(delta, { withSign: true })}
        </span>
      ) : (
        <span className="dp-tabular shrink-0 text-[12px] font-bold text-[#ADB2D5]">резерв</span>
      )}
    </div>
  );
}
