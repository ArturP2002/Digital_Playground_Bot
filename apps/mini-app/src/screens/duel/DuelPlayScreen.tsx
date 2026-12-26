import { useEffect, useRef, useState } from 'react';
import { ScreenHeader } from '../../components/ui';
import {
  demoSettleDuel,
  getDemoDuelSnapshot,
  getDuelMatchPreview,
  type DuelHistoryItem,
  type DuelRoom,
} from '../../data/demoDuel';
import { formatTonLabel } from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';
import {
  DuelArena,
  type DuelArenaPhase,
  type DuelArenaWinner,
} from './DuelArena';
import { DuelMatchupCard } from './DuelMatchupCard';

export interface DuelPlayScreenProps {
  room: DuelRoom;
  onSettled: (historyItem: DuelHistoryItem) => void;
}

/** Длительность противостояния до серверного reveal (демо). */
const MATCH_MS = 3200;
/** Пауза на вспышку / показ победителя перед экраном результата. */
const REVEAL_HOLD_MS = 1100;

/**
 * Экран 18: активный матч — ровно один исход (без «раунд N из 5»).
 * Neon Clash: анимация не выбирает победителя — только раскрывает settle.
 */
export function DuelPlayScreen({ room, onSettled }: DuelPlayScreenProps) {
  const [phase, setPhase] = useState<DuelArenaPhase>('countdown');
  const [winner, setWinner] = useState<DuelArenaWinner | null>(null);
  const [countdownKey, setCountdownKey] = useState(0);
  const notifiedRef = useRef(false);
  const settledRef = useRef(false);
  const revealTimerRef = useRef<number | null>(null);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;

  const preview = getDuelMatchPreview(room);
  const opponent = room.opponent;
  const selfIsCreator = room.creator.isSelf;

  const blueName = selfIsCreator
    ? room.creator.displayName
    : (opponent?.displayName ?? 'Вы');
  const pinkName = selfIsCreator
    ? (opponent?.displayName ?? 'Соперник')
    : room.creator.displayName;

  /** blue = левый боец = «вы» в текущем UI; pink = соперник. */
  const mapWinner = (winnerSide: 'A' | 'B'): DuelArenaWinner => {
    if (selfIsCreator) return winnerSide === 'A' ? 'blue' : 'pink';
    return winnerSide === 'B' ? 'blue' : 'pink';
  };

  const publish = (item: DuelHistoryItem) => {
    if (notifiedRef.current) return;
    notifiedRef.current = true;
    triggerHaptic('medium');
    onSettledRef.current(item);
  };

  const clearRevealTimer = () => {
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
  };

  const beginReveal = (side: 'A' | 'B', historyItem: DuelHistoryItem) => {
    setWinner(mapWinner(side));
    setPhase('revealing');
    triggerHaptic('medium');
    clearRevealTimer();
    revealTimerRef.current = window.setTimeout(() => {
      revealTimerRef.current = null;
      setPhase('finished');
      publish(historyItem);
    }, REVEAL_HOLD_MS);
  };

  // Сброс guard только при смене комнаты (не при status → settled).
  useEffect(() => {
    notifiedRef.current = false;
    settledRef.current = false;
    clearRevealTimer();
    setPhase('countdown');
    setWinner(null);
    setCountdownKey((k) => k + 1);
  }, [room.id]);

  useEffect(() => {
    if (room.status === 'settled') {
      // Матч уже добит (локально или снаружи). Если reveal ещё не запущен — стартуем.
      if (settledRef.current || notifiedRef.current || revealTimerRef.current !== null) {
        return;
      }
      const snap = getDemoDuelSnapshot();
      const hist = snap.history.find((h) => h.roomId === room.id);
      const side = snap.rooms.find((r) => r.id === room.id)?.winnerSide ?? null;
      if (!hist) return;
      settledRef.current = true;
      if (side) beginReveal(side, hist);
      else publish(hist);
      return;
    }

    if (room.status !== 'running' && room.status !== 'locked') return;

    const finishWithSettle = () => {
      if (settledRef.current || notifiedRef.current) return;

      const result = demoSettleDuel(room.id);
      if (!result.ok) {
        // Не ставим settledRef: даём шанс повторить (visibility / fallback).
        return;
      }

      settledRef.current = true;
      const side = result.data.room.winnerSide;
      if (!side) {
        publish(result.data.historyItem);
        return;
      }
      beginReveal(side, result.data.historyItem);
    };

    const matchTimer = window.setTimeout(finishWithSettle, MATCH_MS);

    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        finishWithSettle();
      }
    };
    document.addEventListener('visibilitychange', onHide);

    return () => {
      window.clearTimeout(matchTimer);
      document.removeEventListener('visibilitychange', onHide);
      // Reveal-таймер не чистим здесь: смена status→settled не должна рвать переход к результату.
      // Не settle в cleanup: StrictMode remount. Tab-leave → DuelScreen settle.
    };
    // beginReveal / publish замыкаются на актуальный room.id
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.id, room.status]);

  // Fallback: если reveal-таймер потерялся, всё равно уходим на результат.
  useEffect(() => {
    if (room.status !== 'settled' || notifiedRef.current) return;
    if (revealTimerRef.current !== null) return;
    const hist = getDemoDuelSnapshot().history.find((h) => h.roomId === room.id);
    if (!hist) return;
    const timer = window.setTimeout(() => {
      if (!notifiedRef.current) publish(hist);
    }, REVEAL_HOLD_MS + 200);
    return () => window.clearTimeout(timer);
  }, [room.status, room.id]);

  useEffect(
    () => () => {
      clearRevealTimer();
    },
    [],
  );

  if (!opponent || !preview) {
    return (
      <div className="mx-auto max-w-[430px] px-4 pt-3">
        <ScreenHeader title="Матч" />
        <p className="mt-4 text-[13px] text-[#ADB2D5]">Нет данных матча.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Матч" />

      <DuelArena
        key={`${room.id}-${countdownKey}`}
        phase={phase}
        serverTimeLeftMs={MATCH_MS}
        winner={winner}
        blueName={blueName}
        pinkName={pinkName}
      />

      <DuelMatchupCard
        left={{
          name: blueName,
          stakeNanotons: selfIsCreator
            ? room.creator.stakeNanotons
            : opponent.stakeNanotons,
          chanceHundredths: selfIsCreator
            ? preview.creatorChanceHundredths
            : preview.opponentChanceHundredths,
          highlight: 'cyan',
          badge: 'Вы',
        }}
        right={{
          name: pinkName,
          stakeNanotons: selfIsCreator
            ? opponent.stakeNanotons
            : room.creator.stakeNanotons,
          chanceHundredths: selfIsCreator
            ? preview.opponentChanceHundredths
            : preview.creatorChanceHundredths,
          highlight: 'magenta',
        }}
        bankNanotons={preview.bankNanotons}
        feeNanotons={preview.feeNanotons}
        prizeNanotons={preview.prizeNanotons}
      />

      <p className="text-center text-[11px] leading-snug text-[#ADB2D5]">
        Банк {formatTonLabel(preview.bankNanotons)} · комиссия 4% уже в призе{' '}
        {formatTonLabel(preview.prizeNanotons)}. Исход один — не серия раундов.
      </p>
    </div>
  );
}
