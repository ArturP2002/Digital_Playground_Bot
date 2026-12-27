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
  cancelLiveDuel,
  confirmLiveDuel,
  createIdempotencyKey,
  createLiveDuel,
  fetchDuel,
  fetchDuelByInvite,
  fetchDuelHistory,
  fetchMyDuels,
  fetchPublicDuels,
  fetchRoundFairness,
  getRealtimeUrl,
  getStoredSessionToken,
  joinLiveDuel,
  type LiveDuelRoom,
} from '../../lib/api';
import {
  demoCancelDuel,
  demoClearActiveDuel,
  demoConfirmDuel,
  demoCreateDuel,
  demoJoinDuel,
  demoSetActiveDuelRoom,
  demoStartDuelRunning,
  getActiveDuelRoom,
  getDemoDuelSnapshot,
  getDuelFairness,
  listMyOpenDuels,
  listOpenPublicDuels,
  subscribeDemoDuel,
  type DuelFairness,
  type DuelHistoryItem,
  type DuelRoom,
  type DuelVisibility,
} from '../../data/demoDuel';
import { mapLiveHistory, mapLiveRoom } from '../../data/liveDuelMap';
import { useLiveWallet } from '../wallet/WalletProvider';

export interface DuelRefreshOptions {
  quiet?: boolean;
}

export interface DuelSession {
  live: boolean;
  loading: boolean;
  error: string | null;
  publicRooms: DuelRoom[];
  myRooms: DuelRoom[];
  history: DuelHistoryItem[];
  activeRoom: DuelRoom | null;
  availableNanotons: number;
  refresh: (opts?: DuelRefreshOptions) => Promise<void>;
  create: (stakeNanotons: number, visibility: DuelVisibility) => Promise<DuelRoom>;
  join: (roomId: string, stakeNanotons: number, invitationToken?: string | null) => Promise<DuelRoom>;
  confirm: (roomId: string) => Promise<DuelRoom>;
  cancel: (roomId: string) => Promise<void>;
  setActive: (roomId: string | null) => void;
  loadRoom: (roomId: string) => Promise<DuelRoom>;
  loadInvite: (token: string) => Promise<DuelRoom>;
  fairnessFor: (room: DuelRoom) => Promise<DuelFairness | null>;
}

const DuelContext = createContext<DuelSession | null>(null);

