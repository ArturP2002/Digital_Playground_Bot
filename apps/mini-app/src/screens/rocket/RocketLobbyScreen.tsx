import { History, Rocket } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  GlassCard,
  PlayerAvatar,
  PrimaryButton,
  ScreenHeader,
  StatusBadge,
} from '../../components/ui';
import {
  demoEnsureOpenRocketRound,
  demoPlaceRocketStake,
  getSelfRocketPlayer,
  MIN_ROCKET_STAKE_NANOTONS,
  ROCKET_MIN_PLAYERS,
  ROCKET_STAKE_PRESETS_TON,
  useDemoRocket,
} from '../../data/demoRocket';
import { useDemoWallet } from '../../data/demoWallet';
import {
  formatTonLabel,
  parseTonInputToNanotons,
  tonIntegerToNanotons,
} from '../../lib/nanotons';
import { computeRocketPool } from '../../lib/rocketMath';
import { triggerHaptic } from '../../lib/telegram';

export interface RocketLobbyScreenProps {
  onBack: () => void;
  onStakePlaced: () => void;
  onOpenHistory: () => void;
  onResumeWaiting: () => void;
  onResumeActive: () => void;
}

/**
 * Экран 6: лобби Ракеты — банк раунда, ставка, вход.
 */
export function RocketLobbyScreen({
  onBack,
  onStakePlaced,
  onOpenHistory,
  onResumeWaiting,
  onResumeActive,
}: RocketLobbyScreenProps) {
  const rocket = useDemoRocket();
  const wallet = useDemoWallet();
  const [amountInput, setAmountInput] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    demoEnsureOpenRocketRound();
  }, []);

  const round = rocket.currentRound;
  const self = round ? getSelfRocketPlayer(round) : null;
  const amountNanotons = useMemo(
    () => parseTonInputToNanotons(amountInput),
    [amountInput],
  );

  const poolPreview = useMemo(() => {
    const bank = round?.bankNanotons ?? 0;
    if (bank <= 0) return null;
    return computeRocketPool(bank);
  }, [round?.bankNanotons]);

  const resumeIfNeeded = () => {
    if (!round || !self) return;
    triggerHaptic('light');
    if (round.status === 'running') {
      onResumeActive();
      return;
    }
    if (round.status === 'open' || round.status === 'locked') {
      onResumeWaiting();
    }
  };

  const submit = () => {
    if (submitting) return;
    setError(null);
    if (amountNanotons === null) {
      setError('Введите корректную сумму');
      return;
    }
    if (amountNanotons < MIN_ROCKET_STAKE_NANOTONS) {
      setError('Минимум 1 TON');
      return;
    }
    if (wallet.availableNanotons < amountNanotons) {
      setError('Недостаточно средств');
      return;
    }

    setSubmitting(true);
    const result = demoPlaceRocketStake(amountNanotons);
    setSubmitting(false);
    if (!result.ok) {
      setError(
        result.error === 'INSUFFICIENT_FUNDS'
          ? 'Недостаточно средств'
          : result.error === 'ALREADY_JOINED'
            ? 'Вы уже в этом раунде'
            : result.error === 'ROUND_CLOSED'
              ? 'Раунд закрыт для ставок'
              : 'Не удалось сделать ставку',
      );
      return;
    }
    triggerHaptic('medium');
    onStakePlaced();
  };

  const bettingDisabled =
    submitting ||
    Boolean(self) ||
    (round !== null && round.status !== 'open');

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader
        title="Ракета"
        onBack={onBack}
        action={
          <button
            type="button"
            aria-label="История ракеты"
            onClick={() => {
              triggerHaptic('light');
              onOpenHistory();
            }}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[#7A4DFF]/35 bg-[#171B3E]/90 text-[#F8F9FF] transition-transform active:scale-95 cursor-pointer"
          >
            <History className="h-5 w-5" />
          </button>
        }
      />

      <GlassCard variant="cyan" className="!py-3">
        <div className="flex items-center gap-3">
          <span
            className="flex h-11 w-11 items-center justify-center rounded-2xl"
            style={{
              background: 'linear-gradient(120deg, #00D1FF, #7A4DFF)',
              boxShadow: '0 0 16px -2px rgba(0, 209, 255, 0.55)',
            }}
          >
            <Rocket className="h-5 w-5 text-[#F8F9FF]" />
          </span>
          <div className="min-w-0">
            <p className="text-[14px] font-extrabold text-[#F8F9FF]">
              Общий банк · между игроками
            </p>
            <p className="mt-0.5 text-[12px] leading-snug text-[#ADB2D5]">
              Фиксация даёт коэффициент веса. Итоговая выплата — доля призового
              фонда, не «ставка × множитель».
            </p>
          </div>
        </div>
      </GlassCard>

      <GlassCard>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12px] font-semibold text-[#ADB2D5]">Текущий раунд</p>
          <StatusBadge
            tone={round?.status === 'open' ? 'info' : 'pending'}
            label={
              round?.status === 'open'
                ? 'Приём ставок'
                : round?.status === 'running'
                  ? 'В полёте'
                  : 'Сбор'
            }
          />
        </div>
        <p className="mt-2 dp-tabular text-[26px] font-black text-[#00D1FF]">
          {formatTonLabel(round?.bankNanotons ?? 0)}
        </p>
        <p className="mt-1 text-[12px] text-[#ADB2D5]">
          Игроков {round?.players.length ?? 0} / мин. {ROCKET_MIN_PLAYERS}
          {poolPreview ? (
            <>
              {' '}
              · приз после 4% ≈ {formatTonLabel(poolPreview.prizeNanotons)}
            </>
          ) : null}
        </p>

        {(round?.players.length ?? 0) > 0 ? (
          <ul className="mt-3 flex flex-col gap-2">
            {round!.players.slice(0, 5).map((p) => (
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
        ) : (
          <p className="mt-3 text-[12px] text-[#ADB2D5]">
            Станьте первым — демо-игроки доберутся автоматически.
          </p>
        )}
      </GlassCard>

      <GlassCard className="!py-3">
        <p className="text-[12px] font-semibold text-[#ADB2D5]">
          Доступно{' '}
          <span className="dp-tabular font-extrabold text-[#00D1FF]">
            {formatTonLabel(wallet.availableNanotons)}
          </span>
        </p>
      </GlassCard>

      <div>
        <p className="mb-2 text-[13px] font-bold text-[#F8F9FF]">Ваша ставка</p>
        <div className="flex flex-wrap gap-2">
          {ROCKET_STAKE_PRESETS_TON.map((tons) => {
            const nano = tonIntegerToNanotons(tons);
            const active = amountNanotons === nano;
            return (
              <button
                key={tons}
                type="button"
                disabled={bettingDisabled}
                onClick={() => {
                  triggerHaptic('light');
                  setAmountInput(String(tons));
                  setError(null);
                }}
                className={[
                  'h-10 rounded-full border px-4 text-[13px] font-bold cursor-pointer transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-40',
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
          disabled={bettingDisabled}
          onChange={(e) => {
            setAmountInput(e.target.value);
            setError(null);
          }}
          aria-label="Сумма ставки TON"
          className="mt-3 h-12 w-full rounded-2xl border border-[#7A4DFF]/35 bg-[#0B0F24]/70 px-4 dp-tabular text-[16px] font-bold text-[#F8F9FF] outline-none focus:border-[#00D1FF]/55 disabled:opacity-40"
          placeholder="Сумма в TON"
        />
      </div>

      {error ? (
        <p className="text-[13px] font-semibold text-[#FF4D7E]" role="alert">
          {error}
        </p>
      ) : null}

      {self ? (
        <PrimaryButton fullWidth size="lg" onClick={resumeIfNeeded}>
          {round?.status === 'running' ? 'К полёту' : 'Продолжить раунд'}
        </PrimaryButton>
      ) : (
        <PrimaryButton
          fullWidth
          size="lg"
          disabled={bettingDisabled}
          onClick={submit}
        >
          {bettingDisabled
            ? 'Ставка недоступна во время полёта'
            : 'Сделать ставку'}
        </PrimaryButton>
      )}
    </div>
  );
}
