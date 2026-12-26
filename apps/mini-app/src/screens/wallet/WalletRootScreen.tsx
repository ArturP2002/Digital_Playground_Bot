import {
  ArrowUpRight,
  History,
  Link2,
  Lock,
  Plus,
  Wallet,
} from 'lucide-react';
import {
  BalanceTile,
  GlassCard,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
  VisualAsset,
} from '../../components/ui';
import {
  getTodayFlowNanotons,
  getTotalNanotons,
  useDemoWallet,
} from '../../data/demoWallet';
import { formatNanotons, formatTonLabel } from '../../lib/nanotons';
import { triggerHaptic } from '../../lib/telegram';
import { WalletOperationRow } from './WalletOperationRow';

export type WalletSection = 'root' | 'deposit' | 'withdraw' | 'history' | 'connect';

export interface WalletRootScreenProps {
  onOpenSection: (section: WalletSection) => void;
}

/**
 * Корневой экран вкладки «Баланс» (экран 38): available / locked, CTA, превью операций.
 */
export function WalletRootScreen({ onOpenSection }: WalletRootScreenProps) {
  const wallet = useDemoWallet();
  const total = getTotalNanotons(wallet);
  const { inflowNanotons, outflowNanotons } = getTodayFlowNanotons(wallet);
  const previewOps = wallet.operations.slice(0, 4);

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col gap-4 overflow-visible px-4 pt-3 pb-4">
      <header className="relative z-10 flex items-center justify-between">
        <h1 className="text-[24px] font-extrabold tracking-tight text-[#F8F9FF]">Баланс</h1>
        <button
          type="button"
          aria-label="История операций"
          onClick={() => {
            triggerHaptic('light');
            onOpenSection('history');
          }}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-[#7A4DFF]/35 bg-[#171B3E]/90 text-[#F8F9FF] transition-transform active:scale-95 cursor-pointer"
        >
          <History className="h-5 w-5" />
        </button>
      </header>

      {/* overflow:visible — монета наложением выходит за верхний край плашки */}
      <section className="wallet-hero-card mt-7 p-4">
        <VisualAsset
          src="/assets/splash/splash-ton.webp"
          className="wallet-ton-asset dp-animate-float"
        />

        <div className="card-content max-w-[68%]">
          <p className="text-[12px] font-semibold text-[#ADB2D5]">Ваш баланс</p>
          <div className="mt-2 flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
              style={{
                background: 'linear-gradient(145deg, #27E2FF 0%, #0098EA 100%)',
                boxShadow: '0 0 16px -2px rgba(0, 209, 255, 0.7)',
              }}
            >
              <Wallet className="h-4 w-4 text-[#F8F9FF]" />
            </span>
            <p className="dp-tabular text-[26px] font-extrabold leading-none tracking-tight text-[#F8F9FF]">
              {formatNanotons(total)}{' '}
              <span className="text-[18px] font-bold text-[#AEE1FF]">TON</span>
            </p>
          </div>
          <p className="mt-2 text-[11px] font-medium text-[#ADB2D5]">
            Доступно + резерв · демо
          </p>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3">
        <BalanceTile
          label="Доступно"
          amountNanotons={wallet.availableNanotons}
          hint="Можно ставить и выводить"
          variant="cyan"
          icon={
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#00D1FF]/15 text-[#00D1FF]">
              <Wallet className="h-3.5 w-3.5" />
            </span>
          }
        />
        <BalanceTile
          label="В резерве"
          amountNanotons={wallet.lockedNanotons}
          hint="Ставки и выводы"
          variant="purple"
          icon={
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#7A4DFF]/20 text-[#AEE1FF]">
              <Lock className="h-3.5 w-3.5" />
            </span>
          }
        />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <PrimaryButton
          fullWidth
          icon={<Plus className="h-4 w-4" />}
          onClick={() => onOpenSection('deposit')}
        >
          Пополнить
        </PrimaryButton>
        <SecondaryButton
          fullWidth
          icon={<ArrowUpRight className="h-4 w-4" />}
          onClick={() => onOpenSection('withdraw')}
        >
          Вывести
        </SecondaryButton>
      </div>

      <div className="grid grid-cols-4 gap-2">
        {(
          [
            { id: 'deposit' as const, label: 'Пополнить', icon: Plus },
            { id: 'withdraw' as const, label: 'Вывести', icon: ArrowUpRight },
            { id: 'history' as const, label: 'История', icon: History },
            { id: 'connect' as const, label: 'TON Connect', icon: Link2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onOpenSection(item.id);
              }}
              className="flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#7A4DFF]/30 bg-[#171B3E]/85 px-1 py-2 text-center transition-transform active:scale-95 cursor-pointer"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#00D1FF]/35 bg-[#21204D] text-[#00D1FF]">
                <Icon className="h-4 w-4" />
              </span>
              <span className="text-[10px] font-bold leading-tight text-[#ADB2D5]">{item.label}</span>
            </button>
          );
        })}
      </div>

      <GlassCard variant="default" className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold text-[#ADB2D5]">Операции сегодня</p>
          <div className="mt-1.5 flex items-center gap-3">
            <span className="dp-tabular text-[13px] font-extrabold text-[#24E5B5]">
              {formatTonLabel(inflowNanotons, { withSign: true })}
            </span>
            <span className="dp-tabular text-[13px] font-extrabold text-[#FF4D7E]">
              {formatTonLabel(-outflowNanotons, { withSign: true })}
            </span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <StatusBadge
            tone={wallet.tonConnect ? 'success' : 'info'}
            label={wallet.tonConnect ? wallet.tonConnect.shortAddress : 'TON Connect'}
          />
          <span
            aria-hidden="true"
            className="rounded-full border border-[#7A4DFF]/30 bg-[#21204D]/80 px-2.5 py-1 text-[10px] font-bold text-[#AEE1FF]"
          >
            демо
          </span>
        </div>
      </GlassCard>

      <section aria-labelledby="wallet-ops-heading" className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h2
            id="wallet-ops-heading"
            className="text-[17px] font-extrabold tracking-tight text-[#F8F9FF]"
          >
            Последние операции
          </h2>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onOpenSection('history');
            }}
            className="text-[12px] font-semibold text-[#AEE1FF] cursor-pointer"
          >
            Все
          </button>
        </div>

        <GlassCard variant="default" padded={false} className="divide-y divide-[#7A4DFF]/15">
          {previewOps.map((op) => (
            <WalletOperationRow key={op.id} op={op} />
          ))}
        </GlassCard>
      </section>
    </div>
  );
}