export function DuelProvider({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const wallet = useLiveWallet();
  const live = wallet.live || Boolean(getStoredSessionToken());
  const walletRefresh = wallet.refresh;
  const [loading, setLoading] = useState(live);
  const [error, setError] = useState<string | null>(null);
  const [publicRooms, setPublicRooms] = useState<DuelRoom[]>([]);
  const [myRooms, setMyRooms] = useState<DuelRoom[]>([]);
  const [history, setHistory] = useState<DuelHistoryItem[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<DuelRoom | null>(null);
  const [demoTick, setDemoTick] = useState(0);
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectRef = useRef<number | null>(null);
  const activeRoomIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  const applyLiveRoom = useCallback((room: LiveDuelRoom) => {
    const mapped = mapLiveRoom(room);
    if (!activeRoomIdRef.current || activeRoomIdRef.current === mapped.id) {
      setActiveRoom(mapped);
      setActiveRoomId(mapped.id);
      activeRoomIdRef.current = mapped.id;
    }
    if (room.history_item) {
      const item = mapLiveHistory(room.history_item);
      setHistory((prev) => [item, ...prev.filter((row) => row.id !== item.id)]);
    }
    return mapped;
  }, []);

  const refresh = useCallback(
    async (opts?: DuelRefreshOptions) => {
      if (!live) {
        const snap = getDemoDuelSnapshot();
        setPublicRooms(listOpenPublicDuels(snap));
        setMyRooms(listMyOpenDuels(snap));
        setHistory(snap.history);
        setActiveRoom(getActiveDuelRoom(snap));
        setLoading(false);
        return;
      }
      if (!opts?.quiet) setLoading(true);
      try {
        const [pub, mine, hist] = await Promise.all([
          fetchPublicDuels(),
          fetchMyDuels(),
          fetchDuelHistory(),
        ]);
        setPublicRooms(pub.map(mapLiveRoom));
        setMyRooms(mine.map(mapLiveRoom));
        setHistory(hist.map(mapLiveHistory));
        const roomId = activeRoomIdRef.current;
        if (roomId) {
          const room = await fetchDuel(roomId);
          applyLiveRoom(room);
        }
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Не удалось загрузить дуэли.');
      } finally {
        setLoading(false);
      }
    },
    [applyLiveRoom, live],
  );

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  useEffect(() => {
    if (live) return;
    return subscribeDemoDuel(() => setDemoTick((n) => n + 1));
  }, [live]);

  useEffect(() => {
    if (live) return;
    const snap = getDemoDuelSnapshot();
    setPublicRooms(listOpenPublicDuels(snap));
    setMyRooms(listMyOpenDuels(snap));
    setHistory(snap.history);
    setActiveRoom(getActiveDuelRoom(snap));
  }, [demoTick, live]);

  useEffect(() => {
    if (!enabled || !live) return;
    const token = getStoredSessionToken();
    if (!token) return;

    let closed = false;
    const connect = () => {
      if (closed) return;
      const socket = new WebSocket(getRealtimeUrl());
      socketRef.current = socket;
      socket.addEventListener('open', () => {
        socket.send(JSON.stringify({ type: 'auth', token }));
      });
      socket.addEventListener('message', (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as {
            type?: string;
            user_id?: string;
            payload?: {
              duel?: LiveDuelRoom;
              duel_id?: string;
              reason?: string;
              event?: string;
            };
          };
          if (payload.type === 'authed' && payload.user_id) {
            socket.send(JSON.stringify({ type: 'subscribe', channel: `user:${payload.user_id}` }));
            const roomId = activeRoomIdRef.current;
            if (roomId) {
              socket.send(JSON.stringify({ type: 'subscribe', channel: `duel:${roomId}` }));
            }
            void refresh({ quiet: true });
            return;
          }
          const liveRoom = payload.payload?.duel;
          const duelId = liveRoom?.id ?? payload.payload?.duel_id;
          const eventName = payload.payload?.event ?? payload.type;
          if (eventName === 'BALANCE_CHANGED') {
            void walletRefresh();
          }
          if (liveRoom) {
            applyLiveRoom(liveRoom);
          } else if (duelId && activeRoomIdRef.current === duelId) {
            void fetchDuel(duelId)
              .then((room) => applyLiveRoom(room))
              .catch(() => undefined);
          }
          if (duelId || eventName === 'BALANCE_CHANGED') {
            void refresh({ quiet: true });
          }
        } catch {
          // ignore malformed events; REST snapshot remains source of truth
        }
      });
      socket.addEventListener('close', () => {
        if (closed) return;
        reconnectRef.current = window.setTimeout(connect, 1500);
      });
    };
    connect();
    return () => {
      closed = true;
      if (reconnectRef.current) window.clearTimeout(reconnectRef.current);
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [applyLiveRoom, enabled, live, refresh, walletRefresh]);

  useEffect(() => {
    if (!live || !activeRoomId) return;
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'subscribe', channel: `duel:${activeRoomId}` }));
    }
    const timer = window.setInterval(() => {
      void fetchDuel(activeRoomId)
        .then((room) => applyLiveRoom(room))
        .catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [activeRoomId, applyLiveRoom, live]);

  const value = useMemo<DuelSession>(() => {
    const demoWalletAvailable = wallet.live ? wallet.availableNanotons : 0;
    return {
      live,
      loading,
      error,
      publicRooms,
      myRooms,
      history,
      activeRoom,
      availableNanotons: demoWalletAvailable,
      refresh,
      async create(stakeNanotons, visibility) {
        if (!live) {
          const result = demoCreateDuel({ stakeNanotons, visibility });
          if (!result.ok) throw new Error(result.error);
          return result.data;
        }
        const room = mapLiveRoom(
          await createLiveDuel(String(stakeNanotons), visibility, createIdempotencyKey()),
        );
        setActiveRoomId(room.id);
        activeRoomIdRef.current = room.id;
        setActiveRoom(room);
        await walletRefresh();
        await refresh({ quiet: true });
        return room;
      },
      async join(roomId, stakeNanotons, invitationToken) {
        if (!live) {
          const result = demoJoinDuel(roomId, stakeNanotons);
          if (!result.ok) throw new Error(result.error);
          return result.data;
        }
        const room = mapLiveRoom(
          await joinLiveDuel(roomId, String(stakeNanotons), createIdempotencyKey(), invitationToken),
        );
        setActiveRoomId(room.id);
        activeRoomIdRef.current = room.id;
        setActiveRoom(room);
        await walletRefresh();
        await refresh({ quiet: true });
        return room;
      },
      async confirm(roomId) {
        if (!live) {
          const confirmed = demoConfirmDuel(roomId);
          if (!confirmed.ok) throw new Error(confirmed.error);
          const started = demoStartDuelRunning(roomId);
          if (!started.ok) throw new Error(started.error);
          return started.data;
        }
        const room = mapLiveRoom(await confirmLiveDuel(roomId, createIdempotencyKey()));
        setActiveRoom(room);
        return room;
      },
      async cancel(roomId) {
        if (!live) {
          demoCancelDuel(roomId);
          demoClearActiveDuel();
          setActiveRoomId(null);
          activeRoomIdRef.current = null;
          setActiveRoom(null);
          return;
        }
        await cancelLiveDuel(roomId, createIdempotencyKey());
        setActiveRoomId(null);
        activeRoomIdRef.current = null;
        setActiveRoom(null);
        await walletRefresh();
        await refresh({ quiet: true });
      },
      setActive(roomId) {
        setActiveRoomId(roomId);
        activeRoomIdRef.current = roomId;
        if (!live) {
          demoSetActiveDuelRoom(roomId);
          setActiveRoom(roomId ? getDemoDuelSnapshot().rooms.find((item) => item.id === roomId) ?? null : null);
          return;
        }
        if (!roomId) {
          setActiveRoom(null);
          return;
        }
        void fetchDuel(roomId).then((room) => applyLiveRoom(room));
      },
      async loadRoom(roomId) {
        if (!live) {
          const room = getDemoDuelSnapshot().rooms.find((item) => item.id === roomId);
          if (!room) throw new Error('Комната не найдена');
          return room;
        }
        setActiveRoomId(roomId);
        activeRoomIdRef.current = roomId;
        return applyLiveRoom(await fetchDuel(roomId));
      },
      async loadInvite(token) {
        if (!live) {
          throw new Error('Приглашения доступны после входа в Telegram.');
        }
        const room = await fetchDuelByInvite(token);
        setActiveRoomId(room.id);
        activeRoomIdRef.current = room.id;
        return applyLiveRoom(room);
      },
      async fairnessFor(room) {
        if (!live) return getDuelFairness(room.id);
        if (!room.roundId) return room.fairness;
        const data = await fetchRoundFairness(room.roundId);
        return {
          commitHash: data.commit_hash,
          roundNonce: data.round_nonce,
          rulesVersion: data.rules_title || data.rules_version,
          secretSeed: data.secret_seed,
          roll: data.roll != null ? Number(data.roll) : null,
        };
      },
    };
  }, [
    activeRoom,
    applyLiveRoom,
    error,
    history,
    live,
    loading,
    myRooms,
    publicRooms,
    refresh,
    wallet.availableNanotons,
    wallet.live,
    walletRefresh,
  ]);

  return <DuelContext.Provider value={value}>{children}</DuelContext.Provider>;
}

export function useDuelSession(): DuelSession {
  const ctx = useContext(DuelContext);
  if (!ctx) {
    throw new Error('useDuelSession must be used within DuelProvider');
  }
  return ctx;
}
