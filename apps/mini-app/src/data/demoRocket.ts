/**
 * Демо-store Ракеты (frontend-first): раунды, ставка, cashout, settle 4%, commit-reveal.
 * Контрактные формы под будущие:
 *   GET  /v1/games/rocket/rounds/current
 *   POST /v1/games/rocket/rounds/{id}/stakes
 *   POST /v1/games/rocket/rounds/{id}/cashout
 *   GET  /v1/rounds/{id}/fairness
 */

import { useSyncExternalStore } from 'react';
import {
  cashoutWeight,
  computeRocketPool,
  distributeRocketPayouts,
  formatMultiplierMilli,
  multiplierAtElapsedMs,
  type MultiplierMilli,
} from '../lib/rocketMath';
import { demoTonLiteralToNanotons, formatTonLabel, NANOTONS_PER_TON } from '../lib/nanotons';
import {
  demoLockFunds,
  demoSettleStake,
  demoUnlockFunds,
  getDemoWalletSnapshot,
} from './demoWallet';
import { scheduleDemoPersist } from './demoPersist';
import { pushDemoNotification } from './demoNotifications';

export const ROCKET_RULES_VERSION = 'Ракета, версия 1';
export const DEMO_ROCKET_SELF_ID = 'self';
export const DEMO_ROCKET_SELF_NAME = 'Игрок #1024';

/** Мин. участников для старта (демо; TBD в проде). */
export const ROCKET_MIN_PLAYERS = 3;

/** Мин. ставка в демо-UI: 1 TON. */
export const MIN_ROCKET_STAKE_NANOTONS = NANOTONS_PER_TON;

export const ROCKET_STAKE_PRESETS_TON = [1, 2, 5, 10] as const;

export type RocketRoundStatus =
  | 'open'
  | 'locked'
  | 'running'
  | 'settling'
  | 'settled'
  | 'cancelled';

export interface RocketFairness {
  commitHash: string;
  roundNonce: string;
  rulesVersion: string;
  /** Раскрывается после SETTLED. */
  secretSeed: string | null;
  /** Crash elapsed ms (reveal). */
  crashElapsedMs: number | null;
  crashMultiplierMilli: MultiplierMilli | null;
}

export interface RocketPlayer {
  id: string;
  displayName: string;
  stakeNanotons: number;
  isSelf: boolean;
  /** milli на момент cashout; null = не зафиксировался. */
  cashoutMultiplierMilli: MultiplierMilli | null;
  cashoutAtElapsedMs: number | null;
  /** Итоговая выплата после settle (null до settle). */
  payoutNanotons: number | null;
}

export interface RocketRound {
  id: string;
  status: RocketRoundStatus;
  players: RocketPlayer[];
  fairness: RocketFairness;
  /** Банк B = Σ stakes. */
  bankNanotons: number;
  /** Момент старта RUNNING (Date.now). */
  runningStartedAtMs: number | null;
  /** Серверный elapsed на момент снимка. */
  elapsedMs?: number | null;
  multiplierMilli?: MultiplierMilli | null;
  serverTimestampMs?: number | null;
  /** Демо-длительность до краша (скрыта до reveal; для тика храним отдельно). */
  settledAt: string | null;
  createdAt: string;
}

export interface RocketHistoryItem {
  id: string;
  roundId: string;
  selfStakeNanotons: number;
  bankNanotons: number;
  feeNanotons: number;
  prizeNanotons: number;
  crashMultiplierMilli: MultiplierMilli | null;
  /** Была ли фиксация до краша. */
  cashedOut: boolean;
  cashoutMultiplierMilli: MultiplierMilli | null;
  payoutNanotons: number;
  netNanotons: number;
  outcome: 'win' | 'loss' | 'refund';
  playersCount: number;
  cashoutsCount: number;
  commitHash: string;
  secretSeed: string | null;
  crashElapsedMs: number | null;
  createdAt: string;
  timeLabel: string;
}

