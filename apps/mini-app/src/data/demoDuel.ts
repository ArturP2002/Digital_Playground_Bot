/**
 * Демо-store Дуэли (frontend-first): комнаты, резерв ставки, 4% settle, commit-reveal.
 * Контрактные формы под будущие POST /v1/duels, /join, /confirm и GET fairness.
 */

import { useSyncExternalStore } from 'react';
import {
  computeDuelPool,
  demoRandomInt,
  pickDuelWinner,
  winChanceHundredths,
} from '../lib/duelMath';
import { demoTonLiteralToNanotons, formatTonLabel, NANOTONS_PER_TON } from '../lib/nanotons';
import {
  demoLockFunds,
  demoSettleStake,
  demoUnlockFunds,
  getDemoWalletSnapshot,
} from './demoWallet';
import { scheduleDemoPersist } from './demoPersist';
import { pushDemoNotification } from './demoNotifications';

export const DUEL_RULES_VERSION = 'Дуэль, версия 1';
export const DEMO_SELF_PLAYER_ID = 'self';
export const DEMO_SELF_DISPLAY_NAME = 'Игрок #1024';

/** Жизненный цикл комнаты (зеркало CREATED/OPEN → … → SETTLED). */
export type DuelRoomStatus =
  | 'open'
  | 'waiting'
  | 'confirm'
  | 'locked'
  | 'running'
  | 'settled'
  | 'cancelled';

export type DuelVisibility = 'public' | 'private';

export interface DuelPlayer {
  id: string;
  displayName: string;
  stakeNanotons: number;
  confirmed: boolean;
  isSelf: boolean;
}

export interface DuelFairness {
  /** hash(secret_seed, round_nonce, rules_version) — публикуется до LOCKED. */
  commitHash: string;
  roundNonce: string;
  rulesVersion: string;
  /** Раскрывается после SETTLED. */
  secretSeed: string | null;
  roll: number | null;
}

export interface DuelRoom {
  id: string;
  visibility: DuelVisibility;
  status: DuelRoomStatus;
  invitationToken: string | null;
  creator: DuelPlayer;
  opponent: DuelPlayer | null;
  fairness: DuelFairness;
  winnerSide: 'A' | 'B' | null;
  settledAt: string | null;
  createdAt: string;
  roundId?: string;
  startParam?: string | null;
  inviteUrl?: string | null;
}

export interface DuelHistoryItem {
  id: string;
  roomId: string;
  opponentName: string;
  selfStakeNanotons: number;
  opponentStakeNanotons: number;
  bankNanotons: number;
  feeNanotons: number;
  prizeNanotons: number;
  outcome: 'win' | 'loss';
  payoutNanotons: number;
  netNanotons: number;
  commitHash: string;
  secretSeed: string;
  roll: number;
  createdAt: string;
  timeLabel: string;
  roundId?: string;
}

export type DemoDuelErrorCode =
  | 'INSUFFICIENT_FUNDS'
  | 'NOT_FOUND'
  | 'INVALID_STATE'
  | 'SELF_DUEL'
  | 'BELOW_MINIMUM'
  | 'ALREADY_JOINED'
  | 'ROOM_FULL';

export type DemoDuelResult<T> = { ok: true; data: T } | { ok: false; error: DemoDuelErrorCode };

/** Мин. ставка в демо-UI (TBD в проде): 1 TON. */
export const MIN_DUEL_STAKE_NANOTONS = NANOTONS_PER_TON;

export const DUEL_STAKE_PRESETS_TON = [1, 2, 5, 10] as const;

const DEMO_OPPONENTS = [
  { id: 'opp-neonfox', displayName: 'NeonFox' },
  { id: 'opp-cryptok', displayName: 'CryptoFox' },
  { id: 'opp-astro', displayName: 'Astro#4471' },
  { id: 'opp-violet', displayName: 'VioletPulse' },
  { id: 'opp-toncat', displayName: 'TONcat' },
] as const;

type Listener = () => void;

const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((listener) => listener());
}

interface DemoDuelState {
  /** Публичные открытые комнаты в лобби + активная комната пользователя. */
  rooms: DuelRoom[];
  activeRoomId: string | null;
  history: DuelHistoryItem[];
}

function shortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hex = (h >>> 0).toString(16).padStart(8, '0');
  return `a${hex}e7…${hex.slice(0, 4)}`;
}

