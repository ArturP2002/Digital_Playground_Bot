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
  clearSparkCache,
  fetchMyCosmetics,
  fetchSpkWallet,
  getStoredSessionToken,
  readSparkCache,
  writeSparkCache,
  type CosmeticItem,
  type CosmeticSlot,
  type CosmeticsInventory,
} from '../../lib/api';
import { sparkErrorMessage } from '../../lib/sparkFormat';

export interface EquippedCosmetics {
  avatar_frame: CosmeticItem | null;
  badge: CosmeticItem | null;
  profile_effect: CosmeticItem | null;
  animated_decoration: CosmeticItem | null;
}

export interface SparkContextValue {
  authenticated: boolean;
  loading: boolean;
  walletReady: boolean;
  error: string | null;
  balance: number;
  inventory: CosmeticsInventory | null;
  equipped: EquippedCosmetics;
  refresh: () => Promise<void>;
}

const EMPTY_EQUIPPED: EquippedCosmetics = {
  avatar_frame: null,
  badge: null,
  profile_effect: null,
  animated_decoration: null,
};

const SparkContext = createContext<SparkContextValue | null>(null);

function resolveEquipped(inventory: CosmeticsInventory | null): EquippedCosmetics {
  if (!inventory) return EMPTY_EQUIPPED;
  const byId = new Map(inventory.items.map((item) => [item.id, item]));
  const pick = (slot: CosmeticSlot): CosmeticItem | null => {
    const itemId = inventory.equipment[slot];
    return itemId ? byId.get(itemId) ?? null : null;
  };
  return {
    avatar_frame: pick('avatar_frame'),
    badge: pick('badge'),
    profile_effect: pick('profile_effect'),
    animated_decoration: pick('animated_decoration'),
  };
}

/**
 * Живые данные SPARK и экипировки. Баланс и предметы только с API.
 */
export function SparkProvider({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const cached = typeof window === 'undefined' ? null : readSparkCache();
  const [authenticated, setAuthenticated] = useState(Boolean(getStoredSessionToken()));
  const [loading, setLoading] = useState(Boolean(getStoredSessionToken()));
  const [walletReady, setWalletReady] = useState(!getStoredSessionToken() || Boolean(cached));
  const [error, setError] = useState<string | null>(null);
  const [balance, setBalance] = useState(cached?.balance ?? 0);
  const [inventory, setInventory] = useState<CosmeticsInventory | null>(cached?.inventory ?? null);
  const loadedRef = useRef(false);
  const refreshGen = useRef(0);

  const refresh = useCallback(async () => {
    const gen = ++refreshGen.current;
    const token = getStoredSessionToken();
    setAuthenticated(Boolean(token));
    if (!token) {
      loadedRef.current = false;
      clearSparkCache();
      setBalance(0);
      setInventory(null);
      setError(null);
      setLoading(false);
      setWalletReady(true);
      return;
    }

    if (!loadedRef.current) {
      setLoading(true);
    }
    try {
      const [wallet, nextInventory] = await Promise.all([fetchSpkWallet(), fetchMyCosmetics()]);
      if (gen !== refreshGen.current) return;
      loadedRef.current = true;
      setBalance(wallet.balance);
      setInventory(nextInventory);
      writeSparkCache({ balance: wallet.balance, inventory: nextInventory });
      setError(null);
      setWalletReady(true);
    } catch (err) {
      if (gen !== refreshGen.current) return;
      const cachedWallet = readSparkCache();
      if (!loadedRef.current && cachedWallet) {
        setBalance(cachedWallet.balance);
        setInventory(cachedWallet.inventory);
        loadedRef.current = true;
      }
      setError(sparkErrorMessage(err, 'Не удалось загрузить SPARK.'));
      setWalletReady(true);
    } finally {
      if (gen === refreshGen.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  const value = useMemo<SparkContextValue>(
    () => ({
      authenticated,
      loading,
      walletReady,
      error,
      balance,
      inventory,
      equipped: resolveEquipped(inventory),
      refresh,
    }),
    [authenticated, loading, walletReady, error, balance, inventory, refresh],
  );

  return <SparkContext.Provider value={value}>{children}</SparkContext.Provider>;
}

export function useSpark(): SparkContextValue {
  const ctx = useContext(SparkContext);
  if (!ctx) {
    throw new Error('useSpark must be used within SparkProvider');
  }
  return ctx;
}
