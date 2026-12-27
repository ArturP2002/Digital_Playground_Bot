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
  cancelLiveRocketStake,
  cashoutLiveRocket,
  createIdempotencyKey,
  fetchLiveRoundFairness,
  fetchRocketCurrent,
  fetchRocketHistory,
  fetchRocketRound,
  getRealtimeUrl,
  getStoredSessionToken,
  placeLiveRocketStake,
} from '../../lib/api';
import {
  demoCancelRocketStake,
  demoEnsureOpenRocketRound,
  demoPlaceRocketStake,
  demoRocketCashout,
  getDemoRocketSnapshot,
  getRocketFairness,
  subscribeDemoRocket,
  type RocketFairness,
  type RocketHistoryItem,
  type RocketRound,
} from '../../data/demoRocket';
import { mapLiveRocketHistory, mapLiveRocketRound } from '../../data/liveRocketMap';
import { pushDemoNotification } from '../../data/demoNotifications';
import { formatTonLabel } from '../../lib/nanotons';
import { formatMultiplierMilli } from '../../lib/rocketMath';
import { useDemoWallet } from '../../data/demoWallet';
import { useLiveWallet } from '../wallet/WalletProvider';

export interface RocketSession {
  live: boolean;
  loading: boolean;
  error: string | null;
  round: RocketRound | null;
  history: RocketHistoryItem[];
  minPlayers: number;
  availableNanotons: number;
  refresh: (quiet?: boolean) => Promise<void>;
  placeStake: (stakeNanotons: number) => Promise<RocketRound>;
  cancelStake: () => Promise<void>;
  cashout: (roundId?: string) => Promise<RocketRound>;
  fairnessFor: (roundId: string) => Promise<RocketFairness | null>;
  loadRound: (roundId: string) => Promise<RocketRound>;
}

const RocketContext = createContext<RocketSession | null>(null);

