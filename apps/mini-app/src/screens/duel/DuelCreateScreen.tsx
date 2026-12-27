import { useMemo, useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  StatusBadge,
} from '../../components/ui';
import { useDuelSession } from '../../components/duel/DuelProvider';
import { useLiveWallet } from '../../components/wallet/WalletProvider';
import {
  DEMO_SELF_DISPLAY_NAME,
  DUEL_STAKE_PRESETS_TON,
  MIN_DUEL_STAKE_NANOTONS,
  type DuelVisibility,
} from '../../data/demoDuel';
import { useDemoWallet } from '../../data/demoWallet';
import {
  formatTonLabel,
  parseTonInputToNanotons,
  tonIntegerToNanotons,
} from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface DuelCreateScreenProps {
  onBack: () => void;
  onCreated: (roomId: string, visibility: DuelVisibility) => void;
}

/**
 * Экран 14: создание дуэли — ставка, публичная / приватная, резерв available → locked.
 */
export function DuelCreateScreen({ onBack, onCreated }: DuelCreateScreenProps) {
  const duel = useDuelSession();
  const liveWallet = useLiveWallet();
  const demoWallet = useDemoWallet();
  const availableNanotons = duel.live ? liveWallet.availableNanotons : demoWallet.availableNanotons;
  const displayName = duel.live ? 'Вы' : DEMO_SELF_DISPLAY_NAME;
  const [visibility, setVisibility] = useState<DuelVisibility>('public');
  const [amountInput, setAmountInput] = useState('2');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const amountNanotons = useMemo(() => parseTonInputToNanotons(amountInput), [amountInput]);

  const submit = () => {
    if (submitting) return;
    setError(null);
    if (amountNanotons === null) {
      setError('Введите корректную сумму');
      return;
    }
    if (amountNanotons < MIN_DUEL_STAKE_NANOTONS) {
      setError('Минимум 1 TON');
      return;
    }
    if (availableNanotons < amountNanotons) {
      setError('Недостаточно средств');
      return;
    }

    setSubmitting(true);
    void duel
      .create(amountNanotons, visibility)
      .then((room) => {
        triggerHaptic('medium');
        onCreated(room.id, visibility);
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : 'Не удалось создать дуэль';
        setError(message.includes('INSUFFICIENT') || message.includes('Недостаточно') ? 'Недостаточно средств' : 'Не удалось создать дуэль');
      })
      .finally(() => setSubmitting(false));
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Создание дуэли" onBack={onBack} />

      <GlassCard variant="purple">
        <p className="text-[12px] font-semibold text-[#ADB2D5]">
          {duel.live ? 'Вы' : `Вы · ${displayName}`}
        </p>
        <p className="mt-1 text-[13px] text-[#C7CBE8]">
          Доступно{' '}
          <span className="dp-tabular font-extrabold text-[#00D1FF]">
            {formatTonLabel(availableNanotons)}
          </span>
        </p>
      </GlassCard>

      <div>
        <p className="mb-2 text-[13px] font-bold text-[#F8F9FF]">Ставка</p>
        <div className="flex flex-wrap gap-2">
          {DUEL_STAKE_PRESETS_TON.map((tons) => {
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
                    ? 'border-[#FF4DCE]/60 bg-[#FF4DCE]/20 text-[#F8F9FF]'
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
          aria-label="Сумма ставки TON"
          className="mt-3 h-12 w-full rounded-2xl border border-[#7A4DFF]/35 bg-[#0B0F24]/70 px-4 dp-tabular text-[16px] font-bold text-[#F8F9FF] outline-none focus:border-[#00D1FF]/55"
          placeholder="Сумма в TON"
        />
      </div>

      <div>
        <p className="mb-2 text-[13px] font-bold text-[#F8F9FF]">Тип комнаты</p>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['public', 'Публичная', 'Видна в лобби'],
              ['private', 'Приватная', 'По приглашению'],
            ] as const
          ).map(([id, title, hint]) => {
            const active = visibility === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  setVisibility(id);
                }}
                className={[
                  'rounded-2xl border p-3 text-left cursor-pointer transition-transform active:scale-[0.98]',
                  active
                    ? 'border-[#7A4DFF]/55 bg-[#7A4DFF]/18'
                    : 'border-[#7A4DFF]/25 bg-[#171B3E]/80',
                ].join(' ')}
              >
                <p className="text-[14px] font-extrabold text-[#F8F9FF]">{title}</p>
                <p className="mt-1 text-[11px] text-[#ADB2D5]">{hint}</p>
              </button>
            );
          })}
        </div>
      </div>

      <GlassCard className="!py-3">
        <div className="flex items-start justify-between gap-2">
          <p className="text-[12px] leading-snug text-[#ADB2D5]">
            Ставка резервируется сразу (доступно → резерв). Комиссия 4% списывается только при
            завершении матча.
          </p>
          <StatusBadge tone="info" label="1 исход" />
        </div>
      </GlassCard>

      {error ? (
        <p className="text-[13px] font-semibold text-[#FF4D7E]" role="alert">
          {error}
        </p>
      ) : null}

      <PrimaryButton fullWidth size="lg" disabled={submitting} onClick={submit}>
        Создать дуэль
      </PrimaryButton>
    </div>
  );
}
