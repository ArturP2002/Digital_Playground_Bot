import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Info,
  Link2,
  Unplug,
  Wallet,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  GlassCard,
  PrimaryButton,
  ScreenHeader,
  SecondaryButton,
  StatusBadge,
} from '../../components/ui';
import {
  DEMO_TON_CONNECT_WALLETS,
  demoConnectTonWallet,
  demoDisconnectTonWallet,
  useDemoWallet,
  type DemoTonConnectWallet,
} from '../../data/demoWallet';
import { triggerHaptic } from '../../lib/telegram';

export interface WalletConnectScreenProps {
  onBack: () => void;
  /** После успешного подключения — опционально сразу к пополнению. */
  onConnectedContinue?: () => void;
}

type ConnectPhase = 'idle' | 'picking' | 'connecting';

const HOW_IT_WORKS_STEPS = [
  {
    title: 'Подключите кошелёк',
    body: 'TON Connect открывает сессию с Tonkeeper / MyTonWallet. Приватные ключи остаются у вас — приложение получает только адрес.',
  },
  {
    title: 'Создайте заявку на пополнение',
    body: 'Сервер выдаёт уникальную метку платежа / идентификатор счёта. Перевод без этой метки не зачислится на баланс.',
  },
  {
    title: 'Отправьте TON из кошелька',
    body: 'Минимум 1 TON. Подтверждение идёт службой сети, а не «галочкой» в клиенте.',
  },
  {
    title: 'Баланс обновится после подтверждения',
    body: 'Сумма попадёт на доступный баланс. Вывод — обратно на ваш адрес через TON Connect с отдельным подтверждением.',
  },
] as const;

/**
 * Экран 39: мок TON Connect без реального блокчейна.
 */
