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
  cancelLiveBallStake,
  createIdempotencyKey,
  fetchBallCurrent,
  fetchBallHistory,
  fetchBallRound,
  fetchLiveRoundFairness,
  getRealtimeUrl,
  getStoredSessionToken,
  placeLiveBallStake,
} from '../../lib/api';
import type { BallSector } from '../../lib/ballMath';
import {
  demoCancelBallStake,
  demoEnsureOpenBallRound,
  demoPlaceBallStake,
  getBallFairness,
  getDemoBallSnapshot,
  subscribeDemoBall,
  type BallFairness,
  type BallHistoryItem,
  type BallRound,
} from '../../data/demoBall';
import { mapLiveBallHistory, mapLiveBallRound } from '../../data/liveBallMap';
import { pushDemoNotification } from '../../data/demoNotifications';
import { formatTonLabel } from '../../lib/nanotons';
import { nanotonsFromApi } from '../../lib/tonPayload';
import { useDemoWallet } from '../../data/demoWallet';
import { useLiveWallet } from '../wallet/WalletProvider';

export interface BallSession {
  live: boolean;
  loading: boolean;
  error: string | null;
  round: BallRound | null;
  history: BallHistoryItem[];
  jackpotNanotons: number;
  minPlayers: number;
  availableNanotons: number;
  refresh: (quiet?: boolean) => Promise<void>;
  placeStake: (sectors: BallSector[], stakePerSectorNanotons: number) => Promise<BallRound>;
  cancelStake: () => Promise<void>;
  fairnessFor: (roundId: string) => Promise<BallFairness | null>;
  loadRound: (roundId: string) => Promise<BallRound>;
}

const BallContext = createContext<BallSession | null>(null);

