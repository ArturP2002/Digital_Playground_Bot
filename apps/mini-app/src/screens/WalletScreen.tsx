import { useCallback, useEffect, useState } from 'react';
import { useLiveWallet } from '../components/wallet/WalletProvider';
import { setTelegramBackButton, triggerHaptic } from '../lib/telegram';
import { LiveWalletConnectScreen } from './wallet/LiveWalletConnectScreen';
import { LiveWalletDepositScreen } from './wallet/LiveWalletDepositScreen';
import { LiveWalletHistoryScreen } from './wallet/LiveWalletHistoryScreen';
import { LiveWalletRootScreen } from './wallet/LiveWalletRootScreen';
import { LiveWalletWithdrawScreen } from './wallet/LiveWalletWithdrawScreen';
import { WalletConnectScreen } from './wallet/WalletConnectScreen';
import { WalletDepositScreen } from './wallet/WalletDepositScreen';
import { WalletHistoryScreen } from './wallet/WalletHistoryScreen';
import { WalletRootScreen, type WalletSection } from './wallet/WalletRootScreen';
import { WalletWithdrawScreen } from './wallet/WalletWithdrawScreen';

export type { WalletSection };

/**
 * Роутер вкладки «Баланс»: обзор (38) и вложенные разделы 39–42.
 */
export function WalletScreen() {
  const [section, setSection] = useState<WalletSection>('root');
  const live = useLiveWallet().live;

  const goRoot = useCallback(() => {
    triggerHaptic('light');
    setSection('root');
  }, []);

  const openSection = (next: WalletSection) => {
    setSection(next);
  };

  useEffect(() => {
    if (section === 'root') {
      return setTelegramBackButton(false);
    }
    return setTelegramBackButton(true, goRoot);
  }, [section, goRoot]);

  if (section === 'connect') {
    return live ? (
      <LiveWalletConnectScreen
        onBack={goRoot}
        onConnectedContinue={() => setSection('deposit')}
      />
    ) : (
      <WalletConnectScreen
        onBack={goRoot}
        onConnectedContinue={() => setSection('deposit')}
      />
    );
  }
  if (section === 'deposit') {
    return live ? (
      <LiveWalletDepositScreen
        onBack={goRoot}
        onOpenConnect={() => setSection('connect')}
      />
    ) : (
      <WalletDepositScreen
        onBack={goRoot}
        onOpenConnect={() => setSection('connect')}
      />
    );
  }
  if (section === 'withdraw') {
    return live ? (
      <LiveWalletWithdrawScreen
        onBack={goRoot}
        onOpenConnect={() => setSection('connect')}
      />
    ) : (
      <WalletWithdrawScreen
        onBack={goRoot}
        onOpenConnect={() => setSection('connect')}
      />
    );
  }
  if (section === 'history') {
    return live ? <LiveWalletHistoryScreen onBack={goRoot} /> : <WalletHistoryScreen onBack={goRoot} />;
  }

  return live ? (
    <LiveWalletRootScreen onOpenSection={openSection} />
  ) : (
    <WalletRootScreen onOpenSection={openSection} />
  );
}
