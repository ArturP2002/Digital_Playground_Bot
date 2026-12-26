import { useEffect, useRef, useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
} from '../../components/ui';
import {
  demoRocketCashout,
  demoRocketTick,
  demoStartRocketRunning,
  getOtherCashoutWeightsSum,
  getSelfRocketPlayer,
  type RocketHistoryItem,
  type RocketRound,
  useDemoRocket,
} from '../../data/demoRocket';
import { formatTonLabel } from '../../lib/nanotons';
import {
  cashoutWeight,
  computeRocketPool,
  estimatePayoutNanotons,
  formatMultiplierMilli,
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
  const rocket = useDemoRocket();
  const round =
    rocket.currentRound?.id === roundProp.id
      ? rocket.currentRound
      : roundProp;

  const [multiplierMilli, setMultiplierMilli] = useState<MultiplierMilli>(1000);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [cashoutError, setCashoutError] = useState<string | null>(null);
  const notifiedRef = useRef(false);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;

  const self = getSelfRocketPlayer(round);
  const cashedOut = self?.cashoutMultiplierMilli !== null && self !== null;
  const pool = computeRocketPool(round.bankNanotons);
  const otherWeights = getOtherCashoutWeightsSum(round);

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

  // Сброс guard только при смене раунда (не при обновлении history после settle).
  useEffect(() => {
    notifiedRef.current = false;
  }, [round.id]);

  useEffect(() => {
    const publish = (item: RocketHistoryItem) => {
      if (notifiedRef.current) return;
      notifiedRef.current = true;
      triggerHaptic('medium');
      onSettledRef.current(item);
    };

    if (round.status === 'settled') {
      const hist = rocket.history.find((h) => h.roundId === round.id);
      if (hist) publish(hist);
      return;
    }

    if (round.status === 'locked') {
      demoStartRocketRunning();
    }

    const interval = window.setInterval(() => {
      const tick = demoRocketTick();
      setElapsedMs(tick.elapsedMs);
      setMultiplierMilli(tick.multiplierMilli);
      if (tick.justSettled) {
        publish(tick.justSettled);
      }
    }, 100);

    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        const tick = demoRocketTick();
        if (tick.justSettled) publish(tick.justSettled);
      }
    };
    document.addEventListener('visibilitychange', onHide);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onHide);
    };
    // history намеренно не в deps: иначе settle перезапускал interval.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rocket.history только в fallback-эффекте
  }, [round.id, round.status]);

  // Fallback, если settle прошёл вне interval (visibility / unmount sibling).
  useEffect(() => {
    if (round.status !== 'settled' || notifiedRef.current) return;
    const hist = rocket.history.find((h) => h.roundId === round.id);
    if (hist) {
      notifiedRef.current = true;
      onSettledRef.current(hist);
    }
  }, [round.status, round.id, rocket.history]);

  const handleCashout = () => {
    setCashoutError(null);
    if (cashedOut) return;
    // Живой elapsed, не stale state с прошлого тика.
    const liveElapsed =
      round.runningStartedAtMs !== null
        ? Math.max(0, Date.now() - round.runningStartedAtMs)
        : elapsedMs;
    const result = demoRocketCashout(liveElapsed);
    if (!result.ok) {
      setCashoutError(
        result.error === 'CRASHED'
          ? 'Ракета уже остановилась'
          : result.error === 'ALREADY_CASHOUT'
            ? 'Фиксация уже сделана'
            : 'Не удалось зафиксировать',
      );
      return;
    }
    triggerHaptic('medium');
  };

  const flightPhase: RocketFlightPhase =
    round.status === 'settled' || round.status === 'settling'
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
        crashElapsedMs={round.fairness.crashElapsedMs}
        multiplierMilli={displayMilli}
        cashedOut={cashedOut}
      />

      {/* CTA сразу под диаграммой — без скролла во время полёта */}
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
