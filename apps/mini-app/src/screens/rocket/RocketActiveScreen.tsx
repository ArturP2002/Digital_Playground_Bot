import { useEffect, useRef, useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
} from '../../components/ui';
import { useRocketSession } from '../../components/rocket/RocketProvider';
import {
  demoRocketTick,
  demoStartRocketRunning,
  getSelfRocketPlayer,
  type RocketHistoryItem,
  type RocketRound,
} from '../../data/demoRocket';
import { formatTonLabel } from '../../lib/nanotons';
import {
  cashoutWeight,
  computeRocketPool,
  estimatePayoutNanotons,
  formatMultiplierMilli,
  multiplierAtElapsedMs,
  type MultiplierMilli,
} from '../../lib/rocketMath';
import { triggerHaptic } from '../../lib/telegram';
import { RocketFlight, type RocketFlightPhase } from './RocketFlight';

export interface RocketActiveScreenProps {
  round: RocketRound;
  onSettled: (historyItem: RocketHistoryItem) => void;
}

/**
 * Экран 9: активный раунд — общий m(t), однократный cashout.
 * Копирайт: коэффициент веса / оценка выплаты (не окончательная) — без «ставка × множитель».
 */
export function RocketActiveScreen({
  round: roundProp,
  onSettled,
}: RocketActiveScreenProps) {
  const rocket = useRocketSession();
  const [multiplierMilli, setMultiplierMilli] = useState<MultiplierMilli>(1000);
  const [cashoutError, setCashoutError] = useState<string | null>(null);
  const [trackedRound, setTrackedRound] = useState(roundProp);
  const notifiedRef = useRef(false);
  const crashHoldRef = useRef<number | null>(null);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  const loadRound = rocket.loadRound;
  const snapshotElapsedRef = useRef<{ elapsedMs: number; receivedAt: number } | null>(null);
  const [elapsedAnchor, setElapsedAnchor] = useState<{ elapsedMs: number; receivedAt: number } | null>(
    null,
  );

  const round =
    rocket.round?.id === roundProp.id
      ? rocket.round
      : trackedRound.id === roundProp.id
        ? trackedRound
        : roundProp;

  const self = getSelfRocketPlayer(round);
  const cashedOut = self?.cashoutMultiplierMilli !== null && self !== null;
  const pool = computeRocketPool(round.bankNanotons);
  const otherWeights = round.players.reduce((sum, player) => {
    if (player.isSelf || player.cashoutMultiplierMilli === null) return sum;
    return sum + cashoutWeight(player.stakeNanotons, player.cashoutMultiplierMilli);
  }, 0);

  const displayMilli = cashedOut
    ? (self!.cashoutMultiplierMilli as MultiplierMilli)
    : multiplierMilli;

  const selfWeight = self
    ? cashoutWeight(
        self.stakeNanotons,
        cashedOut
          ? (self.cashoutMultiplierMilli as MultiplierMilli)
          : multiplierMilli,
      )
    : 0;

  const estimate = self
    ? estimatePayoutNanotons(pool.prizeNanotons, selfWeight, otherWeights)
    : 0;

  const cashoutsCount = round.players.filter(
    (p) => p.cashoutMultiplierMilli !== null,
  ).length;

  useEffect(() => {
    notifiedRef.current = false;
    snapshotElapsedRef.current = null;
    setElapsedAnchor(null);
    setTrackedRound(roundProp);
    return () => {
      if (crashHoldRef.current !== null) window.clearTimeout(crashHoldRef.current);
    };
  }, [roundProp.id]);

  useEffect(() => {
    if (round.elapsedMs != null) {
      const next = { elapsedMs: round.elapsedMs, receivedAt: Date.now() };
      snapshotElapsedRef.current = next;
      setElapsedAnchor(next);
      if (round.multiplierMilli != null) setMultiplierMilli(round.multiplierMilli);
    }
  }, [round.elapsedMs, round.multiplierMilli, round.id]);

  useEffect(() => {
    const publish = (item: RocketHistoryItem) => {
      if (notifiedRef.current) return;
      notifiedRef.current = true;
      triggerHaptic('medium');
      onSettledRef.current(item);
    };

    const schedulePublish = (item: RocketHistoryItem) => {
      if (notifiedRef.current || crashHoldRef.current !== null) return;
      crashHoldRef.current = window.setTimeout(() => {
        crashHoldRef.current = null;
        publish(item);
      }, 900);
    };

    const histNow = rocket.history.find((h) => h.roundId === roundProp.id);
    if (histNow) {
      if (histNow.outcome === 'refund' && histNow.crashElapsedMs == null) {
        publish(histNow);
        return;
      }
      schedulePublish(histNow);
    }

    if (round.status === 'settled') {
      return;
    }

    if (!rocket.live && round.status === 'locked') {
      demoStartRocketRunning();
    }

    const tickMs = 100;
    const interval = window.setInterval(() => {
      const hist = rocket.history.find((h) => h.roundId === roundProp.id);
      if (hist) {
        if (hist.outcome === 'refund' && hist.crashElapsedMs == null) {
          publish(hist);
          return;
        }
        schedulePublish(hist);
        return;
      }
      if (rocket.live) {
        const snap = snapshotElapsedRef.current;
        const crashMs = round.fairness.crashElapsedMs;
        const rawElapsed = snap
          ? snap.elapsedMs + Math.max(0, Date.now() - snap.receivedAt)
          : round.runningStartedAtMs
            ? Math.max(0, Date.now() - round.runningStartedAtMs)
            : 0;
        const elapsed = crashMs != null ? Math.min(rawElapsed, crashMs) : rawElapsed;
        setMultiplierMilli(multiplierAtElapsedMs(elapsed));
        return;
      }
      const tick = demoRocketTick();
      setMultiplierMilli(tick.multiplierMilli);
      if (tick.justSettled) {
        schedulePublish(tick.justSettled);
      }
    }, tickMs);

    const poll = rocket.live
      ? window.setInterval(() => {
          void loadRound(roundProp.id).then(setTrackedRound).catch(() => undefined);
        }, 400)
      : null;

    return () => {
      window.clearInterval(interval);
      if (poll) window.clearInterval(poll);
    };
  }, [
    loadRound,
    rocket.history,
    rocket.live,
    round.fairness.crashElapsedMs,
    round.runningStartedAtMs,
    round.status,
    roundProp.id,
  ]);

  const handleCashout = () => {
    setCashoutError(null);
    if (cashedOut) return;
    void rocket
      .cashout(roundProp.id)
      .then(() => triggerHaptic('medium'))
      .catch((err: unknown) => {
        setCashoutError(err instanceof Error ? err.message : 'Не удалось зафиксировать');
      });
  };

  const settledHistory = rocket.history.find((h) => h.roundId === roundProp.id);
  const flightPhase: RocketFlightPhase =
    round.status === 'settled' || round.status === 'settling' || Boolean(settledHistory)
      ? 'crashed'
      : round.status === 'running'
        ? 'running'
        : 'waiting';

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Полёт" />

      <RocketFlight
        roundId={round.id}
        phase={flightPhase}
        startAtMs={round.runningStartedAtMs}
        elapsedMs={rocket.live ? (elapsedAnchor?.elapsedMs ?? round.elapsedMs ?? null) : null}
        elapsedReceivedAtMs={rocket.live ? (elapsedAnchor?.receivedAt ?? null) : null}
        crashElapsedMs={round.fairness.crashElapsedMs ?? settledHistory?.crashElapsedMs ?? null}
        multiplierMilli={displayMilli}
        cashedOut={cashedOut}
      />

      <div className="-mt-1 flex flex-col gap-2">
        <div className="flex items-end justify-between gap-3 px-0.5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#ADB2D5]">
              Оценка выплаты
            </p>
            <p className="dp-tabular text-[18px] font-black text-[#AEE1FF]">
              {formatTonLabel(estimate)}
            </p>
          </div>
          <p className="max-w-[52%] text-right text-[10px] leading-snug text-[#ADB2D5]">
            Не окончательная · доля банка по весу
          </p>
        </div>

        {cashedOut ? (
          <GlassCard variant="cyan" className="!py-3 text-center">
            <p className="text-[13px] font-extrabold text-[#F8F9FF]">
              Зафиксировано на {formatMultiplierMilli(self!.cashoutMultiplierMilli!)}
            </p>
            <p className="mt-1 text-[11px] text-[#ADB2D5]">
              Ждём остановку ракеты и расчёт итоговой выплаты
            </p>
          </GlassCard>
        ) : (
          <PrimaryButton fullWidth size="lg" onClick={handleCashout}>
            Зафиксировать
          </PrimaryButton>
        )}

        {cashoutError ? (
          <p className="text-center text-[13px] font-semibold text-[#FF4D7E]" role="alert">
            {cashoutError}
          </p>
        ) : null}
      </div>

      <GlassCard>
        <Row label="Банк раунда" value={formatTonLabel(round.bankNanotons)} />
        <Row
          label="Призовой фонд (−4%)"
          value={formatTonLabel(pool.prizeNanotons)}
        />
        <Row
          label="Ваша ставка"
          value={formatTonLabel(self?.stakeNanotons ?? 0)}
        />
        <Row
          label="Фиксаций в раунде"
          value={`${cashoutsCount} / ${round.players.length}`}
        />
      </GlassCard>

      <p className="text-center text-[11px] leading-snug text-[#ADB2D5]">
        m(t) — коэффициент веса в банке, не «ставка × множитель». Новая ставка во время
        полёта недоступна.
      </p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#7A4DFF]/15 py-2.5 last:border-0">
      <span className="text-[12px] font-semibold text-[#ADB2D5]">{label}</span>
      <span className="dp-tabular text-[13px] font-extrabold text-[#F8F9FF]">
        {value}
      </span>
    </div>
  );
}
