/**
 * Демо-store «Игры с шаром» (frontend-first): сектора, jackpot carry, settle 4% только с B_t.
 * Контрактные формы под будущие:
 *   GET  /v1/games/ball/rounds/current
 *   POST /v1/games/{type}/rounds/{id}/stakes
 *   GET  /v1/rounds/{id}/fairness
 */

import { useSyncExternalStore } from 'react';
import {
  BALL_SECTORS,
  computeBallPool,
  distributeBallPayouts,
  type BallSector,
} from '../lib/ballMath';
import { demoTonLiteralToNanotons, formatTonLabel, NANOTONS_PER_TON } from '../lib/nanotons';
import {
  demoLockFunds,
  demoSettleStake,
  demoUnlockFunds,
  getDemoWalletSnapshot,
} from './demoWallet';
import { scheduleDemoPersist } from './demoPersist';
import { pushDemoNotification } from './demoNotifications';

export const BALL_RULES_VERSION = 'Игра с шаром, версия 1';
export const DEMO_BALL_SELF_ID = 'self';
export const DEMO_BALL_SELF_NAME = 'Игрок #1024';

/** Мин. ставка на один сектор в демо-UI: 1 TON. */
export const MIN_BALL_STAKE_PER_SECTOR_NANOTONS = NANOTONS_PER_TON;

export const BALL_STAKE_PRESETS_TON = [1, 2, 5, 10] as const;

/** Демо: минимум участников (включая self) перед LOCK. */
export const BALL_MIN_PLAYERS = 2;

export type BallRoundStatus =
  | 'open'
  | 'locked'
  | 'running'
  | 'settling'
  | 'settled'
  | 'cancelled';

export interface BallFairness {
  commitHash: string;
  roundNonce: string;
  rulesVersion: string;
  secretSeed: string | null;
  /** Reveal после SETTLED. */
  winningSector: BallSector | null;
}

export interface BallPlayerStake {
  id: string;
  displayName: string;
  isSelf: boolean;
  /** Выбранные сектора (уникальные 1…6). */
  sectors: BallSector[];
  /** Ставка на каждый выбранный сектор (одинаковая в демо). */
  stakePerSectorNanotons: number;
  totalStakeNanotons: number;
  /** Выплата после settle (null до settle). */
  payoutNanotons: number | null;
}

export interface BallRound {
  id: string;
  status: BallRoundStatus;
  players: BallPlayerStake[];
  fairness: BallFairness;
  /** Jackpot на входе в раунд J_{t-1}. */
  jackpotInNanotons: number;
  /** Σ новых ставок B_t. */
  newBetsNanotons: number;
  /** После settle: новый jackpot (0 при победителях, иначе P_t). */
  jackpotOutNanotons: number | null;
  feeNanotons: number | null;
  prizeNanotons: number | null;
  settledAt: string | null;
  createdAt: string;
}

export interface BallHistoryItem {
  id: string;
  roundId: string;
  selfSectors: BallSector[];
  selfStakeNanotons: number;
  winningSector: BallSector | null;
  jackpotInNanotons: number;
  newBetsNanotons: number;
  feeNanotons: number;
  prizeNanotons: number;
  jackpotOutNanotons: number;
  payoutNanotons: number;
  netNanotons: number;
  /** win — ставка на сектор; loss — не угадал; carry — никто не угадал; refund — отмена до спина. */
  outcome: 'win' | 'loss' | 'carry' | 'refund';
  playersCount: number;
  commitHash: string;
  secretSeed: string | null;
  createdAt: string;
  timeLabel: string;
}

export type DemoBallErrorCode =
  | 'INSUFFICIENT_FUNDS'
  | 'NOT_FOUND'
  | 'INVALID_STATE'
  | 'BELOW_MINIMUM'
  | 'ALREADY_JOINED'
  | 'ROUND_CLOSED'
  | 'NO_SECTORS';

export type DemoBallResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: DemoBallErrorCode };