export type DemoRocketErrorCode =
  | 'INSUFFICIENT_FUNDS'
  | 'NOT_FOUND'
  | 'INVALID_STATE'
  | 'BELOW_MINIMUM'
  | 'ALREADY_JOINED'
  | 'ROUND_CLOSED'
  | 'ALREADY_CASHOUT'
  | 'CRASHED';

export type DemoRocketResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: DemoRocketErrorCode };

const DEMO_BOTS = [
  { id: 'bot-neonfox', displayName: 'NeonFox' },
  { id: 'bot-cryptok', displayName: 'CryptoFox' },
  { id: 'bot-astro', displayName: 'Astro#4471' },
  { id: 'bot-violet', displayName: 'VioletPulse' },
  { id: 'bot-toncat', displayName: 'TONcat' },
  { id: 'bot-luna', displayName: 'LunaTON' },
] as const;

type Listener = () => void;

const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((listener) => listener());
}

interface DemoRocketState {
  /** Текущий открытый / активный раунд. */
  currentRound: RocketRound | null;
  history: RocketHistoryItem[];
}

/** Секреты и crash time до reveal (не в публичном снимке). */
const pendingSecrets = new Map<
  string,
  { secret: string; crashElapsedMs: number }
>();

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

function makeNonce(): string {
  return `n_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}

function makeSecret(): string {
  return `s_${Math.floor(Math.random() * 1e12).toString(36)}`;
}

/** Crash через 2.2–7.5 с полёта → m ≈ ×1.99…×4.37. */
function pickCrashElapsedMs(): number {
  return 2200 + Math.floor(Math.random() * 5300);
}

function bankOf(players: RocketPlayer[]): number {
  return players.reduce((s, p) => s + p.stakeNanotons, 0);
}

function createSeedHistory(): RocketHistoryItem[] {
  return [
    {
      id: 'rh-1',
      roundId: 'hist-rocket-1',
      selfStakeNanotons: demoTonLiteralToNanotons('1'),
      bankNanotons: demoTonLiteralToNanotons('4'),
      feeNanotons: demoTonLiteralToNanotons('0.16'),
      prizeNanotons: demoTonLiteralToNanotons('3.84'),
      crashMultiplierMilli: 3200,
      cashedOut: true,
      cashoutMultiplierMilli: 2000,
      payoutNanotons: demoTonLiteralToNanotons('1.182'),
      netNanotons: demoTonLiteralToNanotons('0.182'),
      outcome: 'win',
      playersCount: 4,
      cashoutsCount: 3,
      commitHash: shortHash('hist-rocket-1'),
      secretSeed: 's_rocket1',
      crashElapsedMs: 4888,
      createdAt: '2026-12-15T18:20:00.000Z',
      timeLabel: 'Вчера, 21:20',
    },
    {
      id: 'rh-2',
      roundId: 'hist-rocket-2',
      selfStakeNanotons: demoTonLiteralToNanotons('2'),
      bankNanotons: demoTonLiteralToNanotons('6'),
      feeNanotons: demoTonLiteralToNanotons('0.24'),
      prizeNanotons: demoTonLiteralToNanotons('5.76'),
      crashMultiplierMilli: 1450,
      cashedOut: false,
      cashoutMultiplierMilli: null,
      payoutNanotons: 0,
      netNanotons: -demoTonLiteralToNanotons('2'),
      outcome: 'loss',
      playersCount: 3,
      cashoutsCount: 2,
      commitHash: shortHash('hist-rocket-2'),
      secretSeed: 's_rocket2',
      crashElapsedMs: 1000,
      createdAt: '2026-12-15T12:05:00.000Z',
      timeLabel: 'Вчера, 15:05',
    },
  ];
}

let roundSeq = 0;
let historySeq = 10;

let state: DemoRocketState = {
  currentRound: null,
  history: createSeedHistory(),
};

function setState(next: DemoRocketState) {
  state = next;
  emit();
  scheduleDemoPersist();
}

export interface DemoRocketPersistBlob {
  state: DemoRocketState;
  roundSeq: number;
  historySeq: number;
  pendingSecrets: Array<[string, { secret: string; crashElapsedMs: number }]>;
}

export function getDemoRocketPersistBlob(): DemoRocketPersistBlob {
  return {
    state,
    roundSeq,
    historySeq,
    pendingSecrets: [...pendingSecrets.entries()],
  };
}

export function hydrateDemoRocketPersistBlob(blob: DemoRocketPersistBlob) {
  if (!blob?.state || !Array.isArray(blob.state.history)) return;
  state = {
    currentRound: blob.state.currentRound ?? null,
    history: blob.state.history,
  };
  if (Number.isInteger(blob.roundSeq) && blob.roundSeq >= 0) roundSeq = blob.roundSeq;
  if (Number.isInteger(blob.historySeq) && blob.historySeq >= 0) historySeq = blob.historySeq;
  pendingSecrets.clear();
  if (Array.isArray(blob.pendingSecrets)) {
    for (const entry of blob.pendingSecrets) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !entry[1]) continue;
      if (typeof entry[1].secret !== 'string' || !Number.isInteger(entry[1].crashElapsedMs)) continue;
      pendingSecrets.set(entry[0], {
        secret: entry[1].secret,
        crashElapsedMs: entry[1].crashElapsedMs,
      });
    }
  }
  emit();
}

function nextRoundId(): string {
  roundSeq += 1;
  return `rocket_${Date.now().toString(36)}_${roundSeq}`;
}

export function getDemoRocketSnapshot(): DemoRocketState {
  return state;
}

export function subscribeDemoRocket(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useDemoRocket(): DemoRocketState {
  return useSyncExternalStore(
    subscribeDemoRocket,
    getDemoRocketSnapshot,
    getDemoRocketSnapshot,
  );
}

export function getCurrentRocketRound(
  snapshot: DemoRocketState = state,
): RocketRound | null {
  return snapshot.currentRound;
}

export function getSelfRocketPlayer(round: RocketRound): RocketPlayer | null {
  return round.players.find((p) => p.isSelf) ?? null;
}

/** Сумма весов чужих уже сделанных cashout. */
export function getOtherCashoutWeightsSum(
  round: RocketRound,
  selfId: string = DEMO_ROCKET_SELF_ID,
): number {
  return round.players.reduce((sum, p) => {
    if (p.id === selfId) return sum;
    if (p.cashoutMultiplierMilli === null) return sum;
    return sum + cashoutWeight(p.stakeNanotons, p.cashoutMultiplierMilli);
  }, 0);
}

/**
 * Создать / обеспечить открытый раунд в лобби.
 * Зеркало GET /v1/games/rocket/rounds/current (lazy open).
 */
export function demoEnsureOpenRocketRound(): RocketRound {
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
  const crashElapsedMs = pickCrashElapsedMs();
  pendingSecrets.set(roundId, { secret, crashElapsedMs });

  const round: RocketRound = {
    id: roundId,
    status: 'open',
    players: [],
    fairness: {
      commitHash: fullCommitHash(secret, nonce, ROCKET_RULES_VERSION),
      roundNonce: nonce,
      rulesVersion: ROCKET_RULES_VERSION,
      secretSeed: null,
      crashElapsedMs: null,
      crashMultiplierMilli: null,
    },
    bankNanotons: 0,
    runningStartedAtMs: null,
    settledAt: null,
    createdAt: new Date().toISOString(),
  };

  setState({ ...state, currentRound: round });
  return round;
}

/**
 * Ставка в открытый раунд: available → locked.
 * Зеркало POST /v1/games/rocket/rounds/{id}/stakes.
 */
export function demoPlaceRocketStake(
  stakeNanotons: number,
): DemoRocketResult<RocketRound> {
  const round = demoEnsureOpenRocketRound();
  if (round.status !== 'open') {
    return { ok: false, error: 'ROUND_CLOSED' };
  }
  if (getSelfRocketPlayer(round)) {
    return { ok: false, error: 'ALREADY_JOINED' };
  }
  if (!Number.isInteger(stakeNanotons) || stakeNanotons < MIN_ROCKET_STAKE_NANOTONS) {
    return { ok: false, error: 'BELOW_MINIMUM' };
  }
  if (getDemoWalletSnapshot().availableNanotons < stakeNanotons) {
    return { ok: false, error: 'INSUFFICIENT_FUNDS' };
  }

  const locked = demoLockFunds(stakeNanotons, 'Ставка · Ракета');
  if (!locked) return { ok: false, error: 'INSUFFICIENT_FUNDS' };

  const self: RocketPlayer = {
    id: DEMO_ROCKET_SELF_ID,
    displayName: DEMO_ROCKET_SELF_NAME,
    stakeNanotons,
    isSelf: true,
    cashoutMultiplierMilli: null,
    cashoutAtElapsedMs: null,
    payoutNanotons: null,
  };

  const players = [...round.players, self];
  const updated: RocketRound = {
    ...round,
    players,
    bankNanotons: bankOf(players),
  };
  setState({ ...state, currentRound: updated });
  return { ok: true, data: updated };
}

/**
 * Демо-боты добирают состав до MIN_PLAYERS (ставки без реального кошелька ботов).
 */
export function demoFillRocketBots(): DemoRocketResult<RocketRound> {
  const round = state.currentRound;
  if (!round || round.status !== 'open') {
    return { ok: false, error: 'INVALID_STATE' };
  }

  const need = Math.max(0, ROCKET_MIN_PLAYERS - round.players.length);
  if (need === 0) return { ok: true, data: round };

  const used = new Set(round.players.map((p) => p.id));
  const availableBots = DEMO_BOTS.filter((b) => !used.has(b.id));
  const picks = availableBots.slice(0, need);
  if (picks.length < need) {
    return { ok: false, error: 'INVALID_STATE' };
  }

  const selfStake =
    getSelfRocketPlayer(round)?.stakeNanotons ?? NANOTONS_PER_TON;

  const newPlayers: RocketPlayer[] = picks.map((bot, index) => {
    const deltaTons = ([0, 0, 1, -1, 2] as const)[index % 5];
    const stake = Math.max(
      MIN_ROCKET_STAKE_NANOTONS,
      selfStake + deltaTons * NANOTONS_PER_TON,
    );
    return {
      id: bot.id,
      displayName: bot.displayName,
      stakeNanotons: stake,
      isSelf: false,
      cashoutMultiplierMilli: null,
      cashoutAtElapsedMs: null,
      payoutNanotons: null,
    };
  });

  const players = [...round.players, ...newPlayers];
  const updated: RocketRound = {
    ...round,
    players,
    bankNanotons: bankOf(players),
  };
  setState({ ...state, currentRound: updated });
  return { ok: true, data: updated };
}

/** OPEN → LOCKED при достаточном составе. */
export function demoLockRocketRound(): DemoRocketResult<RocketRound> {
  const round = state.currentRound;
  if (!round || round.status !== 'open') {
    return { ok: false, error: 'INVALID_STATE' };
  }
  if (round.players.length < ROCKET_MIN_PLAYERS) {
    return { ok: false, error: 'INVALID_STATE' };
  }
  if (!getSelfRocketPlayer(round)) {
    return { ok: false, error: 'INVALID_STATE' };
  }

  const updated: RocketRound = { ...round, status: 'locked' };
  setState({ ...state, currentRound: updated });
  return { ok: true, data: updated };
}

/** LOCKED → RUNNING. */
export function demoStartRocketRunning(): DemoRocketResult<RocketRound> {
  const round = state.currentRound;
  if (!round || round.status !== 'locked') {
    return { ok: false, error: 'INVALID_STATE' };
  }
  const updated: RocketRound = {
    ...round,
    status: 'running',
    runningStartedAtMs: Date.now(),
  };
  setState({ ...state, currentRound: updated });
  return { ok: true, data: updated };
}

/**
 * Однократный cashout до краша.
 * Зеркало POST /v1/games/rocket/rounds/{id}/cashout (+ Idempotency-Key в проде).
 */
export function demoRocketCashout(
  elapsedMs?: number,
): DemoRocketResult<{ round: RocketRound; multiplierMilli: MultiplierMilli }> {
  const round = state.currentRound;
  if (!round || round.status !== 'running' || round.runningStartedAtMs === null) {
    return { ok: false, error: 'INVALID_STATE' };
  }

  const pending = pendingSecrets.get(round.id);
  if (!pending) return { ok: false, error: 'INVALID_STATE' };

  const elapsed =
    elapsedMs ?? Math.max(0, Date.now() - round.runningStartedAtMs);
  if (elapsed >= pending.crashElapsedMs) {
    return { ok: false, error: 'CRASHED' };
  }

  const self = getSelfRocketPlayer(round);
  if (!self) return { ok: false, error: 'INVALID_STATE' };
  if (self.cashoutMultiplierMilli !== null) {
    return { ok: false, error: 'ALREADY_CASHOUT' };
  }

  const multiplierMilli = multiplierAtElapsedMs(elapsed);
  const players = round.players.map((p) =>
    p.isSelf
      ? {
          ...p,
          cashoutMultiplierMilli: multiplierMilli,
          cashoutAtElapsedMs: elapsed,
        }
      : p,
  );

  const updated: RocketRound = { ...round, players };
  setState({ ...state, currentRound: updated });
  pushDemoNotification({
    id: `n-rocket-cashout-${round.id}`,
    kind: 'game',
    title: 'Фиксация в Ракете принята',
    preview: `Коэффициент веса ${formatMultiplierMilli(multiplierMilli)} · ждём расчёт банка`,
    body: 'Однократная фиксация принята до остановки ракеты. Итоговая выплата — доля призового фонда по весу среди всех успешных фиксаций. Новая ставка во время полёта недоступна.',
    deepLink: { type: 'game', game: 'rocket' },
    metaLabel: formatMultiplierMilli(multiplierMilli),
  });
  return { ok: true, data: { round: updated, multiplierMilli } };
}

/**
 * Демо-боты делают cashout в случайные моменты до краша (или пропускают).
 * Вызывать периодически во время RUNNING.
 */
export function demoMaybeBotCashouts(elapsedMs: number): void {
  const round = state.currentRound;
  if (!round || round.status !== 'running') return;
  const pending = pendingSecrets.get(round.id);
  if (!pending) return;
  if (elapsedMs >= pending.crashElapsedMs) return;

  let changed = false;
  const players = round.players.map((p) => {
    if (p.isSelf || p.cashoutMultiplierMilli !== null) return p;
    // Детерминированный порог от id + round: ~55% ботов фиксируются.
    let h = 0;
    const key = `${round.id}:${p.id}`;
    for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) >>> 0;
    const willCashout = h % 100 < 55;
    if (!willCashout) return p;
    const targetMs = 800 + (h % Math.max(1, pending.crashElapsedMs - 900));
    if (elapsedMs < targetMs) return p;
    changed = true;
    const milli = multiplierAtElapsedMs(targetMs);
    return {
      ...p,
      cashoutMultiplierMilli: milli,
      cashoutAtElapsedMs: targetMs,
    };
  });

  if (!changed) return;
  setState({
    ...state,
    currentRound: { ...round, players },
  });
}

/**
 * Краш + settle. Если никто не зафиксировался — полный возврат без комиссии.
 */
export function demoSettleRocketRound(): DemoRocketResult<{
  round: RocketRound;
  historyItem: RocketHistoryItem | null;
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

  const crashMilli = multiplierAtElapsedMs(pending.crashElapsedMs);
  const cashouts = round.players
    .filter((p) => p.cashoutMultiplierMilli !== null)
    .map((p) => ({
      playerId: p.id,
      stakeNanotons: p.stakeNanotons,
      multiplierMilli: p.cashoutMultiplierMilli as MultiplierMilli,
      weight: cashoutWeight(
        p.stakeNanotons,
        p.cashoutMultiplierMilli as MultiplierMilli,
      ),
    }));

  const self = getSelfRocketPlayer(round);
  const bankNanotons = round.bankNanotons;

  let feeNanotons = 0;
  let prizeNanotons = bankNanotons;
  let payoutById = new Map<string, number>();
  let outcome: RocketHistoryItem['outcome'] = 'refund';
  let selfPayout = 0;

  if (cashouts.length === 0) {
    // Полный возврат без комиссии.
    for (const p of round.players) {
      payoutById.set(p.id, p.stakeNanotons);
    }
    if (self) {
      const settle = demoSettleStake(
        self.stakeNanotons,
        self.stakeNanotons,
        'Возврат · Ракета (0 фиксаций)',
      );
      if (!settle.ok) return { ok: false, error: 'INVALID_STATE' };
      selfPayout = self.stakeNanotons;
      outcome = 'refund';
    }
  } else {
    const pool = computeRocketPool(bankNanotons);
    feeNanotons = pool.feeNanotons;
    prizeNanotons = pool.prizeNanotons;
    const shares = distributeRocketPayouts(prizeNanotons, cashouts);
    payoutById = new Map(shares.map((s) => [s.playerId, s.payoutNanotons]));

    if (self) {
      selfPayout = payoutById.get(self.id) ?? 0;
      const cashed = self.cashoutMultiplierMilli !== null;
      const settle = demoSettleStake(
        self.stakeNanotons,
        selfPayout,
        cashed && selfPayout > 0
          ? 'Выплата · Ракета'
          : 'Проигрыш · Ракета',
      );
      if (!settle.ok) return { ok: false, error: 'INVALID_STATE' };
      outcome = cashed && selfPayout > 0 ? 'win' : 'loss';
    }
  }

  const players: RocketPlayer[] = round.players.map((p) => ({
    ...p,
    payoutNanotons: payoutById.get(p.id) ?? 0,
  }));

  const createdAt = new Date().toISOString();
  const updated: RocketRound = {
    ...round,
    status: 'settled',
    players,
    settledAt: createdAt,
    fairness: {
      ...round.fairness,
      secretSeed: pending.secret,
      crashElapsedMs: pending.crashElapsedMs,
      crashMultiplierMilli: crashMilli,
    },
  };

  let historyItem: RocketHistoryItem | null = null;
  if (self) {
    historyItem = {
      id: `rh-${++historySeq}`,
      roundId: round.id,
      selfStakeNanotons: self.stakeNanotons,
      bankNanotons,
      feeNanotons,
      prizeNanotons: cashouts.length === 0 ? bankNanotons : prizeNanotons,
      crashMultiplierMilli: crashMilli,
      cashedOut: self.cashoutMultiplierMilli !== null,
      cashoutMultiplierMilli: self.cashoutMultiplierMilli,
      payoutNanotons: selfPayout,
      netNanotons: selfPayout - self.stakeNanotons,
      outcome,
      playersCount: round.players.length,
      cashoutsCount: cashouts.length,
      commitHash: round.fairness.commitHash,
      secretSeed: pending.secret,
      crashElapsedMs: pending.crashElapsedMs,
      createdAt,
      timeLabel: 'Только что',
    };
  }

  setState({
    ...state,
    currentRound: updated,
    history: historyItem ? [historyItem, ...state.history] : state.history,
  });
  pendingSecrets.delete(round.id);

  if (historyItem) {
    notifyRocketSettlement(historyItem);
  }

  return { ok: true, data: { round: updated, historyItem } };
}

function notifyRocketSettlement(item: RocketHistoryItem) {
  if (item.outcome === 'win') {
    pushDemoNotification({
      id: `n-rocket-${item.roundId}`,
      kind: 'game',
      title: 'Выплата по Ракете',
      preview: `Зачислено ${formatTonLabel(item.payoutNanotons)} · остановка ${formatMultiplierMilli(item.crashMultiplierMilli)}`,
      body: `Ракета остановилась на ${formatMultiplierMilli(item.crashMultiplierMilli)}. Ваш коэффициент веса ${item.cashoutMultiplierMilli !== null ? formatMultiplierMilli(item.cashoutMultiplierMilli) : '—'}. Доля призового фонда после комиссии 4%: ${formatTonLabel(item.payoutNanotons)}.`,
      deepLink: { type: 'game', game: 'rocket' },
      metaLabel: formatTonLabel(item.netNanotons, { withSign: true }),
    });
    return;
  }
  if (item.outcome === 'refund') {
    pushDemoNotification({
      id: `n-rocket-${item.roundId}`,
      kind: 'game',
      title: 'Ракета: полный возврат',
      preview: `${formatTonLabel(item.selfStakeNanotons)} возвращены · никто не зафиксировался`,
      body: 'Ни один участник не успел зафиксироваться до остановки. Раунд отменён, ставки возвращены без комиссии 4%.',
      deepLink: { type: 'game', game: 'rocket' },
      metaLabel: 'Возврат',
    });
    return;
  }
  pushDemoNotification({
    id: `n-rocket-${item.roundId}`,
    kind: 'game',
    title: 'Раунд Ракеты завершён',
    preview: `Остановка ${formatMultiplierMilli(item.crashMultiplierMilli)} · ставка не зафиксирована`,
    body: `Ракета остановилась на ${formatMultiplierMilli(item.crashMultiplierMilli)}. Фиксации не было или выплата не начислена. Ставка ${formatTonLabel(item.selfStakeNanotons)} списана.`,
    deepLink: { type: 'game', game: 'rocket' },
    metaLabel: formatTonLabel(item.netNanotons, { withSign: true }),
  });
}

/**
 * После reload: добить locked/running, если секрет сохранился; иначе вернуть ставку.
 */
export function recoverDemoRocketAfterHydrate() {
  const round = state.currentRound;
  if (!round) return;
  if (round.status !== 'locked' && round.status !== 'running' && round.status !== 'settling') {
    return;
  }

  const self = getSelfRocketPlayer(round);
  if (!pendingSecrets.has(round.id)) {
    if (self && getDemoWalletSnapshot().lockedNanotons >= self.stakeNanotons) {
      demoUnlockFunds(self.stakeNanotons, 'Возврат · Ракета');
    }
    pendingSecrets.delete(round.id);
    setState({ ...state, currentRound: null });
    return;
  }

  if (round.status === 'locked') {
    const started = demoStartRocketRunning();
    if (!started.ok) return;
  }
  const settled = demoSettleRocketRound();
  if (!settled.ok && self && getDemoWalletSnapshot().lockedNanotons >= self.stakeNanotons) {
    demoUnlockFunds(self.stakeNanotons, 'Возврат · Ракета');
    pendingSecrets.delete(round.id);
    setState({ ...state, currentRound: null });
  }
}

/**
 * Добить активный раунд при размонтировании UI (уход с вкладки mid-flight).
 * locked → кратко RUNNING → settle; 0 фиксаций → полный возврат без комиссии.
 */
export function demoSettleActiveRocketIfNeeded(): DemoRocketResult<{
  round: RocketRound;
  historyItem: RocketHistoryItem | null;
}> | null {
  const round = getCurrentRocketRound();
  if (!round) return null;
  if (round.status === 'locked') {
    const started = demoStartRocketRunning();
    if (!started.ok) return null;
    return demoSettleRocketRound();
  }
  if (round.status === 'running') {
    return demoSettleRocketRound();
  }
  return null;
}

/**
 * Tick во время RUNNING: бот-cashouts + авто-settle по крашу.
 * Возвращает historyItem, если раунд только что settled.
 */
export function demoRocketTick(nowMs: number = Date.now()): {
  round: RocketRound | null;
  justSettled: RocketHistoryItem | null;
  elapsedMs: number;
  multiplierMilli: MultiplierMilli;
  crashed: boolean;
} {
  const round = state.currentRound;
  if (
    !round ||
    round.status !== 'running' ||
    round.runningStartedAtMs === null
  ) {
    return {
      round,
      justSettled: null,
      elapsedMs: 0,
      multiplierMilli: 1000,
      crashed: false,
    };
  }

  const pending = pendingSecrets.get(round.id);
  const elapsedMs = Math.max(0, nowMs - round.runningStartedAtMs);

  if (pending && elapsedMs < pending.crashElapsedMs) {
    demoMaybeBotCashouts(elapsedMs);
    return {
      round: state.currentRound,
      justSettled: null,
      elapsedMs,
      multiplierMilli: multiplierAtElapsedMs(elapsedMs),
      crashed: false,
    };
  }

  // Краш
  const result = demoSettleRocketRound();
  return {
    round: state.currentRound,
    justSettled: result.ok ? result.data.historyItem : null,
    elapsedMs: pending?.crashElapsedMs ?? elapsedMs,
    multiplierMilli: pending
      ? multiplierAtElapsedMs(pending.crashElapsedMs)
      : multiplierAtElapsedMs(elapsedMs),
    crashed: true,
  };
}

/** Отмена до LOCKED: возврат своей ставки. */
export function demoCancelRocketStake(): DemoRocketResult<RocketRound> {
  const round = state.currentRound;
  if (!round || round.status !== 'open') {
    return { ok: false, error: 'INVALID_STATE' };
  }
  const self = getSelfRocketPlayer(round);
  if (!self) return { ok: false, error: 'INVALID_STATE' };

  const unlocked = demoUnlockFunds(self.stakeNanotons, 'Возврат · Ракета');
  if (!unlocked) return { ok: false, error: 'INVALID_STATE' };

  const players = round.players.filter((p) => !p.isSelf);
  const updated: RocketRound = {
    ...round,
    players,
    bankNanotons: bankOf(players),
  };
  setState({ ...state, currentRound: updated });
  pushDemoNotification({
    id: `n-rocket-refund-${round.id}`,
    kind: 'game',
    title: 'Ставка в Ракете возвращена',
    preview: `${formatTonLabel(self.stakeNanotons)} вернулись на доступный баланс`,
    body: `Раунд ещё не стартовал. Ставка ${formatTonLabel(self.stakeNanotons)} снята с резерва без комиссии.`,
    deepLink: { type: 'game', game: 'rocket' },
    metaLabel: formatTonLabel(self.stakeNanotons, { withSign: true }),
  });
  return { ok: true, data: updated };
}

/** Очистить settled раунд, чтобы лобби открыло новый. */
export function demoClearSettledRocketRound() {
  const round = state.currentRound;
  if (round && round.status === 'settled') {
    setState({ ...state, currentRound: null });
  }
}

export function getRocketFairness(roundId: string): RocketFairness | null {
  const round = state.currentRound;
  if (round && round.id === roundId) return round.fairness;
  const hist = state.history.find((h) => h.roundId === roundId);
  if (!hist) return null;
  return {
    commitHash: hist.commitHash,
    roundNonce: hist.roundId,
    rulesVersion: ROCKET_RULES_VERSION,
    secretSeed: hist.secretSeed,
    crashElapsedMs: hist.crashElapsedMs,
    crashMultiplierMilli: hist.crashMultiplierMilli,
  };
}

/** Демо-хелпер для UI-подсказок. */
export { formatMultiplierMilli };

export function resetDemoRocket() {
  pendingSecrets.clear();
  roundSeq = 0;
  historySeq = 10;
  state = {
    currentRound: null,
    history: createSeedHistory(),
  };
  emit();
  scheduleDemoPersist();
}
