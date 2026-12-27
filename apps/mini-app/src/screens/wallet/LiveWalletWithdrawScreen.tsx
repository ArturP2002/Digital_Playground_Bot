import { CheckCircle2, Hourglass, ShieldCheck, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTonWallet } from '@tonconnect/ui-react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton, StatusBadge } from '../../components/ui';
import { useLiveWallet } from '../../components/wallet/WalletProvider';
import { createIdempotencyKey, createTonWithdrawal, fetchTonWithdrawal } from '../../lib/api';
import {
  formatNanotons,
  formatTonLabel,
  MIN_WALLET_AMOUNT_NANOTONS,
  nanotonsToInputString,
  parseTonInputToNanotons,
} from '../../lib/nanotons';
import { nanotonsFromApi, normalizeTonUiAddress } from '../../lib/tonPayload';
import { triggerHaptic } from '../../lib/telegram';

type WithdrawPhase = 'form' | 'confirm' | 'pending' | 'success' | 'failed' | 'review' | 'insufficient';

export function LiveWalletWithdrawScreen({
  onBack,
  onOpenConnect,
}: {
  onBack: () => void;
  onOpenConnect: () => void;
}) {
  const live = useLiveWallet();
  const tonWallet = useTonWallet();
  const connected = normalizeTonUiAddress(tonWallet?.account.address) ?? '';
  const [phase, setPhase] = useState<WithdrawPhase>('form');
  const [amountInput, setAmountInput] = useState('1');
  const [address, setAddress] = useState(connected);
  const [pendingAmount, setPendingAmount] = useState(0);
  const [withdrawalId, setWithdrawalId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const pollRef = useRef<number | null>(null);
  const idempotencyRef = useRef<string | null>(null);
  const amountNanotons = useMemo(() => parseTonInputToNanotons(amountInput), [amountInput]);
  const fee = live.balances ? nanotonsFromApi(live.balances.withdraw.network_fee_nanotons) : 0;
  const netReceive = pendingAmount > fee ? pendingAmount - fee : pendingAmount;

  useEffect(() => {
    if (connected && !address) setAddress(connected);
  }, [connected, address]);

  useEffect(() => {
    return () => {
      if (pollRef.current !== null) window.clearInterval(pollRef.current);
    };
  }, []);

  const goConfirm = () => {
    setFormError(null);
    if (!live.balanceKnown) {
      setFormError('Баланс ещё не загружен. Повторите попытку.');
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
    if (amountNanotons > live.availableNanotons) {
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

  const confirmWithdraw = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      idempotencyRef.current ??= createIdempotencyKey();
      const created = await createTonWithdrawal(String(pendingAmount), address.trim(), idempotencyRef.current);
      setWithdrawalId(created.id);
      setPhase('pending');
      await live.refresh();
      if (pollRef.current !== null) window.clearInterval(pollRef.current);
      pollRef.current = window.setInterval(() => {
        void fetchTonWithdrawal(created.id)
          .then(async (next) => {
            if (next.status === 'confirmed') {
              if (pollRef.current !== null) window.clearInterval(pollRef.current);
              await live.refresh();
              setPhase('success');
            } else if (next.status === 'failed') {
              if (pollRef.current !== null) window.clearInterval(pollRef.current);
              await live.refresh();
              setPhase('failed');
            } else if (next.status === 'requires_review') {
              await live.refresh();
              setPhase('review');
            }
          })
          .catch(() => undefined);
      }, 3000);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Не удалось создать вывод');
      setPhase('form');
    } finally {
      setSubmitting(false);
    }
  };

  if (phase === 'insufficient') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Вывод" onBack={onBack} />
        <GlassCard variant="magenta" className="flex flex-col items-center gap-4 py-8 text-center">
          <StatusBadge tone="failed" label="Недостаточно TON" />
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Недостаточно средств</p>
          <p className="text-[13px] text-[#ADB2D5]">
            Доступно {live.balanceKnown ? formatTonLabel(live.availableNanotons) : '—'}.
          </p>
          <PrimaryButton fullWidth onClick={() => setPhase('form')}>
            Изменить сумму
          </PrimaryButton>
        </GlassCard>
      </div>
    );
  }

  if (phase === 'confirm') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Подтверждение" onBack={() => setPhase('form')} />
        <GlassCard variant="purple" className="flex flex-col items-center gap-4 py-7 text-center">
          <ShieldCheck className="h-8 w-8 text-[#AEE1FF]" />
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Подтвердите вывод</p>
          <GlassCard variant="default" className="w-full space-y-2.5 text-left">
            <Row label="Сумма вывода" value={formatTonLabel(pendingAmount)} />
            <Row label="Комиссия сети" value={formatTonLabel(fee)} muted />
            <Row label="К зачислению" value={formatTonLabel(netReceive)} />
            <Row label="Адрес" value={address} muted mono />
          </GlassCard>
          {formError ? <p className="text-[12px] font-semibold text-[#FF4D7E]">{formError}</p> : null}
          <PrimaryButton fullWidth size="lg" disabled={submitting} onClick={() => void confirmWithdraw()}>
            Подтвердить вывод
          </PrimaryButton>
        </GlassCard>
      </div>
    );
  }

  if (phase === 'pending') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Вывод" onBack={onBack} />
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <Hourglass className="h-7 w-7 animate-pulse text-[#AEE1FF]" />
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Перевод в обработке</p>
          <p className="text-[13px] text-[#ADB2D5]">Сумма зарезервирована. Подпись выполняется вне публичного API.</p>
          {withdrawalId ? <p className="text-[12px] text-[#ADB2D5]">{withdrawalId}</p> : null}
        </GlassCard>
      </div>
    );
  }

  if (phase === 'review') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Вывод" onBack={onBack} />
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <Hourglass className="h-7 w-7 text-[#AEE1FF]" />
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Вывод на проверке</p>
          <p className="max-w-[280px] text-[13px] text-[#ADB2D5]">
            Сеть ещё не подтвердила перевод. Сумма остаётся в резерве до сверки.
          </p>
          <StatusBadge tone="pending" label="На проверке" />
          <PrimaryButton fullWidth onClick={onBack}>
            К балансу
          </PrimaryButton>
        </GlassCard>
      </div>
    );
  }

  if (phase === 'success') {
    return (
      <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
        <ScreenHeader title="Вывод" onBack={onBack} />
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <CheckCircle2 className="h-8 w-8 text-[#24E5B5]" />
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Вывод выполнен</p>
          <Row
            label="Доступно"
            value={live.balanceKnown ? `${formatNanotons(live.availableNanotons)} TON` : '—'}
          />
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
          <XCircle className="h-8 w-8 text-[#FF4D7E]" />
          <p className="text-[18px] font-extrabold text-[#F8F9FF]">Вывод не выполнен</p>
          <p className="text-[13px] text-[#ADB2D5]">Резерв возвращён на доступный баланс.</p>
          <PrimaryButton
            fullWidth
            onClick={() => {
              idempotencyRef.current = null;
              setPhase('form');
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
      <ScreenHeader title="Вывод" onBack={onBack} />
      <GlassCard variant="default">
        <p className="text-[11px] font-semibold text-[#ADB2D5]">Доступно к выводу</p>
        <p className="dp-tabular text-[22px] font-extrabold text-[#F8F9FF]">
          {live.balanceKnown ? formatTonLabel(live.availableNanotons) : '—'}
        </p>
      </GlassCard>
      {!connected ? (
        <SecondaryButton fullWidth onClick={onOpenConnect}>
          Подключить TON Connect
        </SecondaryButton>
      ) : null}
      <GlassCard variant="default" className="flex flex-col gap-3">
        <label className="text-[13px] font-semibold text-[#AEE1FF]" htmlFor="live-withdraw-amount">
          Сумма вывода
        </label>
        <div className="flex gap-2">
          <input
            id="live-withdraw-amount"
            inputMode="decimal"
            value={amountInput}
            onChange={(event) => setAmountInput(event.target.value)}
            className="dp-tabular h-12 min-w-0 flex-1 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F] px-3.5 text-[16px] font-bold text-[#F8F9FF] outline-none"
          />
          <button
            type="button"
            onClick={() => {
              if (live.balanceKnown) setAmountInput(nanotonsToInputString(live.availableNanotons));
            }}
            className="h-12 rounded-2xl border border-[#00D1FF]/40 bg-[#00D1FF]/12 px-3.5 text-[12px] font-bold text-[#AEE1FF] cursor-pointer"
          >
            Макс.
          </button>
        </div>
        <label className="text-[13px] font-semibold text-[#AEE1FF]" htmlFor="live-withdraw-address">
          На TON-кошелёк
        </label>
        <input
          id="live-withdraw-address"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          className="dp-tabular h-12 rounded-2xl border border-[#7A4DFF]/35 bg-[#11132F] px-3.5 text-[13px] font-semibold text-[#F8F9FF] outline-none"
        />
        {formError ? <p className="text-[12px] font-semibold text-[#FF4D7E]">{formError}</p> : null}
        {live.error ? <p className="text-[12px] font-semibold text-[#FF4D7E]">{live.error}</p> : null}
      </GlassCard>
      <PrimaryButton fullWidth size="lg" disabled={!live.balanceKnown} onClick={goConfirm}>
        Продолжить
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
