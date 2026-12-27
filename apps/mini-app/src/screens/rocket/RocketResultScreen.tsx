import { CheckCircle2, History, RotateCcw, Undo2, XCircle } from 'lucide-react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
} from '../../components/ui';
import {
  type RocketHistoryItem,
  type RocketRound,
} from '../../data/demoRocket';
import { formatTonLabel } from '../../lib/nanotons';
import { formatMultiplierMilli } from '../../lib/rocketMath';

export interface RocketResultScreenProps {
  round: RocketRound | null;
  historyItem: RocketHistoryItem;
  onNewRound: () => void;
  onOpenHistory: () => void;
  onBackToLobby: () => void;
}

/**
 * Экран 10: результат — итоговая выплата (не «ставка × множитель»).
 */
export function RocketResultScreen({
  round,
  historyItem,
  onNewRound,
  onOpenHistory,
  onBackToLobby,
}: RocketResultScreenProps) {
  const outcome = historyItem.outcome;
  const won = outcome === 'win';
  const refund = outcome === 'refund';
  const secretSeed = historyItem.secretSeed ?? round?.fairness.secretSeed ?? null;
  const crashElapsedMs = historyItem.crashElapsedMs ?? round?.fairness.crashElapsedMs ?? null;
  const crashMultiplierMilli =
    historyItem.crashMultiplierMilli ?? round?.fairness.crashMultiplierMilli ?? null;
  const commitHash = historyItem.commitHash || round?.fairness.commitHash || '';

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Результат" onBack={onBackToLobby} />

      <GlassCard
        variant={won ? 'cyan' : refund ? 'purple' : 'magenta'}
        className="text-center"
        style={{
          background: won
            ? 'linear-gradient(160deg, rgba(36, 229, 181, 0.18), rgba(23, 27, 62, 0.95))'
            : refund
              ? 'linear-gradient(160deg, rgba(122, 77, 255, 0.18), rgba(23, 27, 62, 0.95))'
              : 'linear-gradient(160deg, rgba(255, 77, 126, 0.16), rgba(23, 27, 62, 0.95))',
        }}
      >
        <div className="flex justify-center">
          {won ? (
            <CheckCircle2 className="h-12 w-12 text-[#24E5B5]" />
          ) : refund ? (
            <Undo2 className="h-12 w-12 text-[#AEE1FF]" />
          ) : (
            <XCircle className="h-12 w-12 text-[#FF4D7E]" />
          )}
        </div>
        <h2 className="mt-3 text-[22px] font-extrabold text-[#F8F9FF]">
          {won ? 'Выплата!' : refund ? 'Возврат ставки' : 'Без выплаты'}
        </h2>
        <p className="mt-1 text-[13px] text-[#ADB2D5]">
          {refund && historyItem.crashElapsedMs == null
            ? 'Раунд отменён до полёта'
            : `Остановка на ${formatMultiplierMilli(historyItem.crashMultiplierMilli)}${
                historyItem.cashedOut && historyItem.cashoutMultiplierMilli
                  ? ` · ваш вес ${formatMultiplierMilli(historyItem.cashoutMultiplierMilli)}`
                  : ' · без фиксации'
              }`}
        </p>
        <p
          className={[
            'mt-3 dp-tabular text-[28px] font-black',
            won
              ? 'text-[#24E5B5]'
              : refund
                ? 'text-[#AEE1FF]'
                : 'text-[#FF4D7E]',
          ].join(' ')}
        >
          {won
            ? `+${formatTonLabel(historyItem.payoutNanotons)}`
            : refund
              ? formatTonLabel(historyItem.payoutNanotons)
              : formatTonLabel(-historyItem.selfStakeNanotons)}
        </p>
        <div className="mt-3 flex justify-center">
          <StatusBadge
            tone={won ? 'success' : refund ? 'info' : 'failed'}
            label={
              won
                ? 'Итоговая выплата'
                : refund
                  ? '0 фиксаций · без комиссии'
                  : 'Ставка списана'
            }
          />
        </div>
      </GlassCard>

      <GlassCard>
        <Row label="Общий банк" value={formatTonLabel(historyItem.bankNanotons)} />
        <Row
          label="Комиссия 4%"
          value={
            historyItem.feeNanotons > 0
              ? `−${formatTonLabel(historyItem.feeNanotons)}`
              : '0 (возврат)'
          }
          muted
        />
        <Row
          label="Призовой фонд"
          value={formatTonLabel(historyItem.prizeNanotons)}
        />
        <Row
          label="Коэффициент веса"
          value={
            historyItem.cashoutMultiplierMilli
              ? formatMultiplierMilli(historyItem.cashoutMultiplierMilli)
              : '—'
          }
        />
        <Row
          label="Итоговая выплата"
          value={formatTonLabel(historyItem.payoutNanotons)}
          accent={won}
        />
        <Row
          label="Фиксаций"
          value={`${historyItem.cashoutsCount} / ${historyItem.playersCount}`}
        />
      </GlassCard>

      <p className="text-center text-[11px] leading-snug text-[#ADB2D5]">
        Итоговая выплата — доля призового фонда по весам всех успешных фиксаций,
        а не гарантированный «ставка × множитель».
      </p>

      {secretSeed ? (
        <GlassCard className="!py-3">
          <p className="text-[12px] font-bold text-[#F8F9FF]">Честность (раскрытие)</p>
          <p className="mt-1 break-all font-mono text-[10px] text-[#AEE1FF]">
            секрет: {secretSeed}
          </p>
          <p className="mt-1 break-all font-mono text-[10px] text-[#ADB2D5]">
            остановка: {crashElapsedMs ?? '—'} мс ·{' '}
            {crashMultiplierMilli ? formatMultiplierMilli(crashMultiplierMilli) : '—'}{' '}
            · контрольная сумма фиксации: {commitHash}
          </p>
        </GlassCard>
      ) : null}

      <PrimaryButton
        fullWidth
        size="lg"
        icon={<RotateCcw className="h-4 w-4" />}
        onClick={onNewRound}
      >
        Новый раунд
      </PrimaryButton>
      <SecondaryButton
        fullWidth
        icon={<History className="h-4 w-4" />}
        onClick={onOpenHistory}
      >
        История ракеты
      </SecondaryButton>
    </div>
  );
}

function Row({
  label,
  value,
  muted,
  accent,
}: {
  label: string;
  value: string;
  muted?: boolean;
  accent?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#7A4DFF]/15 py-2.5 last:border-0">
      <span className="text-[12px] font-semibold text-[#ADB2D5]">{label}</span>
      <span
        className={[
          'dp-tabular text-[13px] font-extrabold',
          accent ? 'text-[#24E5B5]' : muted ? 'text-[#C7CBE8]' : 'text-[#F8F9FF]',
        ].join(' ')}
      >
        {value}
      </span>
    </div>
  );
}
