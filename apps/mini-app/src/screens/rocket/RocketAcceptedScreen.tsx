import { CheckCircle2 } from 'lucide-react';
import { useEffect } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  StatusBadge,
} from '../../components/ui';
import { useRocketSession } from '../../components/rocket/RocketProvider';
import {
  getSelfRocketPlayer,
  type RocketRound,
} from '../../data/demoRocket';
import { formatTonLabel } from '../../lib/nanotons';
import { computeRocketPool } from '../../lib/rocketMath';

export interface RocketAcceptedScreenProps {
  round: RocketRound;
  onContinue: () => void;
  onBack: () => void;
}

const AUTO_MS = 1600;

/**
 * Экран 8: ставка принята — резерв locked, переход к ожиданию.
 */
export function RocketAcceptedScreen({
  round,
  onContinue,
  onBack,
}: RocketAcceptedScreenProps) {
  const rocket = useRocketSession();
  const self = getSelfRocketPlayer(round);
  const pool = computeRocketPool(round.bankNanotons);

  useEffect(() => {
    const t = window.setTimeout(() => onContinue(), AUTO_MS);
    return () => window.clearTimeout(t);
  }, [onContinue]);

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Ставка принята" onBack={onBack} />

      <GlassCard
        variant="cyan"
        className="text-center"
        style={{
          background:
            'linear-gradient(160deg, rgba(0, 209, 255, 0.16), rgba(23, 27, 62, 0.95))',
        }}
      >
        <div className="flex justify-center">
          <CheckCircle2 className="h-12 w-12 text-[#00D1FF]" />
        </div>
        <h2 className="mt-3 text-[22px] font-extrabold text-[#F8F9FF]">
          Ставка зарезервирована
        </h2>
        <p className="mt-2 dp-tabular text-[28px] font-black text-[#00D1FF]">
          {formatTonLabel(self?.stakeNanotons ?? 0)}
        </p>
        <div className="mt-3 flex justify-center">
          <StatusBadge tone="success" label="доступно → резерв" />
        </div>
      </GlassCard>

      <GlassCard>
        <Row label="Банк раунда" value={formatTonLabel(round.bankNanotons)} />
        <Row
          label="Игроков"
          value={`${round.players.length} / ${rocket.minPlayers}`}
        />
        <Row
          label="Приз после 4% (оценка)"
          value={formatTonLabel(pool.prizeNanotons)}
          muted
        />
      </GlassCard>

      <p className="text-center text-[11px] leading-snug text-[#ADB2D5]">
        После старта полёта новые ставки недоступны. Выплата зависит от веса
        фиксации и долей всех, кто успел зафиксироваться.
      </p>

      <PrimaryButton fullWidth size="lg" onClick={onContinue}>
        К ожиданию
      </PrimaryButton>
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
