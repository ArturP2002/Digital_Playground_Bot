import { useMemo, useState } from 'react';
import {
  GlassCard,
  PlayerAvatar,
  PrimaryButton,
  ScreenHeader,
  StatusBadge,
} from '../../components/ui';
import {
  DUEL_STAKE_PRESETS_TON,
  MIN_DUEL_STAKE_NANOTONS,
  demoJoinDuel,
  useDemoDuel,
} from '../../data/demoDuel';
import { useDemoWallet } from '../../data/demoWallet';
import { computeDuelPool, formatChancePercent, winChanceHundredths } from '../../lib/duelMath';
import {
  formatTonLabel,
  parseTonInputToNanotons,
  tonIntegerToNanotons,
} from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface DuelJoinScreenProps {
  roomId: string;
  onBack: () => void;
  onJoined: () => void;
}

/**
 * Вход в публичную комнату: выбор своей ставки (может отличаться от создателя).
 */
export function DuelJoinScreen({ roomId, onBack, onJoined }: DuelJoinScreenProps) {
  const wallet = useDemoWallet();
  const duel = useDemoDuel();
  const room = duel.rooms.find((r) => r.id === roomId);
  const [amountInput, setAmountInput] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const amountNanotons = useMemo(() => parseTonInputToNanotons(amountInput), [amountInput]);

  if (!room || room.status !== 'open') {
    return (
      <div className="mx-auto max-w-[430px] px-4 pt-3">
        <ScreenHeader title="Войти в дуэль" onBack={onBack} />
        <p className="mt-4 text-[13px] text-[#ADB2D5]">Комната недоступна.</p>
      </div>
    );
  }

  const preview =
    amountNanotons && amountNanotons > 0
      ? (() => {
          const pool = computeDuelPool(room.creator.stakeNanotons, amountNanotons);
          return {
            ...pool,
            creatorChance: winChanceHundredths(room.creator.stakeNanotons, pool.bankNanotons),
            selfChance: winChanceHundredths(amountNanotons, pool.bankNanotons),
          };
        })()
      : null;

  const submit = () => {
    if (busy) return;
    setError(null);
    if (amountNanotons === null || amountNanotons < MIN_DUEL_STAKE_NANOTONS) {
      setError('Минимум 1 TON');
      return;
    }
    if (wallet.availableNanotons < amountNanotons) {
      setError('Недостаточно средств');
      return;
    }
    setBusy(true);
    const result = demoJoinDuel(roomId, amountNanotons);
    setBusy(false);
    if (!result.ok) {
      setError(
        result.error === 'INSUFFICIENT_FUNDS'
          ? 'Недостаточно средств'
          : result.error === 'SELF_DUEL'
            ? 'Нельзя играть против себя'
            : 'Не удалось войти',
      );
      return;
    }
    triggerHaptic('medium');
    onJoined();
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Войти в дуэль" onBack={onBack} />

      <GlassCard variant="magenta">
        <div className="flex items-center gap-3">
          <PlayerAvatar name={room.creator.displayName} size="lg" />
          <div className="min-w-0">
            <p className="text-[14px] font-extrabold text-[#F8F9FF]">
              {room.creator.displayName}
            </p>
            <p className="mt-0.5 dp-tabular text-[13px] font-bold text-[#FF4DCE]">
              Ставка {formatTonLabel(room.creator.stakeNanotons)}
            </p>
          </div>
          <StatusBadge tone="info" label="Открыта" />
        </div>
      </GlassCard>

      <div>
        <p className="mb-2 text-[13px] font-bold text-[#F8F9FF]">Ваша ставка</p>
        <div className="flex flex-wrap gap-2">
          {DUEL_STAKE_PRESETS_TON.map((tons) => (
            <button
              key={tons}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setAmountInput(String(tons));
                setError(null);
              }}
              className={[
                'h-10 rounded-full border px-4 text-[13px] font-bold cursor-pointer',
                amountNanotons === tonIntegerToNanotons(tons)
                  ? 'border-[#00D1FF]/55 bg-[#00D1FF]/15 text-[#F8F9FF]'
                  : 'border-[#7A4DFF]/35 bg-[#171B3E]/90 text-[#ADB2D5]',
              ].join(' ')}
            >
              {tons} TON
            </button>
          ))}
        </div>
        <input
          inputMode="decimal"
          value={amountInput}
          onChange={(e) => {
            setAmountInput(e.target.value);
            setError(null);
          }}
          className="mt-3 h-12 w-full rounded-2xl border border-[#7A4DFF]/35 bg-[#0B0F24]/70 px-4 dp-tabular text-[16px] font-bold text-[#F8F9FF] outline-none focus:border-[#00D1FF]/55"
          aria-label="Ваша ставка TON"
        />
        <p className="mt-2 text-[12px] text-[#ADB2D5]">
          Доступно {formatTonLabel(wallet.availableNanotons)}
        </p>
      </div>

      {preview ? (
        <GlassCard className="!py-3">
          <p className="text-[12px] font-bold text-[#F8F9FF]">Предпросмотр банка</p>
          <p className="mt-1 text-[12px] text-[#ADB2D5]">
            Банк {formatTonLabel(preview.bankNanotons)} · комиссия 4%{' '}
            {formatTonLabel(preview.feeNanotons)} · приз{' '}
            <span className="font-bold text-[#24E5B5]">
              {formatTonLabel(preview.prizeNanotons)}
            </span>
          </p>
          <p className="mt-2 text-[12px] text-[#C7CBE8]">
            Ваш шанс {formatChancePercent(preview.selfChance)} · соперник{' '}
            {formatChancePercent(preview.creatorChance)}
          </p>
        </GlassCard>
      ) : null}

      {error ? (
        <p className="text-[13px] font-semibold text-[#FF4D7E]" role="alert">
          {error}
        </p>
      ) : null}

      <PrimaryButton fullWidth size="lg" disabled={busy} onClick={submit}>
        Зарезервировать и войти
      </PrimaryButton>
    </div>
  );
}
