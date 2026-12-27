import { Shield } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  GlassCard,
  ScreenHeader,
  StatusBadge,
} from '../../components/ui';
import { useRocketSession } from '../../components/rocket/RocketProvider';
import {
  type RocketFairness,
  type RocketHistoryItem,
} from '../../data/demoRocket';
import { formatTonLabel } from '../../lib/nanotons';
import { formatMultiplierMilli } from '../../lib/rocketMath';
import { triggerHaptic } from '../../lib/telegram';

export interface RocketHistoryScreenProps {
  onBack: () => void;
}

/**
 * Экраны 11–12: история ракеты + commit-reveal fairness.
 */
export function RocketHistoryScreen({ onBack }: RocketHistoryScreenProps) {
  const { history, fairnessFor } = useRocketSession();
  const [fairnessRoundId, setFairnessRoundId] = useState<string | null>(null);
  const [fairness, setFairness] = useState<RocketFairness | null>(null);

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
            Контрольная сумма опубликована до закрытия ставок. Секрет и момент остановки раскрыты после расчёта.
          </p>
          <Fact label="Контрольная сумма фиксации" value={fairness.commitHash} mono />
          <Fact label="Версия правил" value={fairness.rulesVersion} />
          <Fact label="Номер раунда" value={fairness.roundNonce} mono />
          <Fact label="Секрет" value={fairness.secretSeed ?? '—'} mono />
          <Fact
            label="Время до остановки"
            value={
              fairness.crashElapsedMs !== null
                ? `${fairness.crashElapsedMs} мс`
                : '—'
            }
            mono
          />
          <Fact
            label="Коэффициент остановки"
            value={
              fairness.crashMultiplierMilli
                ? formatMultiplierMilli(fairness.crashMultiplierMilli)
                : '—'
            }
          />
          {fairnessItem ? (
            <>
              <Fact
                label="Банк"
                value={formatTonLabel(fairnessItem.bankNanotons)}
              />
              <Fact
                label="Итоговая выплата"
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
      <ScreenHeader title="История ракеты" onBack={onBack} />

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
  item: RocketHistoryItem;
  onFairness: () => void;
}) {
  const won = item.outcome === 'win';
  const refund = item.outcome === 'refund';
  return (
    <GlassCard className="!p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <StatusBadge
              tone={won ? 'success' : refund ? 'info' : 'failed'}
              label={won ? 'Выплата' : refund ? 'Возврат' : 'Без выплаты'}
            />
            <span className="text-[11px] font-medium text-[#ADB2D5]">
              {item.timeLabel}
            </span>
          </div>
          <p className="mt-2 text-[14px] font-extrabold text-[#F8F9FF]">
            {refund && item.crashElapsedMs == null
              ? 'Раунд отменён до полёта'
              : `Остановка ${formatMultiplierMilli(item.crashMultiplierMilli)}${
                  item.cashedOut && item.cashoutMultiplierMilli
                    ? ` · вес ${formatMultiplierMilli(item.cashoutMultiplierMilli)}`
                    : ' · без фиксации'
                }`}
          </p>
          <p className="mt-0.5 text-[11px] text-[#ADB2D5]">
            Ставка {formatTonLabel(item.selfStakeNanotons)} · банк{' '}
            {formatTonLabel(item.bankNanotons)} · фиксаций {item.cashoutsCount}/
            {item.playersCount}
          </p>
        </div>
        <p
          className={[
            'shrink-0 dp-tabular text-[15px] font-black',
            won ? 'text-[#24E5B5]' : refund ? 'text-[#AEE1FF]' : 'text-[#FF4D7E]',
          ].join(' ')}
        >
          {won
            ? `+${formatTonLabel(item.netNanotons)}`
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
