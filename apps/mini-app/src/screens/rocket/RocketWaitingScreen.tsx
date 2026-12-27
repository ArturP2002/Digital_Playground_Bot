import { useEffect, useRef, useState } from 'react';
import {
  GlassCard,
  PlayerAvatar,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
} from '../../components/ui';
import { useRocketSession } from '../../components/rocket/RocketProvider';
import {
  demoFillRocketBots,
  demoLockRocketRound,
  demoStartRocketRunning,
  getDemoRocketSnapshot,
  getSelfRocketPlayer,
  type RocketRound,
} from '../../data/demoRocket';
import { formatTonLabel } from '../../lib/nanotons';
import { computeRocketPool } from '../../lib/rocketMath';
import { triggerHaptic } from '../../lib/telegram';

export interface RocketWaitingScreenProps {
  round: RocketRound;
  onBack: () => void;
  onReadyToFly: () => void;
  onCancel: () => void;
}

const FILL_MS = 2200;
const LOCK_HOLD_MS = 900;

/**
 * Экран 7: ожидание состава → LOCKED → старт полёта.
 */
export function RocketWaitingScreen({
  round: roundProp,
  onBack,
  onReadyToFly,
  onCancel,
}: RocketWaitingScreenProps) {
  const rocket = useRocketSession();
  const round = rocket.round?.id === roundProp.id ? rocket.round : roundProp;
  const [phase, setPhase] = useState<'filling' | 'locking' | 'ready'>('filling');
  const advancedRef = useRef(false);
  const onReadyRef = useRef(onReadyToFly);
  onReadyRef.current = onReadyToFly;

  const self = getSelfRocketPlayer(round);
  const pool = computeRocketPool(round.bankNanotons);
  const need = Math.max(0, rocket.minPlayers - round.players.length);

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

    if (rocket.live) {
      setPhase(round.status === 'locked' ? 'locking' : 'filling');
      return;
    }

    if (round.status === 'locked') {
      setPhase('locking');
      const t = window.setTimeout(() => {
        const started = demoStartRocketRunning();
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
      if ((getDemoRocketSnapshot().currentRound?.players.length ?? 0) < rocket.minPlayers) {
        demoFillRocketBots();
      }
      demoLockRocketRound();
    }, FILL_MS);

    return () => window.clearTimeout(fillTimer);
  }, [round.id, round.status, rocket.live, rocket.minPlayers]);

  const cancel = () => {
    if (round.status !== 'open') return;
    void rocket
      .cancelStake()
      .then(() => {
        triggerHaptic('light');
        onCancel();
      })
      .catch(() => undefined);
  };

  const forceStart = () => {
    if (rocket.live || advancedRef.current) return;
    if (round.status === 'open') {
      if (round.players.length < rocket.minPlayers) {
        demoFillRocketBots();
      }
      demoLockRocketRound();
    }
    const started = demoStartRocketRunning();
    if (started.ok || getDemoRocketSnapshot().currentRound?.status === 'running') {
      advancedRef.current = true;
      triggerHaptic('medium');
      onReadyToFly();
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Ожидание" onBack={onBack} />

      <div className="flex flex-col items-center gap-2">
        <StatusBadge
          tone="pending"
          label={
            phase === 'locking'
              ? 'Раунд заблокирован'
              : need > 0
                ? `Ждём ещё ${need}`
                : 'Состав собран'
          }
        />
        <div
          className="relative flex h-28 w-28 items-center justify-center rounded-full"
          style={{
            background:
              'radial-gradient(circle at 40% 35%, rgba(0, 209, 255, 0.3), transparent 55%), rgba(23, 27, 62, 0.95)',
            boxShadow:
              '0 0 28px -4px rgba(122, 77, 255, 0.55), inset 0 0 0 2px rgba(0, 209, 255, 0.35)',
          }}
        >
          <p className="dp-tabular text-[28px] font-black text-[#00D1FF]">
            {round.players.length}/{rocket.minPlayers}
          </p>
        </div>
        <p className="text-[12px] font-semibold text-[#ADB2D5]">
          {phase === 'locking'
            ? 'Старт полёта…'
            : 'Набор игроков · ставки закрыты после блокировки'}
        </p>
      </div>

      <GlassCard>
        <Row label="Банк" value={formatTonLabel(round.bankNanotons)} />
        <Row
          label="Ваша ставка"
          value={formatTonLabel(self?.stakeNanotons ?? 0)}
        />
        <Row
          label="Приз после 4% (оценка)"
          value={formatTonLabel(pool.prizeNanotons)}
          muted
        />
        <Row
          label="Контрольная сумма фиксации"
          value={`${round.fairness.commitHash.slice(0, 18)}…`}
          mono
        />
      </GlassCard>

      <GlassCard className="!p-3">
        <p className="mb-2 text-[12px] font-bold text-[#F8F9FF]">Участники</p>
        <ul className="flex flex-col gap-2">
          {round.players.map((p) => (
            <li key={p.id} className="flex items-center gap-2.5">
              <PlayerAvatar name={p.displayName} size="sm" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-bold text-[#F8F9FF]">
                {p.displayName}
                {p.isSelf ? ' · вы' : ''}
              </span>
              <span className="dp-tabular text-[12px] font-extrabold text-[#AEE1FF]">
                {formatTonLabel(p.stakeNanotons)}
              </span>
            </li>
          ))}
        </ul>
      </GlassCard>

      {round.status === 'open' ? (
        <div className="flex flex-col gap-2">
          {rocket.live ? null : (
            <PrimaryButton fullWidth size="lg" onClick={forceStart}>
              Собрать состав сейчас
            </PrimaryButton>
          )}
          <SecondaryButton fullWidth onClick={cancel}>
            Отменить ставку
          </SecondaryButton>
        </div>
      ) : null}
    </div>
  );
}

function Row({
  label,
  value,
  muted,
  mono,
}: {
  label: string;
  value: string;
  muted?: boolean;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#7A4DFF]/15 py-2.5 last:border-0">
      <span className="text-[12px] font-semibold text-[#ADB2D5]">{label}</span>
      <span
        className={[
          'text-[13px] font-extrabold',
          mono ? 'font-mono text-[11px] text-[#AEE1FF]' : 'dp-tabular',
          muted ? 'text-[#C7CBE8]' : 'text-[#F8F9FF]',
        ].join(' ')}
      >
        {value}
      </span>
    </div>
  );
}