function fullCommitHash(secret: string, nonce: string, rules: string): string {
  const raw = `${secret}|${nonce}|${rules}`;
  let h1 = 2166136261;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    const c = raw.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 16777619);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `0x${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function makeInviteToken(): string {
  const part = Math.floor(Math.random() * 1e9)
    .toString(36)
    .toUpperCase();
  return `ДУЭЛЬ-${part.slice(0, 8)}`;
}

function makeNonce(): string {
  return `n_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

function makeSecret(): string {
  return `s_${Math.floor(Math.random() * 1e12).toString(36)}`;
}

/** Секреты до reveal (не в публичном снимке комнаты до SETTLED). */
const pendingSecrets = new Map<string, string>();

function createLobbySeedRooms(): DuelRoom[] {
  const samples: Array<{ name: string; stake: string; id: string }> = [
    { id: 'lobby-1', name: 'Player_3491', stake: '2' },
    { id: 'lobby-2', name: 'NovaBlade', stake: '5' },
    { id: 'lobby-3', name: 'PixelAce', stake: '1' },
    { id: 'lobby-4', name: 'LunaTON', stake: '3' },
  ];

  return samples.map((sample, index) => {
    const secret = makeSecret();
    const nonce = makeNonce();
    const roomId = sample.id;
    pendingSecrets.set(roomId, secret);
    return {
      id: roomId,
      visibility: 'public' as const,
      status: 'open' as const,
      invitationToken: null,
      creator: {
        id: `lobby-creator-${index}`,
        displayName: sample.name,
        stakeNanotons: demoTonLiteralToNanotons(sample.stake),
        confirmed: true,
        isSelf: false,
      },
      opponent: null,
      fairness: {
        commitHash: fullCommitHash(secret, nonce, DUEL_RULES_VERSION),
        roundNonce: nonce,
        rulesVersion: DUEL_RULES_VERSION,
        secretSeed: null,
        roll: null,
      },
      winnerSide: null,
      settledAt: null,
      createdAt: new Date(Date.now() - (index + 1) * 60_000).toISOString(),
    };
  });
}

function createSeedHistory(): DuelHistoryItem[] {
  return [
    {
      id: 'dh-1',
      roomId: 'hist-1',
      opponentName: 'Игрок #9823',
      selfStakeNanotons: demoTonLiteralToNanotons('2'),
      opponentStakeNanotons: demoTonLiteralToNanotons('1'),
      bankNanotons: demoTonLiteralToNanotons('3'),
      feeNanotons: demoTonLiteralToNanotons('0.12'),
      prizeNanotons: demoTonLiteralToNanotons('2.88'),
      outcome: 'win',
      payoutNanotons: demoTonLiteralToNanotons('2.88'),
      netNanotons: demoTonLiteralToNanotons('0.88'),
      commitHash: shortHash('hist-1'),
      secretSeed: 's_hist1',
      roll: 500_000_000,
      createdAt: '2026-12-15T16:00:00.000Z',
      timeLabel: 'Вчера, 19:00',
    },
    {
      id: 'dh-2',
      roomId: 'hist-2',
      opponentName: 'NeonFox',
      selfStakeNanotons: demoTonLiteralToNanotons('1'),
      opponentStakeNanotons: demoTonLiteralToNanotons('1'),
      bankNanotons: demoTonLiteralToNanotons('2'),
      feeNanotons: demoTonLiteralToNanotons('0.08'),
      prizeNanotons: demoTonLiteralToNanotons('1.92'),
      outcome: 'loss',
      payoutNanotons: 0,
      netNanotons: -demoTonLiteralToNanotons('1'),
      commitHash: shortHash('hist-2'),
      secretSeed: 's_hist2',
      roll: 1_200_000_000,
      createdAt: '2026-12-15T11:47:00.000Z',
      timeLabel: 'Вчера, 14:47',
    },
  ];
}

let roomSeq = 0;
let historySeq = 10;

let state: DemoDuelState = {
  rooms: createLobbySeedRooms(),
  activeRoomId: null,
  history: createSeedHistory(),
};

function setState(next: DemoDuelState) {
  state = next;
  emit();
  scheduleDemoPersist();
}

export interface DemoDuelPersistBlob {
  state: DemoDuelState;
  roomSeq: number;
  historySeq: number;
  pendingSecrets: Array<[string, string]>;
}

export function getDemoDuelPersistBlob(): DemoDuelPersistBlob {
  return {
    state,
    roomSeq,
    historySeq,
    pendingSecrets: [...pendingSecrets.entries()],
  };
}

