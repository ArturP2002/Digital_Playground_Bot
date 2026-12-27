import { CheckCircle2, ChevronDown, ChevronRight, Info, Link2, Unplug } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTonConnectUI, useTonWallet } from '@tonconnect/ui-react';
import { GlassCard, PrimaryButton, ScreenHeader, SecondaryButton, StatusBadge } from '../../components/ui';
import { useLiveWallet } from '../../components/wallet/WalletProvider';
import { linkTonConnect, unlinkTonConnect } from '../../lib/api';
import { triggerHaptic } from '../../lib/telegram';
import { normalizeTonUiAddress } from '../../lib/tonPayload';

const HOW_IT_WORKS_STEPS = [
  {
    title: 'Подключите кошелёк',
    body: 'TON Connect открывает сессию с Tonkeeper / MyTonWallet. Приватные ключи остаются у вас — приложение получает только адрес.',
  },
  {
    title: 'Создайте заявку на пополнение',
    body: 'Сервер выдаёт уникальную метку платежа. Перевод без этой метки не зачислится на баланс.',
  },
  {
    title: 'Отправьте TON из кошелька',
    body: 'Минимум 1 TON. Подтверждение идёт службой сети, а не «галочкой» в клиенте.',
  },
  {
    title: 'Баланс обновится после подтверждения',
    body: 'Сумма попадёт на доступный баланс. Вывод — обратно на ваш адрес через отдельную заявку.',
  },
] as const;

export function LiveWalletConnectScreen({
  onBack,
  onConnectedContinue,
}: {
  onBack: () => void;
  onConnectedContinue?: () => void;
}) {
  const live = useLiveWallet();
  const tonWallet = useTonWallet();
  const [tonConnectUI] = useTonConnectUI();
  const [howOpen, setHowOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const howPanelId = useId();

  const address = normalizeTonUiAddress(tonWallet?.account.address);
  const shortAddress = address ? `${address.slice(0, 4)}…${address.slice(-4)}` : null;
  const walletName = tonWallet && 'device' in tonWallet ? tonWallet.device.appName : 'TON Connect';

  const refreshWallet = live.refresh;

  useEffect(() => {
    if (!address) return;
    void linkTonConnect(address)
      .then(() => refreshWallet())
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Не удалось сохранить адрес кошелька.');
      });
  }, [address, refreshWallet]);

  const connect = async () => {
    triggerHaptic('light');
    setError(null);
    await tonConnectUI.openModal();
  };

  const disconnect = async () => {
    triggerHaptic('light');
    setBusy(true);
    try {
      await tonConnectUI.disconnect();
      await unlinkTonConnect();
      await live.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отключить кошелёк.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="TON Connect" onBack={onBack} />
      {address ? (
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#24E5B5]/45 bg-[#24E5B5]/12 text-[#24E5B5]">
            <CheckCircle2 className="h-8 w-8" />
          </span>
          <div>
            <p className="text-[18px] font-extrabold text-[#F8F9FF]">Кошелёк подключён</p>
            <p className="mt-1.5 text-[13px] text-[#ADB2D5]">{walletName} · testnet / TON Connect</p>
          </div>
          <StatusBadge tone="success" label="Подключён" />
          <GlassCard variant="default" className="w-full text-left">
            <p className="text-[11px] font-semibold text-[#ADB2D5]">Адрес</p>
            <p className="dp-tabular mt-1 break-all text-[13px] font-bold text-[#F8F9FF]">{address}</p>
            <p className="mt-1 text-[12px] font-semibold text-[#00D1FF]">{shortAddress}</p>
          </GlassCard>
          {error ? <p className="text-[12px] font-semibold text-[#FF4D7E]">{error}</p> : null}
          <div className="flex w-full flex-col gap-2.5">
            {onConnectedContinue ? (
              <PrimaryButton fullWidth onClick={onConnectedContinue}>
                К пополнению
              </PrimaryButton>
            ) : null}
            <SecondaryButton fullWidth icon={<Unplug className="h-4 w-4" />} disabled={busy} onClick={() => void disconnect()}>
              Отключить
            </SecondaryButton>
          </div>
        </GlassCard>
      ) : (
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <span
            aria-hidden="true"
            className="flex h-16 w-16 items-center justify-center rounded-full"
            style={{
              background: 'linear-gradient(145deg, #27E2FF 0%, #0098EA 100%)',
              boxShadow: '0 0 20px -2px rgba(0, 209, 255, 0.65)',
            }}
          >
            <Link2 className="h-7 w-7 text-[#F8F9FF]" />
          </span>
          <div>
            <p className="text-[18px] font-extrabold text-[#F8F9FF]">Пополнение через TON Connect</p>
            <p className="mt-2 max-w-[280px] text-[13px] leading-relaxed text-[#ADB2D5]">
              Подключите кошелёк и переведите TON на игровой баланс. Зачисление выполняет сервер после подтверждения сети.
            </p>
          </div>
          <PrimaryButton fullWidth icon={<Link2 className="h-4 w-4" />} onClick={() => void connect()}>
            Подключить TON Connect
          </PrimaryButton>
          {error ? <p className="text-[12px] font-semibold text-[#FF4D7E]">{error}</p> : null}
          <button
            type="button"
            aria-expanded={howOpen}
            aria-controls={howPanelId}
            onClick={() => {
              triggerHaptic('light');
              setHowOpen((open) => !open);
            }}
            className="flex w-full min-h-[44px] items-center justify-between gap-2 rounded-2xl border border-[#7A4DFF]/35 bg-[#171B3E]/70 px-3.5 py-2.5 text-left cursor-pointer"
          >
            <span className="flex items-center gap-2 text-[13px] font-bold text-[#AEE1FF]">
              <Info className="h-4 w-4 shrink-0 text-[#00D1FF]" />
              Как это работает?
            </span>
            {howOpen ? <ChevronDown className="h-4 w-4 text-[#ADB2D5]" /> : <ChevronRight className="h-4 w-4 text-[#ADB2D5]" />}
          </button>
          {howOpen ? (
            <div id={howPanelId} className="w-full rounded-2xl border border-[#00D1FF]/30 bg-[#11132F]/90 p-3.5 text-left">
              <ol className="flex flex-col gap-3">
                {HOW_IT_WORKS_STEPS.map((step, index) => (
                  <li key={step.title} className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#00D1FF]/40 bg-[#00D1FF]/12 text-[11px] font-extrabold text-[#00D1FF]">
                      {index + 1}
                    </span>
                    <div>
                      <p className="text-[13px] font-bold text-[#F8F9FF]">{step.title}</p>
                      <p className="mt-0.5 text-[12px] leading-relaxed text-[#ADB2D5]">{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </GlassCard>
      )}
    </div>
  );
}