export function BallProvider({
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
  const [round, setRound] = useState<BallRound | null>(null);
  const [history, setHistory] = useState<BallHistoryItem[]>([]);
  const [jackpotNanotons, setJackpot] = useState(0);
  const [minPlayers, setMinPlayers] = useState(2);
  const [demoTick, setDemoTick] = useState(0);
  const roundIdRef = useRef<string | null>(null);
  const seenHistory = useRef(new Set<string>());
  const historyHydrated = useRef(false);

  const notifyHistory = useCallback(
    (item: BallHistoryItem) => {
      if (live || seenHistory.current.has(item.id)) return;
      seenHistory.current.add(item.id);
      if (!historyHydrated.current) return;
      pushDemoNotification({
        id: `n-ball-${item.id}`,
        kind: 'game',
        title:
          item.outcome === 'carry'
            ? 'Шар: джекпот перенесён'
            : item.outcome === 'win'
              ? 'Шар: выплата'
              : item.outcome === 'refund'
                ? 'Шар: возврат ставки'
                : 'Шар: раунд завершён',
        preview:
          item.outcome === 'refund'
            ? `${formatTonLabel(item.payoutNanotons)} возвращены`
            : `Сектор ${item.winningSector ?? '—'} · ${formatTonLabel(item.payoutNanotons)}`,
        body:
          item.outcome === 'refund'
            ? 'Раунд отменён до вращения. Новые ставки возвращены, джекпот сохранён.'
            : item.outcome === 'carry'
              ? 'Никто не угадал сектор. Приз после комиссии с новых ставок перенесён в джекпот.'
              : `Выпал сектор ${item.winningSector ?? '—'}. Выплата ${formatTonLabel(item.payoutNanotons)}.`,
        deepLink: { type: 'game', game: 'ball' },
      });
    },
    [live],
  );

  const applyRound = useCallback(
    (next: BallRound, historyItem?: BallHistoryItem | null) => {
      setRound(next);
      roundIdRef.current = next.id;
      if (historyItem) {
        setHistory((prev) => [historyItem, ...prev.filter((row) => row.id !== historyItem.id)]);
        notifyHistory(historyItem);
      }
    },
    [notifyHistory],
  );

  const refresh = useCallback(
    async (quiet = false) => {
      if (!live) {
        demoEnsureOpenBallRound();
        const snap = getDemoBallSnapshot();
        setRound(snap.currentRound);
        setHistory(snap.history);
        setJackpot(snap.jackpotNanotons);
        setMinPlayers(2);
        setLoading(false);
        return;
      }
      if (!quiet) setLoading(true);
      try {
        const [current, hist] = await Promise.all([fetchBallCurrent(), fetchBallHistory()]);
        setJackpot(nanotonsFromApi(current.jackpot_nanotons));
        setMinPlayers(current.round.min_players || 2);
        const mappedHistory = hist.map(mapLiveBallHistory);
        mappedHistory.forEach((item) => notifyHistory(item));
        historyHydrated.current = true;
        setHistory(mappedHistory);
        applyRound(
          mapLiveBallRound(current.round),
          current.round.history_item ? mapLiveBallHistory(current.round.history_item) : null,
        );
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Не удалось загрузить игру с шаром.');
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
    return subscribeDemoBall(() => setDemoTick((n) => n + 1));
  }, [live]);

  useEffect(() => {
    if (live) return;
    const snap = getDemoBallSnapshot();
    setRound(snap.currentRound);
    setHistory(snap.history);
    setJackpot(snap.jackpotNanotons);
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
            payload?: { event?: string; round_id?: string };
          };
          if (payload.type === 'authed' && payload.user_id) {
            socket?.send(JSON.stringify({ type: 'subscribe', channel: `user:${payload.user_id}` }));
            socket?.send(JSON.stringify({ type: 'subscribe', channel: 'game:ball:current' }));
            if (roundIdRef.current) {
              socket?.send(JSON.stringify({ type: 'subscribe', channel: `game:ball:${roundIdRef.current}` }));
            }
            void refresh(true);
            return;
          }
          if (payload.payload?.event === 'BALANCE_CHANGED' || payload.payload?.round_id) {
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

  const value = useMemo<BallSession>(
    () => ({
      live,
      loading,
      error,
      round,
      history,
      jackpotNanotons,
      minPlayers,
      availableNanotons: live ? wallet.availableNanotons : demoWallet.availableNanotons,
      refresh,
      async placeStake(sectors, stakePerSectorNanotons) {
        if (!live) {
          demoEnsureOpenBallRound();
          const result = demoPlaceBallStake(sectors, stakePerSectorNanotons);
          if (!result.ok) throw new Error(ballStakeError(result.error));
          return result.data;
        }
        const current = round ?? mapLiveBallRound((await fetchBallCurrent()).round);
        const next = mapLiveBallRound(
          await placeLiveBallStake(
            current.id,
            sectors,
            String(stakePerSectorNanotons),
            createIdempotencyKey(),
          ),
        );
        applyRound(next);
        await walletRefresh();
        return next;
      },
      async cancelStake() {
        if (!live) {
          const result = demoCancelBallStake();
          if (!result.ok) throw new Error('Не удалось отменить ставку');
          return;
        }
        if (!round) return;
        const next = mapLiveBallRound(await cancelLiveBallStake(round.id, createIdempotencyKey()));
        applyRound(next);
        await walletRefresh();
      },
      async fairnessFor(roundId) {
        if (!live) return getBallFairness(roundId);
        const data = await fetchLiveRoundFairness(roundId);
        const sector = data.winning_sector;
        return {
          commitHash: data.commit_hash,
          roundNonce: data.round_nonce,
          rulesVersion: data.rules_title || data.rules_version,
          secretSeed: data.secret_seed,
          winningSector:
            sector === 1 || sector === 2 || sector === 3 || sector === 4 || sector === 5 || sector === 6
              ? sector
              : null,
        };
      },
      async loadRound(roundId) {
        if (!live) {
          demoEnsureOpenBallRound();
          const snap = getDemoBallSnapshot();
          if (snap.currentRound?.id === roundId) return snap.currentRound;
          throw new Error('Раунд не найден');
        }
        const data = await fetchBallRound(roundId);
        const mapped = mapLiveBallRound(data);
        if (data.history_item) {
          const item = mapLiveBallHistory(data.history_item);
          setHistory((prev) => [item, ...prev.filter((row) => row.id !== item.id)]);
          notifyHistory(item);
        }
        return mapped;
      },
    }),
    [
      applyRound,
      demoWallet.availableNanotons,
      error,
      history,
      jackpotNanotons,
      live,
      loading,
      minPlayers,
      refresh,
      round,
      wallet.availableNanotons,
      walletRefresh,
      notifyHistory,
    ],
  );

  return <BallContext.Provider value={value}>{children}</BallContext.Provider>;
}

export function useBallSession(): BallSession {
  const ctx = useContext(BallContext);
  if (!ctx) throw new Error('useBallSession must be used within BallProvider');
  return ctx;
}

function ballStakeError(code: string): string {
  if (code === 'INSUFFICIENT_FUNDS') return 'Недостаточно средств';
  if (code === 'ALREADY_JOINED') return 'Вы уже в этом раунде';
  if (code === 'NO_SECTORS') return 'Выберите сектора';
  return 'Не удалось сделать ставку';
}
