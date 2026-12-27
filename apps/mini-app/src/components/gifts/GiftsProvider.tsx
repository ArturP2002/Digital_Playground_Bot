import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getRealtimeUrl, getStoredSessionToken } from '../../lib/api';
import { getGiftsMarketSnapshot, refreshLiveGiftsMarket, setGiftsRefresh } from '../../data/giftsMarket';
import { useLiveWallet } from '../wallet/WalletProvider';

interface GiftsLiveState {
  live: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

const GiftsContext = createContext<GiftsLiveState | null>(null);

export function GiftsProvider({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const wallet = useLiveWallet();
  const walletRefresh = wallet.refresh;
  const [live, setLive] = useState(Boolean(getStoredSessionToken()));
  const [loading, setLoading] = useState(Boolean(getStoredSessionToken()));
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const token = getStoredSessionToken();
    setLive(Boolean(token));
    if (!token) {
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    try {
      await refreshLiveGiftsMarket();
      await walletRefresh();
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить Gifts');
    } finally {
      setLoading(false);
    }
  }, [walletRefresh]);

  useEffect(() => {
    setGiftsRefresh(refresh);
    return () => setGiftsRefresh(null);
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !live) return;
    const token = getStoredSessionToken();
    if (!token) return;

    let closed = false;
    let socket: WebSocket | null = null;
    const connect = () => {
      if (closed) return;
      socket = new WebSocket(getRealtimeUrl());
      socket.addEventListener('open', () => {
        socket?.send(JSON.stringify({ type: 'auth', token }));
      });
      socket.addEventListener('message', (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as {
            type?: string;
            user_id?: string;
            payload?: { event?: string };
          };
          if (payload.type === 'authed' && payload.user_id) {
            socket?.send(JSON.stringify({ type: 'subscribe', channel: `user:${payload.user_id}` }));
            for (const auction of getGiftsMarketSnapshot().auctions) {
              socket?.send(JSON.stringify({ type: 'subscribe', channel: `auction:${auction.id}` }));
            }
            return;
          }
          const eventName = payload.payload?.event ?? payload.type;
          if (
            eventName === 'AUCTION_OUTBID' ||
            eventName === 'GIFT_TRANSFERRED' ||
            eventName === 'BALANCE_CHANGED' ||
            eventName === 'ROUND_SETTLED'
          ) {
            void refresh();
          }
        } catch {
          // ignore malformed frames
        }
      });
      socket.addEventListener('close', () => {
        if (!closed) window.setTimeout(connect, 1500);
      });
    };
    connect();
    return () => {
      closed = true;
      socket?.close();
    };
  }, [enabled, live, refresh]);

  const value = useMemo(
    () => ({ live, loading, error, refresh }),
    [live, loading, error, refresh],
  );

  return <GiftsContext.Provider value={value}>{children}</GiftsContext.Provider>;
}

export function useLiveGifts(): GiftsLiveState {
  const ctx = useContext(GiftsContext);
  if (!ctx) {
    return {
      live: Boolean(getStoredSessionToken()),
      loading: false,
      error: null,
      refresh: refreshLiveGiftsMarket,
    };
  }
  return ctx;
}
