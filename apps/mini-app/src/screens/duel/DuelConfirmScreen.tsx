import { Shield } from 'lucide-react';
import { useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
} from '../../components/ui';
import {
  demoConfirmDuel,
  demoStartDuelRunning,
  getDuelMatchPreview,
  type DuelRoom,
} from '../../data/demoDuel';
import { triggerHaptic } from '../../lib/telegram';
import { DuelMatchupCard } from './DuelMatchupCard';

export interface DuelConfirmScreenProps {
  room: DuelRoom;
  onBack: () => void;
  onConfirmed: () => void;
  onCancel: () => void;
}

/**
 * Экран 17: подтверждение параметров до LOCKED. Оба подтверждают → старт матча.
 */
export function DuelConfirmScreen({
  room,
  onBack,
  onConfirmed,
  onCancel,
}: DuelConfirmScreenProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = getDuelMatchPreview(room);
  const opponent = room.opponent;

  if (!opponent || !preview) {
    return (
      <div className="mx-auto max-w-[430px] px-4 pt-3">
        <ScreenHeader title="Подтверждение" onBack={onBack} />
        <p className="mt-4 text-[13px] text-[#ADB2D5]">Соперник ещё не найден.</p>
      </div>
    );
  }

  const selfIsCreator = room.creator.isSelf;
  const left = selfIsCreator
    ? {
        name: room.creator.displayName,
        stakeNanotons: room.creator.stakeNanotons,
        chanceHundredths: preview.creatorChanceHundredths,
        highlight: 'cyan' as const,
        badge: 'Вы',
      }
    : {
        name: opponent.displayName,
        stakeNanotons: opponent.stakeNanotons,
        chanceHundredths: preview.opponentChanceHundredths,
        highlight: 'cyan' as const,
        badge: 'Вы',
      };
  const right = selfIsCreator
    ? {
        name: opponent.displayName,
        stakeNanotons: opponent.stakeNanotons,
        chanceHundredths: preview.opponentChanceHundredths,
        highlight: 'magenta' as const,
      }
    : {
        name: room.creator.displayName,
        stakeNanotons: room.creator.stakeNanotons,
        chanceHundredths: preview.creatorChanceHundredths,
        highlight: 'magenta' as const,
      };

  const confirm = () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const confirmed = demoConfirmDuel(room.id);
    if (!confirmed.ok) {
      setBusy(false);
      setError('Не удалось подтвердить');
      return;
    }
    const started = demoStartDuelRunning(room.id);
    setBusy(false);
    if (!started.ok) {
      setError('Не удалось начать матч');
      return;
    }
    triggerHaptic('medium');
    onConfirmed();
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Подтверждение" onBack={onBack} />

      <div className="flex justify-center">
        <StatusBadge tone="success" label="Соперник найден" />
      </div>

      <DuelMatchupCard
        left={left}
        right={right}
        bankNanotons={preview.bankNanotons}
        feeNanotons={preview.feeNanotons}
        prizeNanotons={preview.prizeNanotons}
      />

      <GlassCard className="!py-3">
        <div className="flex items-start gap-2.5">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#00D1FF]" />
          <div className="min-w-0">
            <p className="text-[12px] font-bold text-[#F8F9FF]">Контрольная сумма фиксации до старта</p>
            <p className="mt-1 break-all font-mono text-[11px] text-[#AEE1FF]">
              {room.fairness.commitHash}
            </p>
            <p className="mt-2 text-[11px] leading-snug text-[#ADB2D5]">
              Один случайный исход. При неравных ставках шансы не 50/50.
            </p>
          </div>
        </div>
      </GlassCard>

      {error ? (
        <p className="text-[13px] font-semibold text-[#FF4D7E]" role="alert">
          {error}
        </p>
      ) : null}

      <PrimaryButton fullWidth size="lg" disabled={busy} onClick={confirm}>
        Подтвердить участие
      </PrimaryButton>
      <SecondaryButton fullWidth onClick={onCancel}>
        Отменить
      </SecondaryButton>
    </div>
  );
}
