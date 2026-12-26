import { useCallback, useEffect, useState } from 'react';
import { setTelegramBackButton, triggerHaptic } from '../lib/telegram';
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
    return (
      <WalletConnectScreen
        onBack={goRoot}
        onConnectedContinue={() => setSection('deposit')}
      />
    );
  }
  if (section === 'deposit') {
    return (
      <WalletDepositScreen
        onBack={goRoot}
        onOpenConnect={() => setSection('connect')}
      />
    );
  }
  if (section === 'withdraw') {
    return (
      <WalletWithdrawScreen
        onBack={goRoot}
        onOpenConnect={() => setSection('connect')}
      />
    );
  }
  if (section === 'history') {
    return <WalletHistoryScreen onBack={goRoot} />;
  }

  return <WalletRootScreen onOpenSection={openSection} />;
}
