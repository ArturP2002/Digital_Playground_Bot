import { CheckCircle2, Hourglass, ShieldCheck, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
} from '../../components/ui';
import {
  DEMO_WITHDRAWAL_NETWORK_FEE_NANOTONS,
  demoResolveWithdrawal,
  demoStartWithdrawal,
  useDemoWallet,
} from '../../data/demoWallet';
import {
  formatNanotons,
  formatTonLabel,
  MIN_WALLET_AMOUNT_NANOTONS,
  nanotonsToInputString,
  parseTonInputToNanotons,
} from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface WalletWithdrawScreenProps {
  onBack: () => void;
  onOpenConnect: () => void;
}

type WithdrawPhase = 'form' | 'confirm' | 'pending' | 'success' | 'failed' | 'insufficient';

const PENDING_MS = 2000;

/**
 * Экран 41: вывод — сумма, адрес (мок), confirm → locked → success/failure.
 */
export function WalletWithdrawScreen({ onBack, onOpenConnect }: WalletWithdrawScreenProps) {
  const wallet = useDemoWallet();
  const [phase, setPhase] = useState<WithdrawPhase>('form');
  const [amountInput, setAmountInput] = useState('5');
  const [address, setAddress] = useState(wallet.tonConnect?.address ?? '');
  const [operationId, setOperationId] = useState<string | null>(null);
  const [pendingAmount, setPendingAmount] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const operationIdRef = useRef<string | null>(null);
  const confirmingRef = useRef(false);

  const amountNanotons = useMemo(() => parseTonInputToNanotons(amountInput), [amountInput]);

  useEffect(() => {
    if (wallet.tonConnect?.address && !address) {
      setAddress(wallet.tonConnect.address);
    }
  }, [wallet.tonConnect, address]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      // Уход во время pending оставляет деньги в locked — возвращаем available.
      const opId = operationIdRef.current;
      if (opId) {
        demoResolveWithdrawal(opId, 'failed');
        operationIdRef.current = null;
      }
    };
  }, []);

  const amountForFee =
    phase === 'confirm' || phase === 'pending' || phase === 'success' || phase === 'failed'
      ? pendingAmount
      : (amountNanotons ?? 0);

  const netReceive =
    amountForFee > DEMO_WITHDRAWAL_NETWORK_FEE_NANOTONS
      ? amountForFee - DEMO_WITHDRAWAL_NETWORK_FEE_NANOTONS
      : 0;

  const goConfirm = () => {
    setFormError(null);
    if (amountNanotons === null) {
      setFormError('Введите корректную сумму');
      return;
    }
    if (amountNanotons < MIN_WALLET_AMOUNT_NANOTONS) {
      setFormError('Минимум 1 TON');
      return;
    }
    if (amountNanotons > wallet.availableNanotons) {
      setPhase('insufficient');
      return;
    }
    if (!address.trim()) {
      setFormError('Укажите адрес TON-кошелька');
      return;
    }
    triggerHaptic('light');
    setPendingAmount(amountNanotons);
    setPhase('confirm');
  };

  const confirmWithdraw = () => {
    if (pendingAmount <= 0 || confirmingRef.current) return;
    confirmingRef.current = true;
    const result = demoStartWithdrawal(pendingAmount, address.trim());
    if (!result.ok) {
      confirmingRef.current = false;
      if (result.error === 'INSUFFICIENT_FUNDS') {
        setPhase('insufficient');
        return;
      }
      setFormError('Не удалось создать вывод');
      setPhase('form');
      return;
    }

    triggerHaptic('light');
    operationIdRef.current = result.data.operationId;
    setOperationId(result.data.operationId);
    setPhase('pending');

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      const outcome = Math.random() < 0.1 ? 'failed' : 'success';
      demoResolveWithdrawal(result.data.operationId, outcome);
      operationIdRef.current = null;
      confirmingRef.current = false;
      triggerHaptic(outcome === 'success' ? 'medium' : 'light');
      setPhase(outcome);
    }, PENDING_MS);
  };

  const resetForm = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    operationIdRef.current = null;
    confirmingRef.current = false;
    setPhase('form');
    setOperationId(null);
    setFormError(null);
  };

  if (phase === 'insufficient') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Вывод" onBack={onBack} />
        <GlassCard variant="magenta" className="flex flex-col items-center gap-4 py-8 text-center">
          <StatusBadge tone="failed" label="Недостаточно TON" />
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Недостаточно средств</p>
          <p className="max-w-[280px] text-[13px] text-[#ADB2D5]">
            Доступно {formatTonLabel(wallet.availableNanotons)}. Пополните баланс или уменьшите
            сумму.
          </p>
          <div className="flex w-full flex-col gap-2.5">
            <PrimaryButton fullWidth onClick={() => setPhase('form')}>
              Изменить сумму
            </PrimaryButton>
            <SecondaryButton fullWidth onClick={onBack}>
              К балансу
            </SecondaryButton>
          </div>
        </GlassCard>
      </div>
    );
  }

  if (phase === 'confirm') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Подтверждение" onBack={() => setPhase('form')} />
        <GlassCard variant="purple" className="flex flex-col items-center gap-4 py-7 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#7A4DFF]/45 bg-[#7A4DFF]/15 text-[#AEE1FF]">
            <ShieldCheck className="h-8 w-8" />
          </span>
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Подтвердите вывод</p>
          <GlassCard variant="default" className="w-full space-y-2.5 text-left">
            <Row label="Сумма вывода" value={formatTonLabel(pendingAmount)} />
            <Row
              label="Сеть (демо, ещё не утверждено)"
              value={`≈ ${formatTonLabel(DEMO_WITHDRAWAL_NETWORK_FEE_NANOTONS)}`}
              muted
            />
            <Row label="К зачислению" value={formatTonLabel(netReceive)} />
            <Row label="Адрес" value={shortenAddress(address)} muted mono />
          </GlassCard>
          <PrimaryButton
            fullWidth
            size="lg"
            disabled={phase !== 'confirm'}
            onClick={confirmWithdraw}
          >
            Подтвердить вывод
          </PrimaryButton>
          <button
            type="button"
            onClick={() => setPhase('form')}
            className="text-[13px] font-semibold text-[#ADB2D5] cursor-pointer"
          >
            Отмена
          </button>
        </GlassCard>
      </div>
    );
  }

  if (phase === 'pending') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Вывод" onBack={onBack} />
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#AEE1FF]/40 bg-[#00D1FF]/12 text-[#AEE1FF]">
            <Hourglass className="h-7 w-7 animate-pulse" />
          </span>
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Перевод в обработке</p>
          <p className="max-w-[280px] text-[13px] text-[#ADB2D5]">
            Сумма зарезервирована (доступно → резерв). Ждём демо-подтверждение сети…
          </p>
          <StatusBadge tone="pending" label="Перевод в обработке" />
          <GlassCard variant="default" className="w-full space-y-2 text-left">
            <Row label="Сумма" value={formatTonLabel(pendingAmount)} />
            {operationId ? <Row label="Номер операции" value={operationId} muted mono /> : null}
          </GlassCard>
        </GlassCard>
      </div>
    );
  }

  if (phase === 'success') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Вывод" onBack={onBack} />
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#24E5B5]/45 bg-[#24E5B5]/12 text-[#24E5B5]">
            <CheckCircle2 className="h-8 w-8" />
          </span>
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Вывод выполнен</p>
          <p className="text-[13px] text-[#ADB2D5]">Средства списаны из резерва (демо).</p>
          <GlassCard variant="default" className="w-full space-y-2 text-left">
            <Row label="Сумма" value={formatTonLabel(pendingAmount)} />
            <Row label="Доступно" value={`${formatNanotons(wallet.availableNanotons)} TON`} />
          </GlassCard>
          <PrimaryButton fullWidth onClick={onBack}>
            Отлично
          </PrimaryButton>
        </GlassCard>
      </div>
    );
  }

  if (phase === 'failed') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Вывод" onBack={onBack} />
        <GlassCard variant="magenta" className="flex flex-col items-center gap-4 py-8 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#FF4D7E]/45 bg-[#FF4D7E]/12 text-[#FF4D7E]">
            <XCircle className="h-8 w-8" />
          </span>
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Вывод не выполнен</p>
          <p className="max-w-[280px] text-[13px] text-[#ADB2D5]">
            Резерв возвращён на доступный баланс.
          </p>
          <StatusBadge tone="failed" label="Ошибка" />
          <div className="flex w-full flex-col gap-2.5">
            <PrimaryButton fullWidth onClick={resetForm}>
              Попробовать снова
            </PrimaryButton>
            <SecondaryButton fullWidth onClick={onBack}>
              К балансу
            </SecondaryButton>
          </div>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Вывод" onBack={onBack} />

      <GlassCard variant="default" className="flex flex-col gap-2">
        <p className="text-[11px] font-semibold text-[#ADB2D5]">Доступно к выводу</p>
        <p className="dp-tabular text-[22px] font-extrabold text-[#F8F9FF]">
          {formatTonLabel(wallet.availableNanotons)}
        </p>
      </GlassCard>

      {!wallet.tonConnect ? (
        <GlassCard variant="default" className="flex flex-col gap-3">
          <p className="text-[13px] text-[#ADB2D5]">
            Подключите TON Connect, чтобы подставить адрес, или введите адрес вручную (демо).
          </p>
          <SecondaryButton fullWidth onClick={onOpenConnect}>
            Подключить TON Connect
          </SecondaryButton>
        </GlassCard>
      ) : null}

      <GlassCard variant="default" className="flex flex-col gap-3">
        <label className="text-[13px] font-semibold text-[#AEE1FF]" htmlFor="withdraw-amount">
          Сумма вывода
        </label>
        <div className="flex items-center gap-2">
          <input
            id="withdraw-amount"
            inputMode="decimal"
            value={amountInput}
            onChange={(event) => setAmountInput(event.target.value)}
            className="dp-tabular h-12 min-w-0 flex-1 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F] px-3.5 text-[16px] font-bold text-[#F8F9FF] outline-none focus:border-[#00D1FF]/50"
          />
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setAmountInput(nanotonsToInputString(wallet.availableNanotons));
            }}
            className="h-12 shrink-0 rounded-2xl border border-[#00D1FF]/40 bg-[#00D1FF]/12 px-3.5 text-[12px] font-bold text-[#AEE1FF] cursor-pointer"
          >
            Макс.
          </button>
        </div>

        <label className="mt-1 text-[13px] font-semibold text-[#AEE1FF]" htmlFor="withdraw-address">
          На TON-кошелёк
        </label>
        <input
          id="withdraw-address"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="EQ…"
          className="dp-tabular h-12 w-full rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F] px-3.5 text-[13px] font-semibold text-[#F8F9FF] outline-none focus:border-[#00D1FF]/50"
        />

        <div className="mt-1 space-y-1.5 rounded-2xl border border-[#7A4DFF]/20 bg-[#11132F]/80 px-3.5 py-3">
          <Row
            label="Комиссия сети (демо, ещё не утверждено)"
            value={`≈ ${formatTonLabel(DEMO_WITHDRAWAL_NETWORK_FEE_NANOTONS)}`}
            muted
          />
          <Row
            label="К зачислению"
            value={
              amountNanotons !== null && amountNanotons >= MIN_WALLET_AMOUNT_NANOTONS
                ? formatTonLabel(netReceive)
                : '—'
            }
          />
        </div>

        {formError ? <p className="text-[12px] font-semibold text-[#FF4D7E]">{formError}</p> : null}
      </GlassCard>

      <PrimaryButton fullWidth size="lg" onClick={goConfirm}>
        Продолжить
      </PrimaryButton>
    </div>
  );
}

function shortenAddress(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 12) return trimmed;
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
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
    <div className="flex items-start justify-between gap-3">
      <span className="text-[12px] text-[#ADB2D5]">{label}</span>
      <span
        className={[
          'text-right text-[13px] font-bold',
          mono ? 'dp-tabular break-all' : 'dp-tabular',
          muted ? 'text-[#ADB2D5]' : 'text-[#F8F9FF]',
        ].join(' ')}
      >
        {value}
      </span>
    </div>
  );
}