const DEMO_BOTS = [
  { id: 'bot-orbit', displayName: 'OrbitFox' },
  { id: 'bot-sector', displayName: 'Sector#6' },
  { id: 'bot-neonring', displayName: 'NeonRing' },
  { id: 'bot-jackpot', displayName: 'JackpotKid' },
  { id: 'bot-cyanball', displayName: 'CyanBall' },
] as const;

type Listener = () => void;

const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((listener) => listener());
}

interface DemoBallState {
  /** Накопительный Jackpot.escrow между раундами. */
  jackpotNanotons: number;
  currentRound: BallRound | null;
  history: BallHistoryItem[];
}

const pendingSecrets = new Map<
  string,
  { secret: string; winningSector: BallSector }
>();

function shortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hex = (h >>> 0).toString(16).padStart(8, '0');
  return `b${hex}a1…${hex.slice(0, 4)}`;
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

function makeNonce(): string {
  return `n_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

function makeSecret(): string {
  return `s_${Math.floor(Math.random() * 1e12).toString(36)}`;
}

function pickWinningSector(secret: string, nonce: string): BallSector {
  let h = 0;
  const key = `${secret}:${nonce}`;
  for (let i = 0; i < key.length; i += 1) {
    h = (h * 31 + key.charCodeAt(i)) >>> 0;
  }
  return ((h % 6) + 1) as BallSector;
}

function sumNewBets(players: BallPlayerStake[]): number {
  return players.reduce((s, p) => s + p.totalStakeNanotons, 0);
}

function stakesOnSector(
  players: BallPlayerStake[],
  sector: BallSector,
): number {
  return players.reduce((sum, p) => {
    if (!p.sectors.includes(sector)) return sum;
    return sum + p.stakePerSectorNanotons;
  }, 0);
}

function createSeedHistory(): BallHistoryItem[] {
  return [
    {
      id: 'bh-1',
      roundId: 'hist-ball-1',
      selfSectors: [3, 5],
      selfStakeNanotons: demoTonLiteralToNanotons('2'),
      winningSector: 3,
      jackpotInNanotons: demoTonLiteralToNanotons('14.40'),
      newBetsNanotons: demoTonLiteralToNanotons('8'),
      feeNanotons: demoTonLiteralToNanotons('0.32'),
      prizeNanotons: demoTonLiteralToNanotons('22.08'),
      jackpotOutNanotons: 0,
      payoutNanotons: demoTonLiteralToNanotons('7.36'),
      netNanotons: demoTonLiteralToNanotons('5.36'),
      outcome: 'win',
      playersCount: 4,
      commitHash: shortHash('hist-ball-1'),
      secretSeed: 's_ball1',
      createdAt: '2026-12-15T19:10:00.000Z',
      timeLabel: 'Вчера, 22:10',
    },
    {
      id: 'bh-2',
      roundId: 'hist-ball-2',
      selfSectors: [1],
      selfStakeNanotons: demoTonLiteralToNanotons('1'),
      winningSector: 4,
      jackpotInNanotons: demoTonLiteralToNanotons('9.60'),
      newBetsNanotons: demoTonLiteralToNanotons('5'),
      feeNanotons: demoTonLiteralToNanotons('0.20'),
      prizeNanotons: demoTonLiteralToNanotons('14.40'),
      jackpotOutNanotons: demoTonLiteralToNanotons('14.40'),
      payoutNanotons: 0,
      netNanotons: -demoTonLiteralToNanotons('1'),
      outcome: 'carry',
      playersCount: 3,
      commitHash: shortHash('hist-ball-2'),
      secretSeed: 's_ball2',
      createdAt: '2026-12-15T16:40:00.000Z',
      timeLabel: 'Вчера, 19:40',
    },
  ];
}

let roundSeq = 0;
let historySeq = 10;

let state: DemoBallState = {
  /** Стартовый jackpot как после «пустых» раундов из примера ТЗ. */
  jackpotNanotons: demoTonLiteralToNanotons('14.40'),
  currentRound: null,
  history: createSeedHistory(),
};

function setState(next: DemoBallState) {
  state = next;
  emit();
  scheduleDemoPersist();
}

export interface DemoBallPersistBlob {
  state: DemoBallState;
  roundSeq: number;
  historySeq: number;
  pendingSecrets: Array<[string, { secret: string; winningSector: BallSector }]>;
}

export function getDemoBallPersistBlob(): DemoBallPersistBlob {
  return {
    state,
    roundSeq,
    historySeq,
    pendingSecrets: [...pendingSecrets.entries()],
  };
}

export function hydrateDemoBallPersistBlob(blob: DemoBallPersistBlob) {
  if (!blob?.state || !Array.isArray(blob.state.history)) return;
  if (!Number.isInteger(blob.state.jackpotNanotons) || blob.state.jackpotNanotons < 0) return;
  state = {
    jackpotNanotons: blob.state.jackpotNanotons,
    currentRound: blob.state.currentRound ?? null,
    history: blob.state.history,
  };
  if (Number.isInteger(blob.roundSeq) && blob.roundSeq >= 0) roundSeq = blob.roundSeq;
  if (Number.isInteger(blob.historySeq) && blob.historySeq >= 0) historySeq = blob.historySeq;
  pendingSecrets.clear();
  if (Array.isArray(blob.pendingSecrets)) {
    for (const entry of blob.pendingSecrets) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !entry[1]) continue;
      if (typeof entry[1].secret !== 'string' || !BALL_SECTORS.includes(entry[1].winningSector)) {
        continue;
      }
      pendingSecrets.set(entry[0], {
        secret: entry[1].secret,
        winningSector: entry[1].winningSector,
      });
    }
  }
  emit();
}

function nextRoundId(): string {
  roundSeq += 1;
  return `ball_${Date.now().toString(36)}_${roundSeq}`;
}

export function getDemoBallSnapshot(): DemoBallState {
  return state;
}

export function subscribeDemoBall(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDemoBall(): DemoBallState {
  return useSyncExternalStore(
    subscribeDemoBall,
    getDemoBallSnapshot,
    getDemoBallSnapshot,
  );
}

export function getCurrentBallRound(
  snapshot: DemoBallState = state,
): BallRound | null {
  return snapshot.currentRound;
}

export function getSelfBallPlayer(round: BallRound): BallPlayerStake | null {
  return round.players.find((p) => p.isSelf) ?? null;
}

/** Сумма ставок по секторам для UI сбора. */
export function getBallSectorTotals(
  round: BallRound,
): Record<BallSector, number> {
  const totals = {} as Record<BallSector, number>;
  for (const s of BALL_SECTORS) {
    totals[s] = stakesOnSector(round.players, s);
  }
  return totals;
}

/**
 * Открыть / обеспечить OPEN-раунд. Commit публикуется сразу; сектор в pending до reveal.
 */
export function demoEnsureOpenBallRound(): BallRound {
  const current = state.currentRound;
  if (
    current &&
    (current.status === 'open' ||
      current.status === 'locked' ||
      current.status === 'running' ||
      current.status === 'settling')
  ) {
    return current;
  }

  const roundId = nextRoundId();
  const secret = makeSecret();
  const nonce = makeNonce();
  const winningSector = pickWinningSector(secret, nonce);
  pendingSecrets.set(roundId, { secret, winningSector });

  const round: BallRound = {
    id: roundId,
    status: 'open',
    players: [],
    fairness: {
      commitHash: fullCommitHash(secret, nonce, BALL_RULES_VERSION),
      roundNonce: nonce,
      rulesVersion: BALL_RULES_VERSION,
      secretSeed: null,
      winningSector: null,
    },
    jackpotInNanotons: state.jackpotNanotons,
    newBetsNanotons: 0,
    jackpotOutNanotons: null,
    feeNanotons: null,
    prizeNanotons: null,
    settledAt: null,
    createdAt: new Date().toISOString(),
  };

  setState({ ...state, currentRound: round });
  return round;
}

/**
 * Ставка: мультивыбор секторов + stake на каждый.
 * Зеркало POST /v1/games/ball/rounds/{id}/stakes.
 */
export function demoPlaceBallStake(
  sectors: BallSector[],
  stakePerSectorNanotons: number,
): DemoBallResult<BallRound> {
  const round = demoEnsureOpenBallRound();
  if (round.status !== 'open') {
    return { ok: false, error: 'ROUND_CLOSED' };
  }
  if (getSelfBallPlayer(round)) {
    return { ok: false, error: 'ALREADY_JOINED' };
  }

  const unique = [...new Set(sectors)].filter((s) =>
    BALL_SECTORS.includes(s),
  ) as BallSector[];
  if (unique.length === 0) {
    return { ok: false, error: 'NO_SECTORS' };
  }
  if (
    !Number.isInteger(stakePerSectorNanotons) ||
    stakePerSectorNanotons < MIN_BALL_STAKE_PER_SECTOR_NANOTONS
  ) {
    return { ok: false, error: 'BELOW_MINIMUM' };
  }

  const totalStakeNanotons = stakePerSectorNanotons * unique.length;
  if (getDemoWalletSnapshot().availableNanotons < totalStakeNanotons) {
    return { ok: false, error: 'INSUFFICIENT_FUNDS' };
  }

  const locked = demoLockFunds(totalStakeNanotons, 'Ставка · Игра с шаром');
  if (!locked) return { ok: false, error: 'INSUFFICIENT_FUNDS' };

  const self: BallPlayerStake = {
    id: DEMO_BALL_SELF_ID,
    displayName: DEMO_BALL_SELF_NAME,
    isSelf: true,
    sectors: unique.sort((a, b) => a - b),
    stakePerSectorNanotons,
    totalStakeNanotons,
    payoutNanotons: null,
  };

  const players = [...round.players, self];
  const updated: BallRound = {
    ...round,
    players,
    newBetsNanotons: sumNewBets(players),
  };
  setState({ ...state, currentRound: updated });
  return { ok: true, data: updated };
}

/** Демо-боты добирают состав (ставки без кошелька ботов). */
export function demoFillBallBots(): DemoBallResult<BallRound> {
  const round = state.currentRound;
  if (!round || round.status !== 'open') {
    return { ok: false, error: 'INVALID_STATE' };
  }

  const need = Math.max(0, BALL_MIN_PLAYERS - round.players.length);
  if (need === 0) return { ok: true, data: round };

  const used = new Set(round.players.map((p) => p.id));
  const picks = DEMO_BOTS.filter((b) => !used.has(b.id)).slice(0, Math.max(need, 2));
  if (picks.length === 0) return { ok: false, error: 'INVALID_STATE' };

  const selfStake =
    getSelfBallPlayer(round)?.stakePerSectorNanotons ?? NANOTONS_PER_TON;

  const newPlayers: BallPlayerStake[] = picks.map((bot, index) => {
    let h = 0;
    const key = `${round.id}:${bot.id}`;
    for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) >>> 0;
    const count = 1 + (h % 3);
    const sectors: BallSector[] = [];
    for (let i = 0; i < count; i += 1) {
      const s = (((h >> (i * 3)) % 6) + 1) as BallSector;
      if (!sectors.includes(s)) sectors.push(s);
    }
    if (sectors.length === 0) sectors.push(1);
    // Иногда боты специально не покрывают все сектора — jackpot carry возможен.
    const stakePer = Math.max(
      MIN_BALL_STAKE_PER_SECTOR_NANOTONS,
      selfStake + ((index % 2) - 0) * NANOTONS_PER_TON,
    );
    return {
      id: bot.id,
      displayName: bot.displayName,
      isSelf: false,
      sectors: sectors.sort((a, b) => a - b),
      stakePerSectorNanotons: stakePer,
      totalStakeNanotons: stakePer * sectors.length,
      payoutNanotons: null,
    };
  });

  const players = [...round.players, ...newPlayers];
  const updated: BallRound = {
    ...round,
    players,
    newBetsNanotons: sumNewBets(players),
  };
  setState({ ...state, currentRound: updated });
  return { ok: true, data: updated };
}

/** OPEN → LOCKED. Исход уже зафиксирован в pendingSecrets (commit раньше). */
export function demoLockBallRound(): DemoBallResult<BallRound> {
  const round = state.currentRound;
  if (!round || round.status !== 'open') {
    return { ok: false, error: 'INVALID_STATE' };
  }
  if (round.players.length < BALL_MIN_PLAYERS) {
    return { ok: false, error: 'INVALID_STATE' };
  }
  if (!getSelfBallPlayer(round)) {
    return { ok: false, error: 'INVALID_STATE' };
  }

  const updated: BallRound = { ...round, status: 'locked' };
  setState({ ...state, currentRound: updated });
  return { ok: true, data: updated };
}

/** LOCKED → RUNNING (анимация вращения). */
export function demoStartBallSpinning(): DemoBallResult<BallRound> {
  const round = state.currentRound;
  if (!round || round.status !== 'locked') {
    return { ok: false, error: 'INVALID_STATE' };
  }
  const updated: BallRound = { ...round, status: 'running' };
  setState({ ...state, currentRound: updated });
  return { ok: true, data: updated };
}

/** Peek исхода для анимации (до reveal в fairness). */
export function demoPeekBallWinningSector(roundId?: string): BallSector | null {
  const id = roundId ?? state.currentRound?.id;
  if (!id) return null;
  return pendingSecrets.get(id)?.winningSector ?? null;
}

/**
 * Settle после анимации.
 * W > 0 → выплаты, J_t = 0; W = 0 → J_t = P_t, выплат нет.
 */
export function demoSettleBallRound(): DemoBallResult<{
  round: BallRound;
  historyItem: BallHistoryItem | null;
}> {
  const round = state.currentRound;
  if (!round) return { ok: false, error: 'NOT_FOUND' };

  if (round.status === 'settled') {
    const historyItem =
      state.history.find((h) => h.roundId === round.id) ?? null;
    return { ok: true, data: { round, historyItem } };
  }

  if (round.status !== 'running' && round.status !== 'settling') {
    return { ok: false, error: 'INVALID_STATE' };
  }

  const pending = pendingSecrets.get(round.id);
  if (!pending) return { ok: false, error: 'INVALID_STATE' };

  const winningSector = pending.winningSector;
  const pool = computeBallPool(round.jackpotInNanotons, round.newBetsNanotons);

  const winnerShares = round.players
    .filter((p) => p.sectors.includes(winningSector))
    .map((p) => ({
      playerId: p.id,
      stakeOnWinningSectorNanotons: p.stakePerSectorNanotons,
    }));

  const W = winnerShares.reduce(
    (s, w) => s + w.stakeOnWinningSectorNanotons,
    0,
  );

  let payoutById = new Map<string, number>();
  let jackpotOut = pool.prizeNanotons;

  if (W > 0) {
    const shares = distributeBallPayouts(pool.prizeNanotons, winnerShares);
    payoutById = new Map(shares.map((s) => [s.playerId, s.payoutNanotons]));
    jackpotOut = 0;
  }

  const self = getSelfBallPlayer(round);
  let selfPayout = 0;
  let outcome: BallHistoryItem['outcome'] = 'carry';

  if (self) {
    selfPayout = payoutById.get(self.id) ?? 0;
    const settle = demoSettleStake(
      self.totalStakeNanotons,
      selfPayout,
      selfPayout > 0
        ? 'Выплата · Игра с шаром'
        : W === 0
          ? 'Без угаданных · джекпот перенесён'
          : 'Проигрыш · Игра с шаром',
    );
    if (!settle.ok) return { ok: false, error: 'INVALID_STATE' };
    if (selfPayout > 0) outcome = 'win';
    else if (W === 0) outcome = 'carry';
    else outcome = 'loss';
  }

  const players: BallPlayerStake[] = round.players.map((p) => ({
    ...p,
    payoutNanotons: payoutById.get(p.id) ?? 0,
  }));

  const createdAt = new Date().toISOString();
  const updated: BallRound = {
    ...round,
    status: 'settled',
    players,
    feeNanotons: pool.feeNanotons,
    prizeNanotons: pool.prizeNanotons,
    jackpotOutNanotons: jackpotOut,
    settledAt: createdAt,
    fairness: {
      ...round.fairness,
      secretSeed: pending.secret,
      winningSector,
    },
  };

  let historyItem: BallHistoryItem | null = null;
  if (self) {
    historyItem = {
      id: `bh-${++historySeq}`,
      roundId: round.id,
      selfSectors: self.sectors,
      selfStakeNanotons: self.totalStakeNanotons,
      winningSector,
      jackpotInNanotons: round.jackpotInNanotons,
      newBetsNanotons: round.newBetsNanotons,
      feeNanotons: pool.feeNanotons,
      prizeNanotons: pool.prizeNanotons,
      jackpotOutNanotons: jackpotOut,
      payoutNanotons: selfPayout,
      netNanotons: selfPayout - self.totalStakeNanotons,
      outcome,
      playersCount: round.players.length,
      commitHash: round.fairness.commitHash,
      secretSeed: pending.secret,
      createdAt,
      timeLabel: 'Только что',
    };
  }

  setState({
    ...state,
    jackpotNanotons: jackpotOut,
    currentRound: updated,
    history: historyItem ? [historyItem, ...state.history] : state.history,
  });
  pendingSecrets.delete(round.id);

  if (historyItem) {
    notifyBallSettlement(historyItem);
  }

  return { ok: true, data: { round: updated, historyItem } };
}

function notifyBallSettlement(item: BallHistoryItem) {
  const sectors = item.selfSectors.join(', ');
  if (item.outcome === 'win') {
    pushDemoNotification({
      id: `n-ball-${item.roundId}`,
      kind: 'game',
      title: 'Победа в Игре с шаром',
      preview: `Сектор ${item.winningSector} · выплата ${formatTonLabel(item.payoutNanotons)}`,
      body: `Выпал сектор ${item.winningSector}. Ваши сектора: ${sectors}. Ставка ${formatTonLabel(item.selfStakeNanotons)}. Призовой фонд после комиссии 4% с новых ставок: ${formatTonLabel(item.prizeNanotons)}. На баланс зачислено ${formatTonLabel(item.payoutNanotons)}. Перенесённый джекпот повторно комиссией не облагается.`,
      deepLink: { type: 'game', game: 'ball' },
      metaLabel: formatTonLabel(item.netNanotons, { withSign: true }),
    });
    return;
  }
  if (item.outcome === 'refund') {
    pushDemoNotification({
      id: `n-ball-${item.roundId}`,
      kind: 'game',
      title: 'Игра с шаром: возврат ставки',
      preview: `${formatTonLabel(item.payoutNanotons)} возвращены`,
      body: 'Раунд отменён до вращения. Новые ставки возвращены без комиссии, джекпот сохранён.',
      deepLink: { type: 'game', game: 'ball' },
      metaLabel: 'Возврат',
    });
    return;
  }
  if (item.outcome === 'carry') {
    pushDemoNotification({
      id: `n-ball-${item.roundId}`,
      kind: 'game',
      title: 'Джекпот перенесён',
      preview: `Сектор ${item.winningSector} · никто не угадал · банк растёт`,
      body: `В раунде «Игры с шаром» выпал сектор ${item.winningSector} без ставок на него. Выплат нет: призовой фонд после комиссии с новых ставок перенесён в банк джекпота. Ваша ставка ${formatTonLabel(item.selfStakeNanotons)} списана. Комиссия 4% на переносимый джекпот повторно не начисляется.`,
      deepLink: { type: 'game', game: 'ball' },
      metaLabel: 'Джекпот',
    });
    return;
  }
  pushDemoNotification({
    id: `n-ball-${item.roundId}`,
    kind: 'game',
    title: 'Раунд Игры с шаром завершён',
    preview: `Сектор ${item.winningSector} · ставка не сыграла`,
    body: `Выпал сектор ${item.winningSector}. Ваши сектора: ${sectors}. Ставка ${formatTonLabel(item.selfStakeNanotons)} не попала на выпавший сектор. Выплата 0 TON.`,
    deepLink: { type: 'game', game: 'ball' },
    metaLabel: formatTonLabel(item.netNanotons, { withSign: true }),
  });
}

/**
 * После reload: добить locked/running, если исход сохранился; иначе вернуть ставку.
 */
export function recoverDemoBallAfterHydrate() {
  const round = state.currentRound;
  if (!round) return;
  if (round.status !== 'locked' && round.status !== 'running' && round.status !== 'settling') {
    return;
  }

  const self = getSelfBallPlayer(round);
  if (!pendingSecrets.has(round.id)) {
    if (self && getDemoWalletSnapshot().lockedNanotons >= self.totalStakeNanotons) {
      demoUnlockFunds(self.totalStakeNanotons, 'Возврат · Игра с шаром');
    }
    pendingSecrets.delete(round.id);
    setState({ ...state, currentRound: null });
    return;
  }

  if (round.status === 'locked') {
    const started = demoStartBallSpinning();
    if (!started.ok) return;
  }
  const settled = demoSettleBallRound();
  if (
    !settled.ok &&
    self &&
    getDemoWalletSnapshot().lockedNanotons >= self.totalStakeNanotons
  ) {
    demoUnlockFunds(self.totalStakeNanotons, 'Возврат · Игра с шаром');
    pendingSecrets.delete(round.id);
    setState({ ...state, currentRound: null });
  }
}

/** Отмена до LOCKED: возврат только новых ставок self; jackpot J_{t-1} сохраняется. */
export function demoCancelBallStake(): DemoBallResult<BallRound> {
  const round = state.currentRound;
  if (!round || round.status !== 'open') {
    return { ok: false, error: 'INVALID_STATE' };
  }
  const self = getSelfBallPlayer(round);
  if (!self) return { ok: false, error: 'INVALID_STATE' };

  const unlocked = demoUnlockFunds(
    self.totalStakeNanotons,
    'Возврат · Игра с шаром',
  );
  if (!unlocked) return { ok: false, error: 'INVALID_STATE' };

  const players = round.players.filter((p) => !p.isSelf);
  const updated: BallRound = {
    ...round,
    players,
    newBetsNanotons: sumNewBets(players),
  };
  setState({ ...state, currentRound: updated });
  pushDemoNotification({
    id: `n-ball-refund-${round.id}`,
    kind: 'game',
    title: 'Ставка в Игре с шаром возвращена',
    preview: `${formatTonLabel(self.totalStakeNanotons)} вернулись на доступный баланс`,
    body: `Раунд ещё не был зафиксирован. Ставка ${formatTonLabel(self.totalStakeNanotons)} снята с резерва без комиссии. Накопительный джекпот сохранён.`,
    deepLink: { type: 'game', game: 'ball' },
    metaLabel: formatTonLabel(self.totalStakeNanotons, { withSign: true }),
  });
  return { ok: true, data: updated };
}

export function demoClearSettledBallRound() {
  const round = state.currentRound;
  if (round && round.status === 'settled') {
    setState({ ...state, currentRound: null });
  }
}

/**
 * Добить активный раунд при размонтировании UI (уход с вкладки mid-spin).
 * locked → RUNNING → settle; open со ставкой не трогаем (можно resume).
 */
export function demoSettleActiveBallIfNeeded(): DemoBallResult<{
  round: BallRound;
  historyItem: BallHistoryItem | null;
}> | null {
  const round = getCurrentBallRound();
  if (!round) return null;
  if (round.status === 'locked') {
    const started = demoStartBallSpinning();
    if (!started.ok) return null;
    return demoSettleBallRound();
  }
  if (round.status === 'running' || round.status === 'settling') {
    return demoSettleBallRound();
  }
  return null;
}

export function getBallFairness(roundId: string): BallFairness | null {
  const round = state.currentRound;
  if (round && round.id === roundId) return round.fairness;
  const hist = state.history.find((h) => h.roundId === roundId);
  if (!hist) return null;
  return {
    commitHash: hist.commitHash,
    roundNonce: hist.roundId,
    rulesVersion: BALL_RULES_VERSION,
    secretSeed: hist.secretSeed,
    winningSector: hist.winningSector,
  };
}

export function resetDemoBall() {
  pendingSecrets.clear();
  roundSeq = 0;
  historySeq = 10;
  state = {
    jackpotNanotons: demoTonLiteralToNanotons('14.40'),
    currentRound: null,
    history: createSeedHistory(),
  };
  emit();
  scheduleDemoPersist();
}