export function WalletConnectScreen({ onBack, onConnectedContinue }: WalletConnectScreenProps) {
  const wallet = useDemoWallet();
  const [phase, setPhase] = useState<ConnectPhase>('idle');
  const [selected, setSelected] = useState<DemoTonConnectWallet | null>(null);
  const [howOpen, setHowOpen] = useState(false);
  const connectTimerRef = useRef<number | null>(null);
  const howPanelId = useId();

  const linked = wallet.tonConnect;

  const clearConnectTimer = () => {
    if (connectTimerRef.current !== null) {
      window.clearTimeout(connectTimerRef.current);
      connectTimerRef.current = null;
    }
  };

  useEffect(() => () => clearConnectTimer(), []);

  const startConnect = () => {
    triggerHaptic('light');
    setPhase('picking');
  };

  const pickWallet = (item: DemoTonConnectWallet) => {
    triggerHaptic('selection');
    setSelected(item);
    setPhase('connecting');
    clearConnectTimer();
    connectTimerRef.current = window.setTimeout(() => {
      connectTimerRef.current = null;
      demoConnectTonWallet(item);
      setPhase('idle');
      setSelected(null);
      triggerHaptic('medium');
    }, 900);
  };

  const cancelPicking = () => {
    clearConnectTimer();
    setSelected(null);
    setPhase('idle');
  };

  const disconnect = () => {
    triggerHaptic('light');
    demoDisconnectTonWallet();
  };

  const toggleHowItWorks = () => {
    triggerHaptic('light');
    setHowOpen((open) => !open);
  };

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 px-4 pt-3 pb-4">
      <ScreenHeader title="TON Connect" onBack={onBack} />

      {linked ? (
        <GlassCard variant="cyan" className="flex flex-col items-center gap-4 py-8 text-center">
          <span
            aria-hidden="true"
            className="flex h-16 w-16 items-center justify-center rounded-full border border-[#24E5B5]/45 bg-[#24E5B5]/12 text-[#24E5B5]"
          >
            <CheckCircle2 className="h-8 w-8" />
          </span>
          <div>
            <p className="text-[18px] font-extrabold text-[#F8F9FF]">Кошелёк подключён</p>
            <p className="mt-1.5 text-[13px] text-[#ADB2D5]">
              {linked.name} · демо-сессия без работы в сети
            </p>
          </div>
          <StatusBadge tone="success" label="Подключён" />
          <GlassCard variant="default" className="w-full text-left">
            <p className="text-[11px] font-semibold text-[#ADB2D5]">Адрес</p>
            <p className="dp-tabular mt-1 break-all text-[13px] font-bold text-[#F8F9FF]">
              {linked.address}
            </p>
            <p className="mt-1 text-[12px] font-semibold text-[#00D1FF]">{linked.shortAddress}</p>
          </GlassCard>
          <div className="flex w-full flex-col gap-2.5">
            {onConnectedContinue ? (
              <PrimaryButton fullWidth onClick={onConnectedContinue}>
                К пополнению
              </PrimaryButton>
            ) : null}
            <SecondaryButton fullWidth icon={<Unplug className="h-4 w-4" />} onClick={disconnect}>
              Отключить
            </SecondaryButton>
          </div>
        </GlassCard>
      ) : phase === 'picking' || phase === 'connecting' ? (
        <div className="flex flex-col gap-3">
          <p className="text-[13px] text-[#ADB2D5]">
            Выберите кошелёк. Это демо TON Connect — реальная подпись появится позже.
          </p>
          {DEMO_TON_CONNECT_WALLETS.map((item) => {
            const busy = phase === 'connecting' && selected?.address === item.address;
            return (
              <button
                key={item.address}
                type="button"
                disabled={phase === 'connecting'}
                onClick={() => pickWallet(item)}
                className="flex min-h-[64px] items-center gap-3 rounded-[22px] border border-[#7A4DFF]/35 bg-[#171B3E]/90 px-4 text-left transition-transform active:scale-[0.98] cursor-pointer disabled:opacity-50"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#00D1FF]/40 bg-[#21204D] text-[#00D1FF]">
                  <Wallet className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-bold text-[#F8F9FF]">{item.name}</p>
                  <p className="dp-tabular text-[11px] text-[#ADB2D5]">{item.shortAddress}</p>
                </div>
                {busy ? (
                  <StatusBadge tone="pending" label="Подключение…" />
                ) : (
                  <Link2 className="h-4 w-4 shrink-0 text-[#AEE1FF]" />
                )}
              </button>
            );
          })}
          <SecondaryButton fullWidth onClick={cancelPicking}>
            Отмена
          </SecondaryButton>
        </div>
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
              Подключите кошелёк и переведите TON на игровой баланс. Без реального блокчейна —
              только демо-сценарий.
            </p>
          </div>
          <PrimaryButton fullWidth icon={<Link2 className="h-4 w-4" />} onClick={startConnect}>
            Подключить TON Connect
          </PrimaryButton>

          <button
            type="button"
            aria-expanded={howOpen}
            aria-controls={howPanelId}
            onClick={toggleHowItWorks}
            className="flex w-full min-h-[44px] items-center justify-between gap-2 rounded-2xl border border-[#7A4DFF]/35 bg-[#171B3E]/70 px-3.5 py-2.5 text-left transition-transform active:scale-[0.98] cursor-pointer"
          >
            <span className="flex items-center gap-2 text-[13px] font-bold text-[#AEE1FF]">
              <Info className="h-4 w-4 shrink-0 text-[#00D1FF]" />
              Как это работает?
            </span>
            {howOpen ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-[#ADB2D5]" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-[#ADB2D5]" />
            )}
          </button>

          {howOpen ? (
            <div
              id={howPanelId}
              role="region"
              aria-label="Как работает TON Connect"
              className="w-full rounded-2xl border border-[#00D1FF]/30 bg-[#11132F]/90 p-3.5 text-left"
            >
              <ol className="flex flex-col gap-3">
                {HOW_IT_WORKS_STEPS.map((step, index) => (
                  <li key={step.title} className="flex gap-3">
                    <span
                      aria-hidden="true"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#00D1FF]/40 bg-[#00D1FF]/12 text-[11px] font-extrabold text-[#00D1FF]"
                    >
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold text-[#F8F9FF]">{step.title}</p>
                      <p className="mt-0.5 text-[12px] leading-relaxed text-[#ADB2D5]">{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="mt-3 border-t border-[#7A4DFF]/20 pt-2.5 text-[11px] leading-relaxed text-[#ADB2D5]">
                Сейчас это демо: подключение и зачисление имитируются локально. Работа TON Connect
                в сети и служба подтверждения появятся позже.
              </p>
            </div>
          ) : null}
        </GlassCard>
      )}
    </div>
  );
}