export function hydrateDemoDuelPersistBlob(blob: DemoDuelPersistBlob) {
  if (!blob?.state || !Array.isArray(blob.state.rooms) || !Array.isArray(blob.state.history)) {
    return;
  }
  state = {
    rooms: blob.state.rooms,
    activeRoomId: blob.state.activeRoomId ?? null,
    history: blob.state.history,
  };
  if (Number.isInteger(blob.roomSeq) && blob.roomSeq >= 0) roomSeq = blob.roomSeq;
  if (Number.isInteger(blob.historySeq) && blob.historySeq >= 0) historySeq = blob.historySeq;
  pendingSecrets.clear();
  if (Array.isArray(blob.pendingSecrets)) {
    for (const entry of blob.pendingSecrets) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string' || typeof entry[1] !== 'string') {
        continue;
      }
      pendingSecrets.set(entry[0], entry[1]);
    }
  }
  emit();
}

function nextRoomId(): string {
  roomSeq += 1;
  return `duel_${Date.now().toString(36)}_${roomSeq}`;
}

function patchRoom(roomId: string, patch: Partial<DuelRoom>): DuelRoom | null {
  const index = state.rooms.findIndex((r) => r.id === roomId);
  if (index < 0) return null;
  const updated = { ...state.rooms[index], ...patch };
  const rooms = [...state.rooms];
  rooms[index] = updated;
  setState({ ...state, rooms });
  return updated;
}

function getRoom(roomId: string): DuelRoom | undefined {
  return state.rooms.find((r) => r.id === roomId);
}

export function getDemoDuelSnapshot(): DemoDuelState {
  return state;
}

