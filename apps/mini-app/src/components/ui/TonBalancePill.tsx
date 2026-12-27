import { Plus } from 'lucide-react';
import { formatHeaderTonNanotons, useHeaderTonNanotons } from '../wallet/WalletProvider';
import { useDemoWallet } from '../../data/demoWallet';
import { triggerHaptic } from '../../lib/telegram';

export interface TonBalancePillProps {
  onClick: () => void;
}

/**
 * Пилюля доступного баланса TON в шапке каталога игр.
 */
export function TonBalancePill({ onClick }: TonBalancePillProps) {
  const { availableNanotons: demoAvailable } = useDemoWallet();
  const availableNanotons = useHeaderTonNanotons(demoAvailable);

  return (
    <button
      type="button"
      onClick={() => {
        triggerHaptic('light');
        onClick();
      }}
      className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#00D1FF]/40 bg-[#171B3E]/90 pl-2 pr-2.5 text-[13px] font-bold text-[#F8F9FF] transition-transform duration-200 active:scale-95 cursor-pointer"
      style={{ boxShadow: '0 0 16px -6px rgba(0, 209, 255, 0.5)' }}
    >
      <span
        aria-hidden="true"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
        style={{
          background: 'linear-gradient(145deg, #27E2FF 0%, #0098EA 100%)',
          boxShadow: '0 0 12px -2px rgba(0, 209, 255, 0.7)',
        }}
      >
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none">
          <path
            d="M6.4 6.5H17.6C18.5 6.5 19.1 7.5 18.6 8.3L12.9 18.1C12.5 18.8 11.5 18.8 11.1 18.1L5.4 8.3C4.9 7.5 5.5 6.5 6.4 6.5Z"
            stroke="#F8F9FF"
            strokeWidth="2.1"
            strokeLinejoin="round"
          />
          <path d="M12 6.5V18.2" stroke="#F8F9FF" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      </span>
      <span className="dp-tabular">{formatHeaderTonNanotons(availableNanotons)} TON</span>
      <span className="flex h-5 w-5 items-center justify-center rounded-full border border-[#AEE1FF]/35 bg-[#21204D] text-[#AEE1FF]">
        <Plus className="h-3 w-3" />
      </span>
    </button>
  );
}
