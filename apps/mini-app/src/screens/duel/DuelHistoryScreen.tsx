import { Shield } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  GlassCard,
  ScreenHeader,
  StatusBadge,
} from '../../components/ui';
import { useDuelSession } from '../../components/duel/DuelProvider';
import {
  getDuelFairness,
  type DuelFairness,
  type DuelHistoryItem,
} from '../../data/demoDuel';
import { formatTonLabel } from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface DuelHistoryScreenProps {
  onBack: () => void;
  /** Если задан — сразу открыть fairness этой комнаты. */
  initialFairnessRoomId?: string | null;
}

/**
 * Экран 20: история дуэлей + commit-reveal fairness.
 */
export function DuelHistoryScreen({
  onBack,
  initialFairnessRoomId = null,
}: DuelHistoryScreenProps) {
  const duel = useDuelSession();
  const history = duel.history;
  const [fairnessRoomId, setFairnessRoomId] = useState<string | null>(
    initialFairnessRoomId,
  );
  const [liveFairness, setLiveFairness] = useState<DuelFairness | null>(null);

  const fairness = fairnessRoomId
    ? duel.live
      ? liveFairness
      : getDuelFairness(fairnessRoomId)
    : null;
  const fairnessItem = fairnessRoomId
    ? history.find((h) => h.roomId === fairnessRoomId)
    : null;

  useEffect(() => {
    setLiveFairness(null);
    if (!fairnessRoomId || !duel.live) return;
    const item = history.find((h) => h.roomId === fairnessRoomId);
    if (!item?.roundId) return;
    void duel
      .fairnessFor({
        id: item.roomId,
        visibility: 'public',
        status: 'settled',
        invitationToken: null,
        creator: { id: 'x', displayName: '', stakeNanotons: 1, confirmed: true, isSelf: true },
        opponent: null,
        fairness: {
          commitHash: item.commitHash,
          roundNonce: item.roomId,
          rulesVersion: '',
          secretSeed: item.secretSeed,
          roll: item.roll,
        },
        winnerSide: null,
        settledAt: item.createdAt,
        createdAt: item.createdAt,
        roundId: item.roundId,
      })
      .then((data) => {
        if (data) setLiveFairness(data);
      });
  }, [duel, fairnessRoomId, history]);

  if (fairnessRoomId && fairness) {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Честность" onBack={() => setFairnessRoomId(null)} />
        <GlassCard variant="cyan">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#00D1FF]" />
            <p className="text-[14px] font-extrabold text-[#F8F9FF]">Проверка честности</p>
          </div>
          <p className="mt-2 text-[12px] leading-snug text-[#ADB2D5]">
            Контрольная сумма опубликована до блокировки раунда. Секрет и результат розыгрыша раскрыты после расчёта.
          </p>
          <Fact label="Контрольная сумма фиксации" value={fairness.commitHash} mono />
          <Fact label="Версия правил" value={fairness.rulesVersion} />
          <Fact label="Номер раунда" value={fairness.roundNonce} mono />
          <Fact label="Секрет" value={fairness.secretSeed ?? '—'} mono />
          <Fact
            label="Результат розыгрыша"
            value={fairness.roll !== null ? String(fairness.roll) : '—'}
            mono
          />
          {fairnessItem ? (
            <>
              <Fact
                label="Банк"
                value={formatTonLabel(fairnessItem.bankNanotons)}
              />
              <Fact
                label="Исход"
                value={fairnessItem.outcome === 'win' ? 'Победа' : 'Поражение'}
              />
            </>
          ) : null}
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="История дуэлей" onBack={onBack} />

      {history.length === 0 ? (
        <GlassCard className="text-center !py-8">
          <p className="text-[13px] text-[#ADB2D5]">Пока нет завершённых дуэлей.</p>
        </GlassCard>
      ) : (
        <div className="flex flex-col gap-2.5">
          {history.map((item) => (
            <HistoryRow
              key={item.id}
              item={item}
              onFairness={() => {
                triggerHaptic('light');
                setFairnessRoomId(item.roomId);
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
  item: DuelHistoryItem;
  onFairness: () => void;
}) {
  const won = item.outcome === 'win';
  return (
    <GlassCard className="!p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <StatusBadge
              tone={won ? 'success' : 'failed'}
              label={won ? 'Победа' : 'Поражение'}
            />
            <span className="text-[11px] font-medium text-[#ADB2D5]">{item.timeLabel}</span>
          </div>
          <p className="mt-2 truncate text-[14px] font-extrabold text-[#F8F9FF]">
            против {item.opponentName}
          </p>
          <p className="mt-0.5 text-[11px] text-[#ADB2D5]">
            {formatTonLabel(item.selfStakeNanotons)} против{' '}
            {formatTonLabel(item.opponentStakeNanotons)} · банк{' '}
            {formatTonLabel(item.bankNanotons)}
          </p>
        </div>
        <p
          className={[
            'shrink-0 dp-tabular text-[15px] font-black',
            won ? 'text-[#24E5B5]' : 'text-[#FF4D7E]',
          ].join(' ')}
        >
          {won
            ? `+${formatTonLabel(item.netNanotons)}`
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
