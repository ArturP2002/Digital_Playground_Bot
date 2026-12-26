import { useEffect, useRef, useState } from 'react';
import { GlassCard, ScreenHeader } from '../../components/ui';
import {
  demoPeekBallWinningSector,
  demoSettleBallRound,
  demoStartBallSpinning,
  getDemoBallSnapshot,
  getSelfBallPlayer,
  type BallHistoryItem,
  type BallRound,
  useDemoBall,
} from '../../data/demoBall';
import { formatTonLabel } from '../../lib/nanotons';
import { computeBallPool, type BallSector } from '../../lib/ballMath';
import { triggerHaptic } from '../../lib/telegram';
import { BallGameWheel, type BallGamePhase } from './BallGameWheel';

export interface BallSpinScreenProps {
  round: BallRound;
  onSettled: (historyItem: BallHistoryItem) => void;
}

/** Свободное двойное вращение до reveal сектора. */
const SPIN_FREE_MS = 2200;
/** Пауза после остановки до экрана результата. */
const REVEAL_HOLD_MS = 900;

/**
 * Экран 24: Neon Gravity — колесо CW, шар на внешней дорожке CCW.
 * Исход заранее (commit); анимация подводит к нему.
 */
export function BallSpinScreen({
  round: roundProp,
  onSettled,
}: BallSpinScreenProps) {
  const ball = useDemoBall();
  const round =
    ball.currentRound?.id === roundProp.id ? ball.currentRound : roundProp;

  const [phase, setPhase] = useState<BallGamePhase>('betting');
  const [winningSector, setWinningSector] = useState<BallSector | null>(null);
  const notifiedRef = useRef(false);
  const flowStartedRef = useRef(false);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;

  const self = getSelfBallPlayer(round);
  const pool = computeBallPool(round.jackpotInNanotons, round.newBetsNanotons);

  useEffect(() => {
    notifiedRef.current = false;
    flowStartedRef.current = false;
    setPhase('betting');
    setWinningSector(null);
  }, [round.id]);

  useEffect(() => {
    const publish = (item: BallHistoryItem) => {
      if (notifiedRef.current) return;
      notifiedRef.current = true;
      triggerHaptic('medium');
      onSettledRef.current(item);
    };

    if (round.status === 'settled') {
      const hist = getDemoBallSnapshot().history.find(
        (h) => h.roundId === round.id,
      );
      if (hist) {
        setWinningSector(hist.winningSector);
        setPhase('resolved');
        publish(hist);
      }
      return;
    }

    if (round.status === 'locked') {
      demoStartBallSpinning();
      return;
    }

    if (round.status !== 'running' || flowStartedRef.current) return;

    flowStartedRef.current = true;
    const peek = demoPeekBallWinningSector(round.id);
    setWinningSector(null);
    setPhase('spinning');

    const resolveTimer = window.setTimeout(() => {
      setWinningSector(peek);
      setPhase('resolved');
    }, SPIN_FREE_MS);

    return () => window.clearTimeout(resolveTimer);
  }, [round.id, round.status]);

  const holdTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
      }
    },
    [],
  );

  const handleRevealComplete = () => {
    if (notifiedRef.current) return;
    triggerHaptic('medium');
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      if (notifiedRef.current) return;
      const result = demoSettleBallRound();
      if (result.ok && result.data.historyItem) {
        notifiedRef.current = true;
        onSettledRef.current(result.data.historyItem);
      }
    }, REVEAL_HOLD_MS);
  };

  const alreadySettled = round.status === 'settled';

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Вращение" />

      <BallGameWheel
        roundId={round.id}
        phase={phase}
        winningSector={winningSector}
        highlightedSectors={self?.sectors ?? []}
        instantReveal={alreadySettled}
        onRevealComplete={alreadySettled ? undefined : handleRevealComplete}
      />

      <GlassCard>
        <Row label="Призовой фонд" value={formatTonLabel(pool.prizeNanotons)} />
        <Row
          label="Джекпот на входе"
          value={formatTonLabel(round.jackpotInNanotons)}
        />
        <Row
          label="Новые ставки"
          value={formatTonLabel(round.newBetsNanotons)}
        />
        <Row
          label="Комиссия 4% (только с новых)"
          value={`−${formatTonLabel(pool.feeNanotons)}`}
          muted
        />
        {self ? <Row label="Ваши сектора" value={self.sectors.join(', ')} /> : null}
      </GlassCard>
    </div>
  );
}

function Row({
  label,
  value,
  muted,
}: {
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#7A4DFF]/15 py-2.5 last:border-0">
      <span className="text-[12px] font-semibold text-[#ADB2D5]">{label}</span>
      <span
        className={[
          'dp-tabular text-[13px] font-extrabold',
          muted ? 'text-[#C7CBE8]' : 'text-[#F8F9FF]',
        ].join(' ')}
      >
        {value}
      </span>
    </div>
  );
}
