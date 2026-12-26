import { useMemo, useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SectorChip,
} from '../../components/ui';
import {
  BALL_STAKE_PRESETS_TON,
  demoPlaceBallStake,
  MIN_BALL_STAKE_PER_SECTOR_NANOTONS,
  useDemoBall,
} from '../../data/demoBall';
import { useDemoWallet } from '../../data/demoWallet';
import {
  BALL_SECTORS,
  computeBallPool,
  type BallSector,
} from '../../lib/ballMath';
import {
  formatTonLabel,
  parseTonInputToNanotons,
  tonIntegerToNanotons,
} from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface BallSectorsScreenProps {
  onBack: () => void;
  onStakePlaced: () => void;
}

/**
 * Экран 22: мультивыбор секторов + ставка на каждый.
 */
export function BallSectorsScreen({
  onBack,
  onStakePlaced,
}: BallSectorsScreenProps) {
  const ball = useDemoBall();
  const wallet = useDemoWallet();
  const [selected, setSelected] = useState<BallSector[]>([1]);
  const [amountInput, setAmountInput] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const amountNanotons = useMemo(
    () => parseTonInputToNanotons(amountInput),
    [amountInput],
  );

  const totalStake =
    amountNanotons !== null && selected.length > 0
      ? amountNanotons * selected.length
      : null;

  const poolPreview = useMemo(() => {
    const jackpot = ball.currentRound?.jackpotInNanotons ?? ball.jackpotNanotons;
    const existing = ball.currentRound?.newBetsNanotons ?? 0;
    const add = totalStake ?? 0;
    return computeBallPool(jackpot, existing + add);
  }, [ball.currentRound, ball.jackpotNanotons, totalStake]);

  const toggle = (sector: BallSector) => {
    triggerHaptic('light');
    setError(null);
    setSelected((prev) => {
      if (prev.includes(sector)) {
        if (prev.length === 1) return prev;
        return prev.filter((s) => s !== sector);
      }
      return [...prev, sector].sort((a, b) => a - b);
    });
  };

  const submit = () => {
    if (submitting) return;
    setError(null);
    if (selected.length === 0) {
      setError('Выберите хотя бы один сектор');
      return;
    }
    if (amountNanotons === null) {
      setError('Введите корректную сумму');
      return;
    }
    if (amountNanotons < MIN_BALL_STAKE_PER_SECTOR_NANOTONS) {
      setError('Минимум 1 TON на сектор');
      return;
    }
    const total = amountNanotons * selected.length;
    if (wallet.availableNanotons < total) {
      setError('Недостаточно средств');
      return;
    }

    setSubmitting(true);
    const result = demoPlaceBallStake(selected, amountNanotons);
    setSubmitting(false);
    if (!result.ok) {
      setError(
        result.error === 'INSUFFICIENT_FUNDS'
          ? 'Недостаточно средств'
          : result.error === 'ALREADY_JOINED'
            ? 'Вы уже в этом раунде'
            : result.error === 'NO_SECTORS'
              ? 'Выберите сектора'
              : 'Не удалось сделать ставку',
      );
      return;
    }
    triggerHaptic('medium');
    onStakePlaced();
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Выбор секторов" onBack={onBack} />

      <GlassCard>
        <p className="text-[12px] font-semibold text-[#ADB2D5]">
          Секторы (можно несколько)
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {BALL_SECTORS.map((sector) => (
            <SectorChip
              key={sector}
              sector={sector}
              selected={selected.includes(sector)}
              onClick={() => toggle(sector)}
            />
          ))}
        </div>
        <p className="mt-3 text-[12px] text-[#ADB2D5]">
          Выбрано: {selected.join(', ') || '—'} · шанс сектора 1/6
        </p>
      </GlassCard>

      <GlassCard className="!py-3">
        <p className="text-[12px] font-semibold text-[#ADB2D5]">
          Доступно{' '}
          <span className="dp-tabular font-extrabold text-[#00D1FF]">
            {formatTonLabel(wallet.availableNanotons)}
          </span>
        </p>
        <p className="mt-1 text-[12px] text-[#ADB2D5]">
          Джекпот {formatTonLabel(ball.jackpotNanotons)} · приз после ставки ≈{' '}
          {formatTonLabel(poolPreview.prizeNanotons)} (комиссия только с новых
          ставок)
        </p>
      </GlassCard>

      <div>
        <p className="mb-2 text-[13px] font-bold text-[#F8F9FF]">
          Ставка на каждый сектор
        </p>
        <div className="flex flex-wrap gap-2">
          {BALL_STAKE_PRESETS_TON.map((tons) => {
            const nano = tonIntegerToNanotons(tons);
            const active = amountNanotons === nano;
            return (
              <button
                key={tons}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setAmountInput(String(tons));
                  setError(null);
                }}
                className={[
                  'h-10 rounded-full border px-4 text-[13px] font-bold cursor-pointer transition-transform active:scale-95',
                  active
                    ? 'border-[#00D1FF]/60 bg-[#00D1FF]/18 text-[#F8F9FF]'
                    : 'border-[#7A4DFF]/35 bg-[#171B3E]/90 text-[#ADB2D5]',
                ].join(' ')}
              >
                {tons} TON
              </button>
            );
          })}
        </div>
        <input
          inputMode="decimal"
          value={amountInput}
          onChange={(e) => {
            setAmountInput(e.target.value);
            setError(null);
          }}
          aria-label="Ставка на сектор в TON"
          className="mt-3 h-12 w-full rounded-2xl border border-[#7A4DFF]/35 bg-[#0B0F24]/70 px-4 dp-tabular text-[16px] font-bold text-[#F8F9FF] outline-none focus:border-[#00D1FF]/55"
          placeholder="Сумма на сектор"
        />
        {totalStake !== null ? (
          <p className="mt-2 text-[12px] text-[#C7CBE8]">
            Итого резерв:{' '}
            <span className="dp-tabular font-extrabold text-[#F8F9FF]">
              {formatTonLabel(totalStake)}
            </span>{' '}
            ({selected.length} ×{' '}
            {amountNanotons !== null ? formatTonLabel(amountNanotons) : '—'})
          </p>
        ) : null}
      </div>

      {error ? (
        <p className="text-[13px] font-semibold text-[#FF4D7E]" role="alert">
          {error}
        </p>
      ) : null}

      <PrimaryButton
        fullWidth
        size="lg"
        disabled={submitting}
        onClick={submit}
      >
        Подтвердить ставку
      </PrimaryButton>
    </div>
  );
}