export function subscribeDemoDuel(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDemoDuel(): DemoDuelState {
  return useSyncExternalStore(subscribeDemoDuel, getDemoDuelSnapshot, getDemoDuelSnapshot);
}

export function getActiveDuelRoom(
  snapshot: DemoDuelState = state,
): DuelRoom | null {
  if (!snapshot.activeRoomId) return null;
  return snapshot.rooms.find((r) => r.id === snapshot.activeRoomId) ?? null;
}

export function listOpenPublicDuels(snapshot: DemoDuelState = state): DuelRoom[] {
  return snapshot.rooms.filter(
    (r) =>
      r.visibility === 'public' &&
      r.status === 'open' &&
      !r.creator.isSelf &&
      r.opponent === null,
  );
}

export function listMyOpenDuels(snapshot: DemoDuelState = state): DuelRoom[] {
  return snapshot.rooms.filter((r) => {
    const involvesSelf = r.creator.isSelf || Boolean(r.opponent?.isSelf);
    if (!involvesSelf) return false;
    return r.status === 'open' || r.status === 'waiting' || r.status === 'confirm';
  });
}

/** Шансы и банк для UI (null, если нет соперника). */
export function getDuelMatchPreview(room: DuelRoom) {
  if (!room.opponent) return null;
  const pool = computeDuelPool(room.creator.stakeNanotons, room.opponent.stakeNanotons);
  const total = pool.bankNanotons;
  return {
    ...pool,
    creatorChanceHundredths: winChanceHundredths(room.creator.stakeNanotons, total),
    opponentChanceHundredths: winChanceHundredths(room.opponent.stakeNanotons, total),
  };
}

/**
 * Создать комнату: резерв ставки available → locked.
 * Зеркало POST /v1/duels.
 */
export function demoCreateDuel(params: {
  stakeNanotons: number;
  visibility: DuelVisibility;
}): DemoDuelResult<DuelRoom> {
  const { stakeNanotons, visibility } = params;
  if (!Number.isInteger(stakeNanotons) || stakeNanotons < MIN_DUEL_STAKE_NANOTONS) {
    return { ok: false, error: 'BELOW_MINIMUM' };
  }
  if (getDemoWalletSnapshot().availableNanotons < stakeNanotons) {
    return { ok: false, error: 'INSUFFICIENT_FUNDS' };
  }

  const locked = demoLockFunds(stakeNanotons, 'Ставка · Дуэль');
  if (!locked) return { ok: false, error: 'INSUFFICIENT_FUNDS' };

  const roomId = nextRoomId();
  const secret = makeSecret();
  const nonce = makeNonce();
  pendingSecrets.set(roomId, secret);

  const room: DuelRoom = {
    id: roomId,
    visibility,
    status: 'waiting',
    invitationToken: visibility === 'private' ? makeInviteToken() : null,
    creator: {
      id: DEMO_SELF_PLAYER_ID,
      displayName: DEMO_SELF_DISPLAY_NAME,
      stakeNanotons,
      confirmed: false,
      isSelf: true,
    },
    opponent: null,
    fairness: {
      commitHash: fullCommitHash(secret, nonce, DUEL_RULES_VERSION),
      roundNonce: nonce,
      rulesVersion: DUEL_RULES_VERSION,
      secretSeed: null,
      roll: null,
    },
    winnerSide: null,
    settledAt: null,
    createdAt: new Date().toISOString(),
  };

  setState({
    ...state,
    rooms: [room, ...state.rooms],
    activeRoomId: roomId,
  });

  return { ok: true, data: room };
}

/**
 * Войти в публичную комнату из лобби: резерв своей ставки.
 * Зеркало POST /v1/duels/{id}/join.
 */
export function demoJoinDuel(
  roomId: string,
  stakeNanotons: number,
): DemoDuelResult<DuelRoom> {
  const room = getRoom(roomId);
  if (!room) return { ok: false, error: 'NOT_FOUND' };
  if (room.status !== 'open' || room.opponent) {
    return { ok: false, error: 'ROOM_FULL' };
  }
  if (room.creator.isSelf || room.creator.id === DEMO_SELF_PLAYER_ID) {
    return { ok: false, error: 'SELF_DUEL' };
  }
  if (!Number.isInteger(stakeNanotons) || stakeNanotons < MIN_DUEL_STAKE_NANOTONS) {
    return { ok: false, error: 'BELOW_MINIMUM' };
  }
  if (getDemoWalletSnapshot().availableNanotons < stakeNanotons) {
    return { ok: false, error: 'INSUFFICIENT_FUNDS' };
  }

  const locked = demoLockFunds(stakeNanotons, 'Ставка · Дуэль');
  if (!locked) return { ok: false, error: 'INSUFFICIENT_FUNDS' };

  const updated: DuelRoom = {
    ...room,
    status: 'confirm',
    opponent: {
      id: DEMO_SELF_PLAYER_ID,
      displayName: DEMO_SELF_DISPLAY_NAME,
      stakeNanotons,
      confirmed: false,
      isSelf: true,
    },
    // Создатель лобби уже «на месте»; в демо считаем его неподтверждённым до confirm-экрана
    creator: { ...room.creator, confirmed: false },
  };

  const rooms = state.rooms.map((r) => (r.id === roomId ? updated : r));
  setState({ ...state, rooms, activeRoomId: roomId });
  pushDemoNotification({
    id: `n-duel-join-${roomId}`,
    kind: 'game',
    title: 'Вы вошли в Дуэль',
    preview: `Против ${room.creator.displayName} · ставка ${formatTonLabel(stakeNanotons)}`,
    body: `Вы присоединились к комнате ${room.creator.displayName}. Подтвердите участие, чтобы зафиксировать один случайный исход. Шансы пропорциональны ставкам.`,
    deepLink: { type: 'game', game: 'duel' },
    metaLabel: formatTonLabel(stakeNanotons),
  });
  return { ok: true, data: updated };
}

/** Присоединение по invitation token (приватная комната) — в демо только владелец ждёт бота. */
export function demoGetRoomByInvite(token: string): DuelRoom | null {
  const normalized = token.trim().toUpperCase();
  return (
    state.rooms.find(
      (r) => r.invitationToken && r.invitationToken.toUpperCase() === normalized,
    ) ?? null
  );
}

/**
 * Демо-соперник входит в комнату создателя с ставкой (может отличаться от A).
 */
export function demoBotJoinAsOpponent(
  roomId: string,
  opponentStakeNanotons?: number,
): DemoDuelResult<DuelRoom> {
  const room = getRoom(roomId);
  if (!room) return { ok: false, error: 'NOT_FOUND' };
  if (!room.creator.isSelf) return { ok: false, error: 'INVALID_STATE' };
  if (room.opponent || (room.status !== 'waiting' && room.status !== 'open')) {
    return { ok: false, error: 'ALREADY_JOINED' };
  }

  const pick = DEMO_OPPONENTS[Math.floor(Math.random() * DEMO_OPPONENTS.length)];
  // Чуть варьируем ставку соперника (±0 или ±1 TON), но ≥ 1 TON.
  let stake = opponentStakeNanotons;
  if (stake === undefined) {
    const base = room.creator.stakeNanotons;
    const deltaTons = ([0, 0, 1, -1] as const)[Math.floor(Math.random() * 4)];
    stake = Math.max(MIN_DUEL_STAKE_NANOTONS, base + deltaTons * NANOTONS_PER_TON);
  }
  if (!Number.isInteger(stake) || stake < MIN_DUEL_STAKE_NANOTONS) {
    return { ok: false, error: 'BELOW_MINIMUM' };
  }

  const updated: DuelRoom = {
    ...room,
    status: 'confirm',
    opponent: {
      id: pick.id,
      displayName: pick.displayName,
      stakeNanotons: stake,
      confirmed: false,
      isSelf: false,
    },
  };

  const rooms = state.rooms.map((r) => (r.id === roomId ? updated : r));
  setState({ ...state, rooms, activeRoomId: roomId });
  pushDemoNotification({
    id: `n-duel-join-${roomId}`,
    kind: 'game',
    title: 'Соперник в Дуэли найден',
    preview: `${pick.displayName} · ставка ${formatTonLabel(stake)}`,
    body: `В вашу комнату вошёл ${pick.displayName} со ставкой ${formatTonLabel(stake)}. Подтвердите участие, чтобы зафиксировать один случайный исход. Шансы пропорциональны ставкам.`,
    deepLink: { type: 'game', game: 'duel' },
    metaLabel: formatTonLabel(stake),
  });
  return { ok: true, data: updated };
}

/**
 * Подтверждение участия. Когда оба подтвердили → LOCKED.
 * Зеркало POST /v1/duels/{id}/confirm.
 */
export function demoConfirmDuel(roomId: string): DemoDuelResult<DuelRoom> {
  const room = getRoom(roomId);
  if (!room || !room.opponent) return { ok: false, error: 'INVALID_STATE' };
  if (room.status !== 'confirm') return { ok: false, error: 'INVALID_STATE' };

  const selfIsCreator = room.creator.isSelf;
  let creator = room.creator;
  let opponent = room.opponent;

  if (selfIsCreator) {
    creator = { ...creator, confirmed: true };
    // Демо: соперник подтверждает сразу после вас
    opponent = { ...opponent, confirmed: true };
  } else {
    opponent = { ...opponent, confirmed: true };
    creator = { ...creator, confirmed: true };
  }

  const both = creator.confirmed && opponent.confirmed;
  const updated: DuelRoom = {
    ...room,
    creator,
    opponent,
    status: both ? 'locked' : 'confirm',
  };

  const rooms = state.rooms.map((r) => (r.id === roomId ? updated : r));
  setState({ ...state, rooms });
  return { ok: true, data: updated };
}

/** Переход LOCKED → RUNNING (старт единственного исхода). */
export function demoStartDuelRunning(roomId: string): DemoDuelResult<DuelRoom> {
  const room = getRoom(roomId);
  if (!room || room.status !== 'locked' || !room.opponent) {
    return { ok: false, error: 'INVALID_STATE' };
  }
  const updated = patchRoom(roomId, { status: 'running' });
  return updated ? { ok: true, data: updated } : { ok: false, error: 'NOT_FOUND' };
}

/**
 * Один серверный/демо-исход: settle с комиссией 4%, reveal fairness.
 * Не «лучший из 5» — ровно один ролл.
 * Идемпотентно: повторный вызов для уже settled комнаты возвращает историю.
 */
export function demoSettleDuel(roomId: string): DemoDuelResult<{
  room: DuelRoom;
  historyItem: DuelHistoryItem;
}> {
  const room = getRoom(roomId);
  if (!room || !room.opponent) return { ok: false, error: 'INVALID_STATE' };

  if (room.status === 'settled') {
    const historyItem = state.history.find((h) => h.roomId === roomId);
    if (!historyItem) return { ok: false, error: 'INVALID_STATE' };
    return { ok: true, data: { room, historyItem } };
  }

  if (room.status !== 'running' && room.status !== 'locked') {
    return { ok: false, error: 'INVALID_STATE' };
  }

  const stakeA = room.creator.stakeNanotons;
  const stakeB = room.opponent.stakeNanotons;
  const pool = computeDuelPool(stakeA, stakeB);
  const roll = demoRandomInt(pool.bankNanotons);
  const winnerSide = pickDuelWinner(stakeA, stakeB, roll);

  const secret = pendingSecrets.get(roomId) ?? makeSecret();

  const selfIsCreator = room.creator.isSelf;
  const selfWon =
    (selfIsCreator && winnerSide === 'A') || (!selfIsCreator && winnerSide === 'B');
  const selfStake = selfIsCreator ? stakeA : stakeB;
  const opponentStake = selfIsCreator ? stakeB : stakeA;
  const opponentName = selfIsCreator
    ? room.opponent.displayName
    : room.creator.displayName;
  const payoutNanotons = selfWon ? pool.prizeNanotons : 0;

  const settle = demoSettleStake(
    selfStake,
    payoutNanotons,
    selfWon ? 'Выигрыш · Дуэль' : 'Проигрыш · Дуэль',
  );
  if (!settle.ok) return { ok: false, error: 'INVALID_STATE' };

  const historyItem: DuelHistoryItem = {
    id: `dh-${++historySeq}`,
    roomId,
    opponentName,
    selfStakeNanotons: selfStake,
    opponentStakeNanotons: opponentStake,
    bankNanotons: pool.bankNanotons,
    feeNanotons: pool.feeNanotons,
    prizeNanotons: pool.prizeNanotons,
    outcome: selfWon ? 'win' : 'loss',
    payoutNanotons,
    netNanotons: payoutNanotons - selfStake,
    commitHash: room.fairness.commitHash,
    secretSeed: secret,
    roll,
    createdAt: new Date().toISOString(),
    timeLabel: 'Только что',
  };

  const updated: DuelRoom = {
    ...room,
    status: 'settled',
    winnerSide,
    settledAt: historyItem.createdAt,
    fairness: {
      ...room.fairness,
      secretSeed: secret,
      roll,
    },
  };

  const rooms = state.rooms.map((r) => (r.id === roomId ? updated : r));
  setState({
    ...state,
    rooms,
    history: [historyItem, ...state.history],
  });
  pendingSecrets.delete(roomId);

  if (selfWon) {
    pushDemoNotification({
      id: `n-duel-${roomId}`,
      kind: 'game',
      title: 'Победа в Дуэли',
      preview: `Вы выиграли ${formatTonLabel(payoutNanotons)} против ${opponentName}`,
      body: `Матч завершён одним исходом. Ваша ставка ${formatTonLabel(selfStake)}, соперник ${formatTonLabel(opponentStake)}. Призовой фонд после комиссии 4%: ${formatTonLabel(payoutNanotons)} зачислены на доступный баланс.`,
      deepLink: { type: 'game', game: 'duel' },
      metaLabel: formatTonLabel(historyItem.netNanotons, { withSign: true }),
    });
  } else {
    pushDemoNotification({
      id: `n-duel-${roomId}`,
      kind: 'game',
      title: 'Дуэль завершена',
      preview: `Поражение против ${opponentName} · ${formatTonLabel(historyItem.netNanotons, { withSign: true })}`,
      body: `Матч завершён одним исходом. Ваша ставка ${formatTonLabel(selfStake)}, соперник ${formatTonLabel(opponentStake)}. Банк ${formatTonLabel(pool.bankNanotons)}, комиссия 4% ${formatTonLabel(pool.feeNanotons)}. Выплата 0 TON.`,
      deepLink: { type: 'game', game: 'duel' },
      metaLabel: formatTonLabel(historyItem.netNanotons, { withSign: true }),
    });
  }

  return { ok: true, data: { room: updated, historyItem } };
}

/**
 * После reload: добить locked/running матчи; без секрета вернуть свою ставку.
 */
export function recoverDemoDuelAfterHydrate() {
  const rooms = [...state.rooms];
  for (const room of rooms) {
    const involvesSelf = room.creator.isSelf || Boolean(room.opponent?.isSelf);
    if (!involvesSelf) continue;
    if (room.status !== 'locked' && room.status !== 'running') continue;

    if (!pendingSecrets.has(room.id) || !room.opponent) {
      const selfPlayer = room.creator.isSelf
        ? room.creator
        : room.opponent?.isSelf
          ? room.opponent
          : null;
      if (selfPlayer && getDemoWalletSnapshot().lockedNanotons >= selfPlayer.stakeNanotons) {
        demoUnlockFunds(selfPlayer.stakeNanotons, 'Возврат · Дуэль');
      }
      pendingSecrets.delete(room.id);
      const cancelled: DuelRoom = { ...room, status: 'cancelled' };
      setState({
        ...state,
        rooms: state.rooms.map((item) => (item.id === room.id ? cancelled : item)),
        activeRoomId: state.activeRoomId === room.id ? null : state.activeRoomId,
      });
      continue;
    }

    const settled = demoSettleDuel(room.id);
    if (!settled.ok) {
      const selfPlayer = room.creator.isSelf ? room.creator : room.opponent;
      if (selfPlayer?.isSelf && getDemoWalletSnapshot().lockedNanotons >= selfPlayer.stakeNanotons) {
        demoUnlockFunds(selfPlayer.stakeNanotons, 'Возврат · Дуэль');
      }
      pendingSecrets.delete(room.id);
      const cancelled: DuelRoom = { ...room, status: 'cancelled' };
      setState({
        ...state,
        rooms: state.rooms.map((item) => (item.id === room.id ? cancelled : item)),
        activeRoomId: state.activeRoomId === room.id ? null : state.activeRoomId,
      });
    }
  }
}

/**
 * Добить активный матч при размонтировании UI (уход с вкладки Games mid-match).
 * Не трогает waiting/confirm — только locked/running.
 */
export function demoSettleActiveMatchIfNeeded(): DemoDuelResult<{
  room: DuelRoom;
  historyItem: DuelHistoryItem;
}> | null {
  const room = getActiveDuelRoom();
  if (!room) return null;
  if (room.status !== 'running' && room.status !== 'locked') return null;
  return demoSettleDuel(room.id);
}

/** Отмена до LOCKED: возврат своей ставки без комиссии. */
export function demoCancelDuel(roomId: string): DemoDuelResult<DuelRoom> {
  const room = getRoom(roomId);
  if (!room) return { ok: false, error: 'NOT_FOUND' };
  if (
    room.status === 'locked' ||
    room.status === 'running' ||
    room.status === 'settled' ||
    room.status === 'cancelled'
  ) {
    return { ok: false, error: 'INVALID_STATE' };
  }

  const selfPlayer = room.creator.isSelf
    ? room.creator
    : room.opponent?.isSelf
      ? room.opponent
      : null;

  if (selfPlayer) {
    const unlocked = demoUnlockFunds(selfPlayer.stakeNanotons, 'Возврат · Дуэль');
    if (!unlocked) return { ok: false, error: 'INVALID_STATE' };
  }

  pendingSecrets.delete(roomId);

  const updated: DuelRoom = {
    ...room,
    status: 'cancelled',
    opponent: room.opponent,
  };

  const rooms = state.rooms.map((r) => (r.id === roomId ? updated : r));
  setState({
    ...state,
    rooms,
    activeRoomId: state.activeRoomId === roomId ? null : state.activeRoomId,
  });

  if (selfPlayer) {
    pushDemoNotification({
      id: `n-duel-cancel-${roomId}`,
      kind: 'game',
      title: 'Дуэль отменена',
      preview: `${formatTonLabel(selfPlayer.stakeNanotons)} возвращены без комиссии`,
      body: `Комната закрыта до фиксации. Ставка ${formatTonLabel(selfPlayer.stakeNanotons)} снята с резерва и возвращена на доступный баланс.`,
      deepLink: { type: 'game', game: 'duel' },
      metaLabel: 'Возврат',
    });
  }

  return { ok: true, data: updated };
}

export function demoSetActiveDuelRoom(roomId: string | null) {
  setState({ ...state, activeRoomId: roomId });
}

export function demoClearActiveDuel() {
  setState({ ...state, activeRoomId: null });
}

/** Данные fairness для экрана 20. */
export function getDuelFairness(roomId: string): DuelFairness | null {
  const room = getRoom(roomId);
  if (room) return room.fairness;
  const hist = state.history.find((h) => h.roomId === roomId);
  if (!hist) return null;
  return {
    commitHash: hist.commitHash,
    roundNonce: hist.roomId,
    rulesVersion: DUEL_RULES_VERSION,
    secretSeed: hist.secretSeed,
    roll: hist.roll,
  };
}

export function resetDemoDuel() {
  pendingSecrets.clear();
  roomSeq = 0;
  historySeq = 10;
  state = {
    rooms: createLobbySeedRooms(),
    activeRoomId: null,
    history: createSeedHistory(),
  };
  emit();
  scheduleDemoPersist();
}
