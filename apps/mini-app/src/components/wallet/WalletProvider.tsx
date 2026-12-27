import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  fetchTonBalances,
  fetchTonOperations,
  getStoredSessionToken,
  type TonWalletBalances,
  type TonWalletOperation,
} from '../../lib/api';
import { formatNanotons } from '../../lib/nanotons';
import { nanotonsFromApi } from '../../lib/tonPayload';

export interface LiveWalletState {
  live: boolean;
  loading: boolean;
  error: string | null;
  balanceKnown: boolean;
  availableNanotons: number;
  lockedNanotons: number;
  operations: TonWalletOperation[];
  balances: TonWalletBalances | null;
  refresh: () => Promise<void>;
}

const WalletContext = createContext<LiveWalletState | null>(null);

export function WalletProvider({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const [live, setLive] = useState(Boolean(getStoredSessionToken()));
  const [loading, setLoading] = useState(Boolean(getStoredSessionToken()));
  const [error, setError] = useState<string | null>(null);
  const [balances, setBalances] = useState<TonWalletBalances | null>(null);
  const [operations, setOperations] = useState<TonWalletOperation[]>([]);
  const genRef = useRef(0);

  const refresh = useCallback(async () => {
    const gen = ++genRef.current;
    const token = getStoredSessionToken();
    setLive(Boolean(token));
    if (!token) {
      setBalances(null);
      setOperations([]);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [nextBalances, ops] = await Promise.all([
        fetchTonBalances(),
        fetchTonOperations({ limit: 20 }),
      ]);
      if (gen !== genRef.current) return;
      setBalances(nextBalances);
      setOperations(ops.items);
      setError(null);
    } catch (err) {
      if (gen !== genRef.current) return;
      setError(err instanceof Error ? err.message : 'Не удалось загрузить баланс TON.');
    } finally {
      if (gen === genRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  const value = useMemo<LiveWalletState>(
    () => ({
      live,
      loading,
      error,
      balanceKnown: !live || balances != null,
      availableNanotons: balances ? nanotonsFromApi(balances.ton.available_nanotons) : 0,
      lockedNanotons: balances ? nanotonsFromApi(balances.ton.locked_nanotons) : 0,
      operations,
      balances,
      refresh,
    }),
    [live, loading, error, balances, operations, refresh],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useLiveWallet(): LiveWalletState {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error('useLiveWallet must be used within WalletProvider');
  }
  return ctx;
}

export function useHeaderTonNanotons(demoAvailable: number): number | null {
  const wallet = useLiveWallet();
  if (!wallet.live) return demoAvailable;
  if (!wallet.balances) return null;
  return wallet.availableNanotons;
}

export function formatHeaderTonNanotons(availableNanotons: number | null): string {
  return availableNanotons == null ? '—' : formatNanotons(availableNanotons);
}
