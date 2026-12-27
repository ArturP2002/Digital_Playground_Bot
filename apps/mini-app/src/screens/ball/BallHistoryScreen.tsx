import { Shield } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useBallSession } from '../../components/ball/BallProvider';
import {
  GlassCard,
  ScreenHeader,
  SectorChip,
  StatusBadge,
} from '../../components/ui';
import {
  type BallFairness,
  type BallHistoryItem,
} from '../../data/demoBall';
import { formatTonLabel } from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface BallHistoryScreenProps {
  onBack: () => void;
}

/**
 * Экраны 27–28: история + commit-reveal fairness.
 */
export function BallHistoryScreen({ onBack }: BallHistoryScreenProps) {
  const { history, fairnessFor } = useBallSession();
  const [fairnessRoundId, setFairnessRoundId] = useState<string | null>(null);
  const [fairness, setFairness] = useState<BallFairness | null>(null);

  useEffect(() => {
    if (!fairnessRoundId) {
      setFairness(null);
      return;
    }
    void fairnessFor(fairnessRoundId).then(setFairness);
  }, [fairnessFor, fairnessRoundId]);

  const fairnessItem = fairnessRoundId
    ? history.find((h) => h.roundId === fairnessRoundId)
    : null;

  if (fairnessRoundId && fairness) {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Честность" onBack={() => setFairnessRoundId(null)} />
        <GlassCard variant="cyan">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#00D1FF]" />
            <p className="text-[14px] font-extrabold text-[#F8F9FF]">Проверка честности</p>
          </div>
          <p className="mt-2 text-[12px] leading-snug text-[#ADB2D5]">
            Контрольная сумма опубликована до закрытия ставок. Секрет и выпавший сектор раскрыты после
            расчёта.
          </p>
          <Fact label="Контрольная сумма фиксации" value={fairness.commitHash} mono />
          <Fact label="Версия правил" value={fairness.rulesVersion} />
          <Fact label="Номер раунда" value={fairness.roundNonce} mono />
          <Fact label="Секрет" value={fairness.secretSeed ?? '—'} mono />
          <Fact
            label="Выпавший сектор"
            value={
              fairness.winningSector !== null
                ? String(fairness.winningSector)
                : '—'
            }
          />
          {fairnessItem ? (
            <>
              <Fact
                label="Призовой фонд"
                value={formatTonLabel(fairnessItem.prizeNanotons)}
              />
              <Fact
                label="Джекпот на выходе"
                value={formatTonLabel(fairnessItem.jackpotOutNanotons)}
              />
              <Fact
                label="Выплата"
                value={formatTonLabel(fairnessItem.payoutNanotons)}
              />
            </>
          ) : null}
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="История шара" onBack={onBack} />

      {history.length === 0 ? (
        <GlassCard className="text-center !py-8">
          <p className="text-[13px] text-[#ADB2D5]">Пока нет завершённых раундов.</p>
        </GlassCard>
      ) : (
        <div className="flex flex-col gap-2.5">
          {history.map((item) => (
            <HistoryRow
              key={item.id}
              item={item}
              onFairness={() => {
                triggerHaptic('light');
                setFairnessRoundId(item.roundId);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function HistoryRow({
  item,
  onFairness,
}: {
  item: BallHistoryItem;
  onFairness: () => void;
}) {
  const won = item.outcome === 'win';
  const carry = item.outcome === 'carry';
  const refund = item.outcome === 'refund';
  return (
    <GlassCard className="!p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <StatusBadge
              tone={won ? 'success' : carry || refund ? 'info' : 'failed'}
              label={won ? 'Победа' : carry ? 'Джекпот' : refund ? 'Возврат' : 'Проигрыш'}
            />
            <span className="text-[11px] font-medium text-[#ADB2D5]">
              {item.timeLabel}
            </span>
          </div>
          <div className="mt-2 flex items-center gap-2">
            {item.winningSector ? (
              <SectorChip sector={item.winningSector} size="sm" selected />
            ) : null}
            <p className="text-[14px] font-extrabold text-[#F8F9FF]">
              {refund ? 'Раунд отменён до вращения' : `Сектор ${item.winningSector ?? '—'}`}
            </p>
          </div>
          <p className="mt-0.5 text-[11px] text-[#ADB2D5]">
            Ваши {item.selfSectors.join(', ')} · ставка{' '}
            {formatTonLabel(item.selfStakeNanotons)} · приз{' '}
            {formatTonLabel(item.prizeNanotons)}
          </p>
        </div>
        <p
          className={[
            'shrink-0 dp-tabular text-[15px] font-black',
            won ? 'text-[#24E5B5]' : carry || refund ? 'text-[#AEE1FF]' : 'text-[#FF4D7E]',
          ].join(' ')}
        >
          {won
            ? `+${formatTonLabel(item.netNanotons)}`
            : carry
              ? formatTonLabel(item.jackpotOutNanotons)
              : refund
                ? '0'
                : formatTonLabel(item.netNanotons)}
        </p>
      </div>
      <button
        type="button"
        onClick={onFairness}
        className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-bold text-[#00D1FF] cursor-pointer"
      >
        <Shield className="h-3.5 w-3.5" />
        Проверить честность
      </button>
    </GlassCard>
  );
}

function Fact({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="mt-3 border-t border-[#7A4DFF]/20 pt-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-[#ADB2D5]">
        {label}
      </p>
      <p
        className={[
          'mt-1 break-all text-[12px] font-semibold text-[#F8F9FF]',
          mono ? 'font-mono text-[11px] text-[#AEE1FF]' : '',
        ].join(' ')}
      >
        {value}
      </p>
    </div>
  );
}
