import { CheckCircle2, History, RotateCcw, XCircle } from 'lucide-react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
} from '../../components/ui';
import { type DuelHistoryItem, type DuelRoom } from '../../data/demoDuel';
import { formatTonLabel } from '../../lib/nanotons';

export interface DuelResultScreenProps {
  room: DuelRoom | null;
  historyItem: DuelHistoryItem;
  onNewDuel: () => void;
  onOpenHistory: () => void;
  onBackToLobby: () => void;
}

/**
 * Экран 19: результат — победа / поражение, разбивка банка и 4% комиссии.
 */
export function DuelResultScreen({
  room,
  historyItem,
  onNewDuel,
  onOpenHistory,
  onBackToLobby,
}: DuelResultScreenProps) {
  const won = historyItem.outcome === 'win';

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Результат" onBack={onBackToLobby} />

      <GlassCard
        variant={won ? 'cyan' : 'magenta'}
        className="text-center"
        style={{
          background: won
            ? 'linear-gradient(160deg, rgba(36, 229, 181, 0.18), rgba(23, 27, 62, 0.95))'
            : 'linear-gradient(160deg, rgba(255, 77, 126, 0.16), rgba(23, 27, 62, 0.95))',
        }}
      >
        <div className="flex justify-center">
          {won ? (
            <CheckCircle2 className="h-12 w-12 text-[#24E5B5]" />
          ) : (
            <XCircle className="h-12 w-12 text-[#FF4D7E]" />
          )}
        </div>
        <h2 className="mt-3 text-[22px] font-extrabold text-[#F8F9FF]">
          {won ? 'Победа!' : 'Поражение'}
        </h2>
        <p className="mt-1 text-[13px] text-[#ADB2D5]">
          против {historyItem.opponentName}
        </p>
        <p
          className={[
            'mt-3 dp-tabular text-[28px] font-black',
            won ? 'text-[#24E5B5]' : 'text-[#FF4D7E]',
          ].join(' ')}
        >
          {won
            ? `+${formatTonLabel(historyItem.payoutNanotons)}`
            : formatTonLabel(-historyItem.selfStakeNanotons)}
        </p>
        <div className="mt-3 flex justify-center">
          <StatusBadge
            tone={won ? 'success' : 'failed'}
            label={won ? 'Выплата зачислена' : 'Ставка списана'}
          />
        </div>
      </GlassCard>

      <GlassCard>
        <Row label="Общий банк" value={formatTonLabel(historyItem.bankNanotons)} />
        <Row
          label="Комиссия 4%"
          value={`−${formatTonLabel(historyItem.feeNanotons)}`}
          muted
        />
        <Row
          label="Приз победителя"
          value={formatTonLabel(historyItem.prizeNanotons)}
          accent
        />
        <Row
          label="Ваша ставка"
          value={formatTonLabel(historyItem.selfStakeNanotons)}
        />
        <Row
          label="Итоговая выплата"
          value={formatTonLabel(historyItem.payoutNanotons)}
          accent={won}
        />
      </GlassCard>

      {room?.fairness.secretSeed ? (
        <GlassCard className="!py-3">
          <p className="text-[12px] font-bold text-[#F8F9FF]">Честность (раскрытие)</p>
          <p className="mt-1 break-all font-mono text-[10px] text-[#AEE1FF]">
            секрет: {room.fairness.secretSeed}
          </p>
          <p className="mt-1 break-all font-mono text-[10px] text-[#ADB2D5]">
            розыгрыш: {room.fairness.roll} · контрольная сумма фиксации: {room.fairness.commitHash}
          </p>
        </GlassCard>
      ) : null}

      <PrimaryButton
        fullWidth
        size="lg"
        icon={<RotateCcw className="h-4 w-4" />}
        onClick={onNewDuel}
      >
        Новая дуэль
      </PrimaryButton>
      <SecondaryButton
        fullWidth
        icon={<History className="h-4 w-4" />}
        onClick={onOpenHistory}
      >
        История дуэлей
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
