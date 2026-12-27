import { CheckCircle2, Hourglass, Link2, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTonConnectUI, useTonWallet } from '@tonconnect/ui-react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton, StatusBadge } from '../../components/ui';
import { useLiveWallet } from '../../components/wallet/WalletProvider';
import { createIdempotencyKey, createTonDeposit, fetchTonDeposit, type TonDepositIntent } from '../../lib/api';
import {
  formatNanotons,
  formatTonLabel,
  MIN_WALLET_AMOUNT_NANOTONS,
  parseTonInputToNanotons,
  tonIntegerToNanotons,
} from '../../lib/nanotons';
import { encodeTonTextComment, nanotonsFromApi, normalizeTonUiAddress } from '../../lib/tonPayload';
import { triggerHaptic } from '../../lib/telegram';

type DepositPhase = 'form' | 'pending' | 'success' | 'failed' | 'review';
const PRESETS = [1, 5, 10, 25, 50] as const;

export function LiveWalletDepositScreen({
  onBack,
  onOpenConnect,
}: {
  onBack: () => void;
  onOpenConnect: () => void;
}) {
  const live = useLiveWallet();
  const tonWallet = useTonWallet();
  const [tonConnectUI] = useTonConnectUI();
  const [phase, setPhase] = useState<DepositPhase>('form');
  const [amountInput, setAmountInput] = useState('5');
  const [intent, setIntent] = useState<TonDepositIntent | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const pollRef = useRef<number | null>(null);
  const idempotencyRef = useRef<string | null>(null);
  const amountNanotons = useMemo(() => parseTonInputToNanotons(amountInput), [amountInput]);
  const connectedAddress = normalizeTonUiAddress(tonWallet?.account.address);

  useEffect(() => {
    return () => {
      if (pollRef.current !== null) window.clearInterval(pollRef.current);
    };
  }, []);

  const startPolling = (depositId: string) => {
    if (pollRef.current !== null) window.clearInterval(pollRef.current);
    pollRef.current = window.setInterval(() => {
      void fetchTonDeposit(depositId)
        .then(async (next) => {
          setIntent(next);
          if (next.status === 'confirmed') {
            if (pollRef.current !== null) window.clearInterval(pollRef.current);
            await live.refresh();
            triggerHaptic('medium');
            setPhase('success');
          } else if (next.status === 'requires_review') {
            if (pollRef.current !== null) window.clearInterval(pollRef.current);
            setPhase('review');
          } else if (next.status === 'failed') {
            if (pollRef.current !== null) window.clearInterval(pollRef.current);
            setPhase('failed');
          }
        })
        .catch(() => undefined);
    }, 3000);
  };

  const submitDeposit = async () => {
    if (submitting) return;
    setFormError(null);
    if (!connectedAddress) {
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
    setSubmitting(true);
    let createdIntent: TonDepositIntent | null = null;
    try {
      idempotencyRef.current ??= createIdempotencyKey();
      createdIntent = await createTonDeposit(String(amountNanotons), idempotencyRef.current, connectedAddress);
      setIntent(createdIntent);
      setPhase('pending');
      triggerHaptic('light');
      startPolling(createdIntent.id);
      await tonConnectUI.sendTransaction({
        validUntil: Math.floor(Date.now() / 1000) + 600,
        messages: [
          {
            address: createdIntent.transfer.address,
            amount: createdIntent.transfer.amount_nanotons,
            payload: encodeTonTextComment(createdIntent.transfer.comment),
          },
        ],
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Не удалось создать заявку');
      if (!createdIntent) setPhase('form');
    } finally {
      setSubmitting(false);
    }
  };

  if (phase === 'pending' && intent) {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Пополнение" onBack={onBack} />
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <Hourglass className="h-7 w-7 animate-pulse text-[#AEE1FF]" />
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Ожидание пополнения</p>
          <p className="max-w-[280px] text-[13px] text-[#ADB2D5]">
            Баланс изменится только после подтверждения индексатором. Callback кошелька не зачисляет средства.
          </p>
          <StatusBadge tone="pending" label="В обработке" />
          <GlassCard variant="default" className="w-full space-y-2 text-left">
            <Row label="Сумма" value={formatTonLabel(nanotonsFromApi(intent.amount_nanotons))} />
            <Row label="Адрес" value={intent.deposit_address} muted mono />
            <Row label="Метка платежа" value={intent.memo} muted mono />
          </GlassCard>
          <SecondaryButton fullWidth onClick={onBack}>
            К балансу
          </SecondaryButton>
        </GlassCard>
      </div>
    );
  }

  if (phase === 'success' && intent) {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Пополнение" onBack={onBack} />
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <CheckCircle2 className="h-8 w-8 text-[#24E5B5]" />
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Успешное пополнение!</p>
          <GlassCard variant="default" className="w-full space-y-2 text-left">
            <Row
              label="Сумма"
              value={formatTonLabel(nanotonsFromApi(intent.credited_nanotons ?? intent.amount_nanotons))}
            />
            <Row
              label="Новый баланс"
              value={live.balanceKnown ? `${formatNanotons(live.availableNanotons)} TON` : '—'}
            />
          </GlassCard>
          <PrimaryButton fullWidth onClick={onBack}>
            Отлично
          </PrimaryButton>
        </GlassCard>
      </div>
    );
  }

  if (phase === 'review') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Пополнение" onBack={onBack} />
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <Hourglass className="h-7 w-7 text-[#AEE1FF]" />
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Пополнение на проверке</p>
          <p className="max-w-[280px] text-[13px] text-[#ADB2D5]">
            Перевод найден, но его нужно сверить вручную. Баланс пока не изменён.
          </p>
          <StatusBadge tone="pending" label="На проверке" />
          <PrimaryButton fullWidth onClick={onBack}>
            К балансу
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
          <XCircle className="h-8 w-8 text-[#FF4D7E]" />
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Пополнение не прошло</p>
          <p className="text-[13px] text-[#ADB2D5]">Баланс не изменён. Можно создать новую заявку от 1 TON.</p>
          <PrimaryButton
            fullWidth
            onClick={() => {
              idempotencyRef.current = null;
              setPhase('form');
              setIntent(null);
            }}
          >
            Попробовать снова
          </PrimaryButton>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="Пополнение" onBack={onBack} />
      {!connectedAddress ? (
        <GlassCard variant="default" className="flex flex-col gap-3">
          <p className="text-[13px] text-[#ADB2D5]">Для заявки на пополнение нужно подключить кошелёк TON Connect.</p>
          <PrimaryButton fullWidth icon={<Link2 className="h-4 w-4" />} onClick={onOpenConnect}>
            Подключить TON Connect
          </PrimaryButton>
        </GlassCard>
      ) : (
        <GlassCard variant="cyan" className="flex items-center justify-between gap-3">
          <p className="truncate text-[13px] font-bold text-[#F8F9FF]">{connectedAddress}</p>
          <StatusBadge tone="success" label="Подключён" />
        </GlassCard>
      )}
      <GlassCard variant="default" className="flex flex-col gap-3">
        <label className="text-[13px] font-semibold text-[#AEE1FF]" htmlFor="live-deposit-amount">
          Сумма пополнения
        </label>
        <input
          id="live-deposit-amount"
          inputMode="decimal"
          value={amountInput}
          onChange={(event) => setAmountInput(event.target.value)}
          className="dp-tabular h-12 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F] px-3.5 text-[16px] font-bold text-[#F8F9FF] outline-none"
        />
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((tons) => (
            <button
              key={tons}
              type="button"
              onClick={() => setAmountInput(String(tons))}
              className="min-h-[36px] rounded-full border border-[#7A4DFF]/35 bg-[#21204D]/80 px-3.5 text-[12px] font-bold text-[#F8F9FF] cursor-pointer"
            >
              {tons} TON
            </button>
          ))}
        </div>
        {formError ? <p className="text-[12px] font-semibold text-[#FF4D7E]">{formError}</p> : null}
      </GlassCard>
      <PrimaryButton
        fullWidth
        size="lg"
        disabled={!connectedAddress || submitting}
        onClick={() => void submitDeposit()}
      >
        Создать заявку · {formatTonLabel(amountNanotons ?? tonIntegerToNanotons(0))}
      </PrimaryButton>
    </div>
  );
}

function Row({ label, value, muted, mono }: { label: string; value: string; muted?: boolean; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-[12px] text-[#ADB2D5]">{label}</span>
      <span className={['text-right text-[13px] font-bold', mono ? 'break-all' : '', muted ? 'text-[#ADB2D5]' : 'text-[#F8F9FF]'].join(' ')}>
        {value}
      </span>
    </div>
  );
}
