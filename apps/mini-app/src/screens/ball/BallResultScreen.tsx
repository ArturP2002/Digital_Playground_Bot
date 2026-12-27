import {
  CheckCircle2,
  History,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  SectorChip,
  StatusBadge,
} from '../../components/ui';
import {
  type BallHistoryItem,
  type BallRound,
} from '../../data/demoBall';
import { formatTonLabel } from '../../lib/nanotons';

export interface BallResultScreenProps {
  round: BallRound | null;
  historyItem: BallHistoryItem;
  onNewRound: () => void;
  onOpenHistory: () => void;
  onBackToLobby: () => void;
}

/**
 * Экраны 25–26: победа или «никто не угадал» (перенос jackpot).
 */
export function BallResultScreen({
  round,
  historyItem,
  onNewRound,
  onOpenHistory,
  onBackToLobby,
}: BallResultScreenProps) {
  const won = historyItem.outcome === 'win';
  const carry = historyItem.outcome === 'carry';
  const refund = historyItem.outcome === 'refund';
  const secretSeed = historyItem.secretSeed ?? round?.fairness.secretSeed ?? null;
  const winningSector = historyItem.winningSector ?? round?.fairness.winningSector ?? null;
  const commitHash = historyItem.commitHash || round?.fairness.commitHash || '';

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader
        title={carry ? 'Джекпот перенесён' : refund ? 'Возврат ставки' : 'Результат'}
        onBack={onBackToLobby}
      />

      <GlassCard
        variant={won ? 'cyan' : carry || refund ? 'purple' : 'magenta'}
        className="text-center"
        style={{
          background: won
            ? 'linear-gradient(160deg, rgba(36, 229, 181, 0.18), rgba(23, 27, 62, 0.95))'
            : carry || refund
              ? 'linear-gradient(160deg, rgba(122, 77, 255, 0.2), rgba(23, 27, 62, 0.95))'
              : 'linear-gradient(160deg, rgba(255, 77, 126, 0.16), rgba(23, 27, 62, 0.95))',
        }}
      >
        <div className="flex justify-center">
          {won ? (
            <CheckCircle2 className="h-12 w-12 text-[#24E5B5]" />
          ) : carry ? (
            <Sparkles className="h-12 w-12 text-[#AEE1FF]" />
          ) : refund ? (
            <RotateCcw className="h-12 w-12 text-[#AEE1FF]" />
          ) : (
            <XCircle className="h-12 w-12 text-[#FF4D7E]" />
          )}
        </div>
        <h2 className="mt-3 text-[22px] font-extrabold text-[#F8F9FF]">
          {won
            ? 'Победа!'
            : carry
              ? 'Никто не угадал'
              : refund
                ? 'Возврат ставки'
                : 'Сектор не ваш'}
        </h2>
        <p className="mt-1 text-[13px] text-[#ADB2D5]">
          {refund
            ? 'Раунд отменён до вращения · новые ставки возвращены, джекпот сохранён'
            : `Выпал сектор ${historyItem.winningSector ?? '—'}${
                carry
                  ? ' · весь приз уходит в джекпот следующего раунда'
                  : won
                    ? ' · доля призового фонда по вашей ставке на сектор'
                    : ' · ставка списана'
              }`}
        </p>
        {historyItem.winningSector ? (
          <div className="mt-3 flex justify-center">
            <SectorChip sector={historyItem.winningSector} selected />
          </div>
        ) : null}
        <p
          className={[
            'mt-3 dp-tabular text-[28px] font-black',
            won
              ? 'text-[#24E5B5]'
              : carry || refund
                ? 'text-[#AEE1FF]'
                : 'text-[#FF4D7E]',
          ].join(' ')}
        >
          {won
            ? `+${formatTonLabel(historyItem.payoutNanotons)}`
            : carry
              ? formatTonLabel(historyItem.jackpotOutNanotons)
              : refund
                ? formatTonLabel(historyItem.payoutNanotons)
                : formatTonLabel(-historyItem.selfStakeNanotons)}
        </p>
        <div className="mt-3 flex justify-center">
          <StatusBadge
            tone={won ? 'success' : carry || refund ? 'info' : 'failed'}
            label={
              won
                ? 'Выплата'
                : carry
                  ? 'Банк джекпота'
                  : refund
                    ? 'Возврат'
                    : 'Ставка списана'
            }
          />
        </div>
      </GlassCard>

      <GlassCard>
        <Row label="Выпавший сектор" value={refund ? '—' : String(historyItem.winningSector ?? '—')} />
        <Row
          label="Ваши сектора"
          value={historyItem.selfSectors.join(', ')}
        />
        <Row
          label="Ваша ставка"
          value={formatTonLabel(historyItem.selfStakeNanotons)}
        />
        <Row
          label="Джекпот на входе"
          value={formatTonLabel(historyItem.jackpotInNanotons)}
        />
        <Row
          label="Новые ставки"
          value={formatTonLabel(historyItem.newBetsNanotons)}
        />
        <Row
          label="Комиссия 4% (только с новых)"
          value={`−${formatTonLabel(historyItem.feeNanotons)}`}
          muted
        />
        <Row
          label="Призовой фонд"
          value={formatTonLabel(historyItem.prizeNanotons)}
        />
        <Row
          label={carry ? 'Джекпот на выходе' : 'Итоговая выплата'}
          value={
            carry
              ? formatTonLabel(historyItem.jackpotOutNanotons)
              : formatTonLabel(historyItem.payoutNanotons)
          }
          accent={won || carry}
        />
      </GlassCard>

      {secretSeed ? (
        <GlassCard className="!py-3">
          <p className="text-[12px] font-bold text-[#F8F9FF]">Честность (раскрытие)</p>
          <p className="mt-1 break-all font-mono text-[10px] text-[#AEE1FF]">
            секрет: {secretSeed}
          </p>
          <p className="mt-1 break-all font-mono text-[10px] text-[#ADB2D5]">
            сектор: {winningSector ?? '—'} · контрольная сумма фиксации: {commitHash}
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
        История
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
