import { CheckCircle2, Hourglass, Link2, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
} from '../../components/ui';
import {
  demoCreateDepositIntent,
  demoResolveDepositIntent,
  useDemoWallet,
} from '../../data/demoWallet';
import {
  formatNanotons,
  formatTonLabel,
  MIN_WALLET_AMOUNT_NANOTONS,
  parseTonInputToNanotons,
  tonIntegerToNanotons,
} from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';

export interface WalletDepositScreenProps {
  onBack: () => void;
  onOpenConnect: () => void;
}

type DepositPhase = 'form' | 'pending' | 'success' | 'failed';

const PRESETS = [1, 5, 10, 25, 50] as const;
const PENDING_MS = 2200;

/**
 * Экран 40: пополнение — сумма ≥ 1 TON, intent → pending → success/error.
 */
export function WalletDepositScreen({ onBack, onOpenConnect }: WalletDepositScreenProps) {
  const wallet = useDemoWallet();
  const [phase, setPhase] = useState<DepositPhase>('form');
  const [amountInput, setAmountInput] = useState('5');
  const [operationId, setOperationId] = useState<string | null>(null);
  const [memo, setMemo] = useState<string | null>(null);
  const [pendingAmount, setPendingAmount] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const tickRef = useRef<number | null>(null);

  const amountNanotons = useMemo(() => parseTonInputToNanotons(amountInput), [amountInput]);

  const submittingRef = useRef(false);
  const operationIdRef = useRef<string | null>(null);

  const clearTimers = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (tickRef.current !== null) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearTimers();
      // Уход с экрана во время pending — закрываем intent без зачисления.
      const opId = operationIdRef.current;
      if (opId) {
        demoResolveDepositIntent(opId, 'failed');
        operationIdRef.current = null;
      }
    };
  }, []);

  const startPendingWatch = (opId: string, amount: number) => {
    clearTimers();
    setSecondsLeft(Math.ceil(PENDING_MS / 1000));
    tickRef.current = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);

    timerRef.current = window.setTimeout(() => {
      clearTimers();
      // Демо: ~88% success; можно форсировать ошибку кнопкой «Отменить» раньше.
      const outcome = Math.random() < 0.12 ? 'failed' : 'success';
      const result = demoResolveDepositIntent(opId, outcome);
      operationIdRef.current = null;
      submittingRef.current = false;
      if (!result.ok) {
        setPhase('failed');
        return;
      }
      triggerHaptic(outcome === 'success' ? 'medium' : 'light');
      setPhase(outcome);
      setPendingAmount(amount);
    }, PENDING_MS);
  };

  const submitDeposit = () => {
    if (submittingRef.current) return;
    setFormError(null);
    if (!wallet.tonConnect) {
      setFormError('Сначала подключите TON Connect');
      return;
    }
    if (amountNanotons === null) {
      setFormError('Введите корректную сумму');
      return;
    }
    if (amountNanotons < MIN_WALLET_AMOUNT_NANOTONS) {
      setFormError('Минимум 1 TON');
      return;
    }

    submittingRef.current = true;
    const result = demoCreateDepositIntent(amountNanotons);
    if (!result.ok) {
      submittingRef.current = false;
      if (result.error === 'NOT_CONNECTED') {
        setFormError('Сначала подключите TON Connect');
        return;
      }
      setFormError('Не удалось создать заявку');
      return;
    }

    triggerHaptic('light');
    operationIdRef.current = result.data.operationId;
    setOperationId(result.data.operationId);
    setMemo(result.data.memo);
    setPendingAmount(result.data.amountNanotons);
    setPhase('pending');
    startPendingWatch(result.data.operationId, result.data.amountNanotons);
  };

  const cancelPending = () => {
    if (!operationId) return;
    clearTimers();
    demoResolveDepositIntent(operationId, 'failed');
    operationIdRef.current = null;
    submittingRef.current = false;
    triggerHaptic('light');
    setPhase('failed');
  };

  const resetForm = () => {
    clearTimers();
    operationIdRef.current = null;
    submittingRef.current = false;
    setPhase('form');
    setOperationId(null);
    setMemo(null);
    setFormError(null);
  };

  if (phase === 'pending') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Пополнение" onBack={onBack} />
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#AEE1FF]/40 bg-[#00D1FF]/12 text-[#AEE1FF]">
            <Hourglass className="h-7 w-7 animate-pulse" />
          </span>
          <div>
            <p className="text-[18px] font-extrabold text-[#F8F9FF]">Ожидание пополнения</p>
            <p className="mt-2 max-w-[280px] text-[13px] leading-relaxed text-[#ADB2D5]">
              Ждём подтверждение транзакции в сети TON… (демо-таймер)
            </p>
          </div>
          <StatusBadge tone="pending" label="В обработке" />
          <GlassCard variant="default" className="w-full space-y-2 text-left">
            <Row label="Сумма" value={formatTonLabel(pendingAmount)} />
            <Row label="Статус" value="В обработке" muted />
            <Row label="Оценка" value={`~ 00:${String(secondsLeft).padStart(2, '0')}`} muted />
            {memo ? <Row label="Метка платежа" value={memo} muted mono /> : null}
          </GlassCard>
          <SecondaryButton fullWidth onClick={cancelPending}>
            Отменить
          </SecondaryButton>
        </GlassCard>
      </div>
    );
  }

  if (phase === 'success') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Пополнение" onBack={onBack} />
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#24E5B5]/45 bg-[#24E5B5]/12 text-[#24E5B5]">
            <CheckCircle2 className="h-8 w-8" />
          </span>
          <div>
            <p className="text-[18px] font-extrabold text-[#F8F9FF]">Успешное пополнение!</p>
            <p className="mt-2 text-[13px] text-[#ADB2D5]">
              Средства зачислены на доступный баланс.
            </p>
          </div>
          <GlassCard variant="default" className="w-full space-y-2 text-left">
            <Row label="Сумма" value={formatTonLabel(pendingAmount)} />
            <Row
              label="Новый баланс"
              value={`${formatNanotons(wallet.availableNanotons)} TON`}
            />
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
        <ScreenHeader title="Пополнение" onBack={onBack} />
        <GlassCard variant="magenta" className="flex flex-col items-center gap-4 py-8 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#FF4D7E]/45 bg-[#FF4D7E]/12 text-[#FF4D7E]">
            <XCircle className="h-8 w-8" />
          </span>
          <div>
            <p className="text-[18px] font-extrabold text-[#F8F9FF]">Пополнение не прошло</p>
            <p className="mt-2 text-[13px] text-[#ADB2D5]">
              Демо-ошибка или отмена. Баланс не изменён.
            </p>
          </div>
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
      <ScreenHeader title="Пополнение" onBack={onBack} />

      {!wallet.tonConnect ? (
        <GlassCard variant="default" className="flex flex-col gap-3">
          <p className="text-[13px] text-[#ADB2D5]">
            Для создания заявки на пополнение нужно подключить кошелёк (демо TON Connect).
          </p>
          <PrimaryButton fullWidth icon={<Link2 className="h-4 w-4" />} onClick={onOpenConnect}>
            Подключить TON Connect
          </PrimaryButton>
        </GlassCard>
      ) : (
        <GlassCard variant="cyan" className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-[#ADB2D5]">Источник</p>
            <p className="truncate text-[13px] font-bold text-[#F8F9FF]">
              {wallet.tonConnect.name} · {wallet.tonConnect.shortAddress}
            </p>
          </div>
          <StatusBadge tone="success" label="Подключён" />
        </GlassCard>
      )}

      <GlassCard variant="default" className="flex flex-col gap-3">
        <label className="text-[13px] font-semibold text-[#AEE1FF]" htmlFor="deposit-amount">
          Сумма пополнения
        </label>
        <div className="flex items-center gap-2">
          <input
            id="deposit-amount"
            inputMode="decimal"
            value={amountInput}
            onChange={(event) => setAmountInput(event.target.value)}
            placeholder="1.00"
            className="dp-tabular h-12 min-w-0 flex-1 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F] px-3.5 text-[16px] font-bold text-[#F8F9FF] outline-none focus:border-[#00D1FF]/50"
          />
          <span className="text-[13px] font-bold text-[#ADB2D5]">TON</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((tons) => (
            <button
              key={tons}
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setAmountInput(String(tons));
              }}
              className="min-h-[36px] rounded-full border border-[#7A4DFF]/35 bg-[#21204D]/80 px-3.5 text-[12px] font-bold text-[#F8F9FF] cursor-pointer"
            >
              {tons} TON
            </button>
          ))}
        </div>
        <p className="text-[11px] text-[#ADB2D5]">
          Минимум {formatTonLabel(MIN_WALLET_AMOUNT_NANOTONS)}. Заявка → подтверждение сети
          (демо).
        </p>
        {formError ? <p className="text-[12px] font-semibold text-[#FF4D7E]">{formError}</p> : null}
      </GlassCard>

      <PrimaryButton
        fullWidth
        size="lg"
        disabled={!wallet.tonConnect}
        onClick={submitDeposit}
      >
        Создать заявку · {formatTonLabel(amountNanotons ?? tonIntegerToNanotons(0))}
      </PrimaryButton>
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
