import { useEffect, useRef, useState } from 'react';
import { useBallSession } from '../../components/ball/BallProvider';
import {
  GlassCard,
  PlayerAvatar,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  SectorChip,
  StatusBadge,
} from '../../components/ui';
import {
  demoFillBallBots,
  demoLockBallRound,
  demoStartBallSpinning,
  getBallSectorTotals,
  getDemoBallSnapshot,
  getSelfBallPlayer,
  type BallRound,
} from '../../data/demoBall';
import { BALL_SECTORS } from '../../lib/ballMath';
import { formatTonLabel } from '../../lib/nanotons';
import { computeBallPool } from '../../lib/ballMath';
import { triggerHaptic } from '../../lib/telegram';

export interface BallBettingScreenProps {
  round: BallRound;
  onBack: () => void;
  onReadyToSpin: () => void;
  onCancel: () => void;
}

const FILL_MS = 2400;
const LOCK_HOLD_MS = 900;

/**
 * Экран 23: сбор ставок → LOCKED → старт вращения.
 */
export function BallBettingScreen({
  round: roundProp,
  onBack,
  onReadyToSpin,
  onCancel,
}: BallBettingScreenProps) {
  const ball = useBallSession();
  const round =
    ball.round?.id === roundProp.id ? ball.round : roundProp;
  const [phase, setPhase] = useState<'filling' | 'locking' | 'ready'>('filling');
  const advancedRef = useRef(false);
  const onReadyRef = useRef(onReadyToSpin);
  onReadyRef.current = onReadyToSpin;

  const self = getSelfBallPlayer(round);
  const pool = computeBallPool(round.jackpotInNanotons, round.newBetsNanotons);
  const sectorTotals = getBallSectorTotals(round);
  const need = Math.max(0, ball.minPlayers - round.players.length);

  useEffect(() => {
    if (round.status === 'cancelled') {
      onCancel();
      return;
    }

    if (round.status === 'running' || round.status === 'settling' || round.status === 'settled') {
      if (!advancedRef.current) {
        advancedRef.current = true;
        onReadyRef.current();
      }
      return;
    }

    if (ball.live) {
      setPhase(round.status === 'locked' ? 'locking' : 'filling');
      return;
    }

    if (round.status === 'locked') {
      setPhase('locking');
      const t = window.setTimeout(() => {
        const started = demoStartBallSpinning();
        if (started.ok && !advancedRef.current) {
          advancedRef.current = true;
          triggerHaptic('medium');
          onReadyRef.current();
        }
      }, LOCK_HOLD_MS);
      return () => window.clearTimeout(t);
    }

    setPhase('filling');
    const fillTimer = window.setTimeout(() => {
      const current = getDemoBallSnapshot().currentRound;
      if (current && current.players.length < ball.minPlayers) {
        demoFillBallBots();
      }
      demoLockBallRound();
    }, FILL_MS);

    return () => window.clearTimeout(fillTimer);
  }, [ball.live, ball.minPlayers, round.id, round.status]);

  const cancel = () => {
    if (round.status !== 'open') return;
    void ball
      .cancelStake()
      .then(() => {
        triggerHaptic('light');
        onCancel();
      })
      .catch(() => undefined);
  };

  const forceSpin = () => {
    if (ball.live || advancedRef.current) return;
    if (round.status === 'open') {
      if (round.players.length < ball.minPlayers) {
        demoFillBallBots();
      }
      demoLockBallRound();
    }
    const started = demoStartBallSpinning();
    if (
      started.ok ||
      getDemoBallSnapshot().currentRound?.status === 'running'
    ) {
      advancedRef.current = true;
      triggerHaptic('medium');
      onReadyToSpin();
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Сбор ставок" onBack={onBack} />

      <GlassCard>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12px] font-semibold text-[#ADB2D5]">Банк раунда</p>
          <StatusBadge
            tone={phase === 'filling' ? 'pending' : 'info'}
            label={
              phase === 'filling'
                ? need > 0
                  ? `Ждём ещё ${need}`
                  : 'Сбор…'
                : 'Блокировка'
            }
          />
        </div>
        <p className="mt-2 dp-tabular text-[24px] font-black text-[#00D1FF]">
          {formatTonLabel(pool.prizeNanotons)}
        </p>
        <p className="mt-1 text-[12px] text-[#ADB2D5]">
          Джекпот {formatTonLabel(round.jackpotInNanotons)} + ставки{' '}
          {formatTonLabel(round.newBetsNanotons)} − 4% ≈{' '}
          {formatTonLabel(pool.feeNanotons)}
        </p>
      </GlassCard>

      <GlassCard>
        <p className="mb-2 text-[12px] font-semibold text-[#ADB2D5]">
          Ставки по секторам
        </p>
        <div className="grid grid-cols-3 gap-2">
          {BALL_SECTORS.map((sector) => (
            <div
              key={sector}
              className="flex flex-col items-center gap-1.5 rounded-2xl border border-[#7A4DFF]/25 bg-[#0B0F24]/50 px-2 py-2.5"
            >
              <SectorChip sector={sector} size="sm" selected={self?.sectors.includes(sector)} />
              <span className="dp-tabular text-[11px] font-extrabold text-[#AEE1FF]">
                {formatTonLabel(sectorTotals[sector])}
              </span>
            </div>
          ))}
        </div>
      </GlassCard>

      <GlassCard>
        <p className="mb-2 text-[12px] font-semibold text-[#ADB2D5]">Игроки</p>
        <ul className="flex flex-col gap-2.5">
          {round.players.map((p) => (
            <li key={p.id} className="flex items-center gap-2.5">
              <PlayerAvatar name={p.displayName} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-bold text-[#F8F9FF]">
                  {p.displayName}
                  {p.isSelf ? ' · вы' : ''}
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {p.sectors.map((s) => (
                    <SectorChip key={s} sector={s} size="sm" selected />
                  ))}
                </div>
              </div>
              <span className="dp-tabular shrink-0 text-[12px] font-extrabold text-[#AEE1FF]">
                {formatTonLabel(p.totalStakeNanotons)}
              </span>
            </li>
          ))}
        </ul>
      </GlassCard>

      {self ? (
        <GlassCard className="!py-3" variant="cyan">
          <p className="text-[12px] text-[#ADB2D5]">Ваши сектора</p>
          <p className="mt-1 text-[14px] font-extrabold text-[#F8F9FF]">
            {self.sectors.join(', ')} · {formatTonLabel(self.stakePerSectorNanotons)}{' '}
            / сектор
          </p>
        </GlassCard>
      ) : null}

      {ball.live ? null : (
        <PrimaryButton fullWidth size="lg" onClick={forceSpin}>
          {phase === 'locking' ? 'Запуск…' : 'К вращению'}
        </PrimaryButton>
      )}
      {round.status === 'open' ? (
        <SecondaryButton fullWidth onClick={cancel}>
          Отменить ставку
        </SecondaryButton>
      ) : null}
    </div>
  );
}