export function RocketProvider({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const wallet = useLiveWallet();
  const walletRefresh = wallet.refresh;
  const demoWallet = useDemoWallet();
  const live = wallet.live || Boolean(getStoredSessionToken());
  const [loading, setLoading] = useState(live);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState<RocketRound | null>(null);
  const [history, setHistory] = useState<RocketHistoryItem[]>([]);
  const [minPlayers, setMinPlayers] = useState(3);
  const [demoTick, setDemoTick] = useState(0);
  const roundIdRef = useRef<string | null>(null);
  const seenHistory = useRef(new Set<string>());
  const historyHydrated = useRef(false);

  const notifyHistory = useCallback((item: RocketHistoryItem) => {
    if (live || seenHistory.current.has(item.id)) return;
    seenHistory.current.add(item.id);
    if (!historyHydrated.current) return;
    const waitTimeoutRefund = item.outcome === 'refund' && item.crashElapsedMs == null;
    pushDemoNotification({
      id: `n-rocket-${item.id}`,
      kind: 'game',
      title: item.outcome === 'refund' ? 'Ракета: возврат ставки' : 'Ракета: раунд завершён',
      preview:
        item.outcome === 'refund'
          ? `${formatTonLabel(item.payoutNanotons)} возвращены`
          : `Остановка ${formatMultiplierMilli(item.crashMultiplierMilli)} · ${formatTonLabel(item.payoutNanotons)}`,
      body: waitTimeoutRefund
        ? 'Не набралось минимальное число игроков. Ставки возвращены без комиссии.'
        : item.outcome === 'refund'
          ? 'Никто не успел зафиксироваться. Ставки возвращены без комиссии.'
          : `Итоговая выплата — доля призового фонда по весу: ${formatTonLabel(item.payoutNanotons)}.`,
      deepLink: { type: 'game', game: 'rocket' },
    });
  }, [live]);

  const applyRound = useCallback((next: RocketRound, historyItem?: RocketHistoryItem | null) => {
    setRound(next);
    roundIdRef.current = next.id;
    if (historyItem) {
      setHistory((prev) => [historyItem, ...prev.filter((row) => row.id !== historyItem.id)]);
      notifyHistory(historyItem);
    }
  }, [notifyHistory]);

  const refresh = useCallback(
    async (quiet = false) => {
      if (!live) {
        demoEnsureOpenRocketRound();
        const snap = getDemoRocketSnapshot();
        setRound(snap.currentRound);
        setHistory(snap.history);
        setMinPlayers(3);
        setLoading(false);
        return;
      }
      if (!quiet) setLoading(true);
      try {
        const [current, hist] = await Promise.all([fetchRocketCurrent(), fetchRocketHistory()]);
        setMinPlayers(current.min_players || 3);
        const mappedHistory = hist.map(mapLiveRocketHistory);
        mappedHistory.forEach((item) => notifyHistory(item));
        historyHydrated.current = true;
        setHistory(mappedHistory);
        applyRound(mapLiveRocketRound(current), current.history_item ? mapLiveRocketHistory(current.history_item) : null);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Не удалось загрузить Ракету.');
      } finally {
        setLoading(false);
      }
    },
    [applyRound, live, notifyHistory],
  );

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  useEffect(() => {
    if (live) return;
    return subscribeDemoRocket(() => setDemoTick((n) => n + 1));
  }, [live]);

  useEffect(() => {
    if (live) return;
    const snap = getDemoRocketSnapshot();
    setRound(snap.currentRound);
    setHistory(snap.history);
  }, [demoTick, live]);

  useEffect(() => {
    if (!enabled || !live) return;
    const token = getStoredSessionToken();
    if (!token) return;
    let closed = false;
    let socket: WebSocket | null = null;
    let reconnect: number | null = null;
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
            payload?: { event?: string; round_id?: string; round?: unknown };
          };
          if (payload.type === 'authed' && payload.user_id) {
            socket?.send(JSON.stringify({ type: 'subscribe', channel: `user:${payload.user_id}` }));
            socket?.send(JSON.stringify({ type: 'subscribe', channel: 'game:rocket:current' }));
            if (roundIdRef.current) {
              socket?.send(JSON.stringify({ type: 'subscribe', channel: `game:rocket:${roundIdRef.current}` }));
            }
            void refresh(true);
            return;
          }
          const eventName = payload.payload?.event ?? payload.type;
          if (eventName === 'ROCKET_TICK') {
            return;
          }
          if (eventName === 'BALANCE_CHANGED' || payload.payload?.round_id) {
            void walletRefresh();
            void refresh(true);
          }
        } catch {
          // REST snapshot remains source of truth
        }
      });
      socket.addEventListener('close', () => {
        if (closed) return;
        reconnect = window.setTimeout(connect, 1500);
      });
    };
    connect();
    const poll = window.setInterval(() => {
      void refresh(true);
    }, 1500);
    return () => {
      closed = true;
      if (reconnect) window.clearTimeout(reconnect);
      window.clearInterval(poll);
      socket?.close();
    };
  }, [enabled, live, refresh, walletRefresh]);

  const value = useMemo<RocketSession>(
    () => ({
      live,
      loading,
      error,
      round,
      history,
      minPlayers,
      availableNanotons: live ? wallet.availableNanotons : demoWallet.availableNanotons,
      refresh,
      async placeStake(stakeNanotons) {
        if (!live) {
          demoEnsureOpenRocketRound();
          const result = demoPlaceRocketStake(stakeNanotons);
          if (!result.ok) throw new Error(stakeError(result.error));
          return result.data;
        }
        const current = round ?? mapLiveRocketRound(await fetchRocketCurrent());
        const next = mapLiveRocketRound(
          await placeLiveRocketStake(current.id, String(stakeNanotons), createIdempotencyKey()),
        );
        applyRound(next);
        await walletRefresh();
        return next;
      },
      async cancelStake() {
        if (!live) {
          const result = demoCancelRocketStake();
          if (!result.ok) throw new Error('Не удалось отменить ставку');
          return;
        }
        if (!round) return;
        const next = mapLiveRocketRound(await cancelLiveRocketStake(round.id, createIdempotencyKey()));
        applyRound(next);
        await walletRefresh();
      },
      async cashout(roundId) {
        if (!live) {
          const result = demoRocketCashout();
          if (!result.ok) {
            throw new Error(result.error === 'CRASHED' ? 'Ракета уже остановилась' : 'Не удалось зафиксировать');
          }
          return result.data.round;
        }
        const id = roundId ?? round?.id;
        if (!id) throw new Error('Раунд не найден');
        const next = mapLiveRocketRound(await cashoutLiveRocket(id, createIdempotencyKey()));
        if (!round || round.id === next.id) applyRound(next);
        return next;
      },
      async fairnessFor(roundId) {
        if (!live) return getRocketFairness(roundId);
        const data = await fetchLiveRoundFairness(roundId);
        return {
          commitHash: data.commit_hash,
          roundNonce: data.round_nonce,
          rulesVersion: data.rules_title || data.rules_version,
          secretSeed: data.secret_seed,
          crashElapsedMs: data.crash_elapsed_ms,
          crashMultiplierMilli: data.crash_multiplier_milli ? Number(data.crash_multiplier_milli) : null,
        };
      },
      async loadRound(roundId) {
        if (!live) {
          demoEnsureOpenRocketRound();
          const snap = getDemoRocketSnapshot();
          if (snap.currentRound?.id === roundId) return snap.currentRound;
          throw new Error('Раунд не найден');
        }
        const data = await fetchRocketRound(roundId);
        const mapped = mapLiveRocketRound(data);
        if (data.history_item) {
          const item = mapLiveRocketHistory(data.history_item);
          setHistory((prev) => [item, ...prev.filter((row) => row.id !== item.id)]);
          notifyHistory(item);
        }
        return mapped;
      },
    }),
    [applyRound, demoWallet.availableNanotons, error, history, live, loading, minPlayers, notifyHistory, refresh, round, wallet.availableNanotons, walletRefresh],
  );

  return <RocketContext.Provider value={value}>{children}</RocketContext.Provider>;
}

export function useRocketSession(): RocketSession {
  const ctx = useContext(RocketContext);
  if (!ctx) throw new Error('useRocketSession must be used within RocketProvider');
  return ctx;
}

function stakeError(code: string): string {
  if (code === 'INSUFFICIENT_FUNDS') return 'Недостаточно средств';
  if (code === 'ALREADY_JOINED') return 'Вы уже в этом раунде';
  if (code === 'ROUND_CLOSED') return 'Раунд закрыт для ставок';
  return 'Не удалось сделать ставку';
}

