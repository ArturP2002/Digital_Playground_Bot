import { useEffect, useRef, useState } from 'react';
import { useBallSession } from '../../components/ball/BallProvider';
import { GlassCard, ScreenHeader } from '../../components/ui';
import {
  demoPeekBallWinningSector,
  demoSettleBallRound,
  demoStartBallSpinning,
  getDemoBallSnapshot,
  getSelfBallPlayer,
  type BallHistoryItem,
  type BallRound,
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
  const ball = useBallSession();
  const [trackedRound, setTrackedRound] = useState(roundProp);
  const round =
    ball.round?.id === roundProp.id
      ? ball.round
      : trackedRound.id === roundProp.id
        ? trackedRound
        : roundProp;

  const [phase, setPhase] = useState<BallGamePhase>('betting');
  const [winningSector, setWinningSector] = useState<BallSector | null>(null);
  const notifiedRef = useRef(false);
  const flowStartedRef = useRef(false);
  const animationDoneRef = useRef(false);
  const pendingHistoryRef = useRef<BallHistoryItem | null>(null);
  const resolveTimerRef = useRef<number | null>(null);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  const loadRound = ball.loadRound;

  const self = getSelfBallPlayer(round);
  const pool = computeBallPool(round.jackpotInNanotons, round.newBetsNanotons);
  const historyItem = ball.history.find((h) => h.roundId === roundProp.id) ?? null;

  useEffect(() => {
    notifiedRef.current = false;
    flowStartedRef.current = false;
    animationDoneRef.current = false;
    pendingHistoryRef.current = null;
    if (resolveTimerRef.current !== null) {
      window.clearTimeout(resolveTimerRef.current);
      resolveTimerRef.current = null;
    }
    setPhase('betting');
    setWinningSector(null);
    setTrackedRound(roundProp);
  }, [roundProp.id]);

  useEffect(() => {
    if (!ball.live) return;
    const poll = window.setInterval(() => {
      void loadRound(roundProp.id).then(setTrackedRound).catch(() => undefined);
    }, 400);
    return () => window.clearInterval(poll);
  }, [ball.live, loadRound, roundProp.id]);

  useEffect(() => {
    const publish = (item: BallHistoryItem) => {
      if (notifiedRef.current) return;
      notifiedRef.current = true;
      triggerHaptic('medium');
      onSettledRef.current(item);
    };

    const resolvedHistory =
      historyItem ??
      (round.status === 'settled' && !ball.live
        ? getDemoBallSnapshot().history.find((h) => h.roundId === round.id) ?? null
        : null);

    if (resolvedHistory) {
      pendingHistoryRef.current = resolvedHistory;
    }

    if (resolvedHistory && !flowStartedRef.current && (round.status === 'settled' || !ball.live)) {
      if (resolvedHistory.winningSector) setWinningSector(resolvedHistory.winningSector);
      setPhase('resolved');
      animationDoneRef.current = true;
      publish(resolvedHistory);
      return;
    }

    if (resolvedHistory && animationDoneRef.current) {
      publish(resolvedHistory);
      return;
    }

    if (round.status === 'locked') {
      if (!ball.live) demoStartBallSpinning();
      return;
    }

    if ((round.status !== 'running' && round.status !== 'settled' && round.status !== 'settling') || flowStartedRef.current) {
      return;
    }

    const peek = ball.live
      ? round.fairness.winningSector ?? resolvedHistory?.winningSector ?? null
      : demoPeekBallWinningSector(round.id);
    if (!peek) return;

    flowStartedRef.current = true;
    setWinningSector(null);
    setPhase('spinning');

    resolveTimerRef.current = window.setTimeout(() => {
      resolveTimerRef.current = null;
      setWinningSector(peek);
      setPhase('resolved');
    }, SPIN_FREE_MS);
  }, [
    ball.live,
    historyItem?.id,
    round.fairness.winningSector,
    round.id,
    round.status,
  ]);

  const holdTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
      }
      if (resolveTimerRef.current !== null) {
        window.clearTimeout(resolveTimerRef.current);
      }
    },
    [],
  );

  const handleRevealComplete = () => {
    if (notifiedRef.current) return;
    animationDoneRef.current = true;
    triggerHaptic('medium');
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      if (notifiedRef.current) return;
      if (ball.live) {
        const pending = pendingHistoryRef.current;
        if (pending) {
          notifiedRef.current = true;
          onSettledRef.current(pending);
          return;
        }
        void loadRound(roundProp.id)
          .then(() => undefined)
          .catch(() => undefined);
        return;
      }
      const result = demoSettleBallRound();
      if (result.ok && result.data.historyItem) {
        notifiedRef.current = true;
        onSettledRef.current(result.data.historyItem);
      }
    }, REVEAL_HOLD_MS);
  };

  const alreadySettled =
    !flowStartedRef.current && (round.status === 'settled' || Boolean(historyItem));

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
