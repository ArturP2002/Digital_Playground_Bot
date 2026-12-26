/**
 * Демо-store баланса TON и операций (frontend-first).
 * Все суммы — целочисленные nanotons. Реальный ledger / TON Connect подключатся поверх.
 *
 * Контрактные формы под будущие:
 *   POST /v1/wallet/deposits
 *   POST /v1/wallet/withdrawals
 *   GET  /v1/wallet/operations
 */

import { useSyncExternalStore } from 'react';
import {
  demoTonLiteralToNanotons,
  formatTonLabel,
  MIN_WALLET_AMOUNT_NANOTONS,
  NANOTONS_PER_TON,
} from '../lib/nanotons';
import { scheduleDemoPersist } from './demoPersist';
import { pushDemoNotification } from './demoNotifications';

export type WalletOperationKind =
  | 'deposit'
  | 'withdrawal'
  | 'game_lock'
  | 'game_settle'
  | 'game_refund'
  | 'marketplace';

export type WalletOperationStatus = 'pending' | 'success' | 'failed';

export interface WalletOperation {
  id: string;
  kind: WalletOperationKind;
  title: string;
  /** Изменение available (может быть 0 при lock-only). */
  deltaAvailableNanotons: number;
  /** Изменение locked. */
  deltaLockedNanotons: number;
  status: WalletOperationStatus;
  /** ISO UTC. */
  createdAt: string;
  /** Короткая подпись для списка, напр. «Сегодня, 14:22». */
  timeLabel: string;
  /** Демо TX / intent id для деталей. */
  externalRef?: string;
  /** Адрес вывода (мок). */
  destinationAddress?: string;
}

/** Мок-кошелёк TON Connect (без реального блокчейна). */
export interface DemoTonConnectWallet {
  address: string;
  shortAddress: string;
  name: string;
}

export interface DemoWalletState {
  availableNanotons: number;
  lockedNanotons: number;
  operations: WalletOperation[];
  /** @deprecated используйте tonConnect !== null */
  tonConnectLinked: boolean;
  tonConnect: DemoTonConnectWallet | null;
}

/** Ответ создания deposit intent (зеркало POST /v1/wallet/deposits). */
export interface DemoDepositIntent {
  intentId: string;
  operationId: string;
  amountNanotons: number;
  memo: string;
  status: 'pending';
}

export type DemoWalletErrorCode =
  | 'BELOW_MINIMUM'
  | 'INSUFFICIENT_FUNDS'
  | 'NOT_CONNECTED'
  | 'INVALID_ADDRESS'
  | 'NOT_FOUND'
  | 'INVALID_STATE';

export type DemoWalletResult<T> = { ok: true; data: T } | { ok: false; error: DemoWalletErrorCode };

/** Демо network fee при выводе (TBD policy; только для UI). */
export const DEMO_WITHDRAWAL_NETWORK_FEE_NANOTONS = demoTonLiteralToNanotons('0.10');

export const DEMO_TON_CONNECT_WALLETS: DemoTonConnectWallet[] = [
  {
    name: 'Tonkeeper',
    address: 'EQD8xK2mN7pQ4rS9tU1vW3yZ5aB6cD7eF8gH9iJk9zT',
    shortAddress: 'EQD8…k9zT',
  },
  {
    name: 'MyTonWallet',
    address: 'UQBvNm4kL2pR8sT0uW2xY4zA6bC8dE0fG1hI3jKlMn',
    shortAddress: 'UQBv…KlMn',
  },
];

type Listener = () => void;

const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((listener) => listener());
}

function createInitialOperations(): WalletOperation[] {
  return [
    {
      id: 'op-1',
      kind: 'deposit',
      title: 'Пополнение',
      deltaAvailableNanotons: demoTonLiteralToNanotons('50'),
      deltaLockedNanotons: 0,
      status: 'success',
      createdAt: '2026-12-16T11:22:00.000Z',
      timeLabel: 'Сегодня, 14:22',
      externalRef: 'dep_demo_50',
    },
    {
      id: 'op-2',
      kind: 'game_lock',
      title: 'Ставка · Дуэль',
      deltaAvailableNanotons: -demoTonLiteralToNanotons('1.5'),
      deltaLockedNanotons: demoTonLiteralToNanotons('1.5'),
      status: 'success',
      createdAt: '2026-12-16T10:05:00.000Z',
      timeLabel: 'Сегодня, 13:05',
    },
    {
      id: 'op-3',
      kind: 'withdrawal',
      title: 'Вывод',
      deltaAvailableNanotons: -demoTonLiteralToNanotons('12.4'),
      deltaLockedNanotons: 0,
      status: 'success',
      createdAt: '2026-12-16T08:40:00.000Z',
      timeLabel: 'Сегодня, 11:40',
      externalRef: 'wd_demo_124',
      destinationAddress: 'EQD8…k9zT',
    },
    {
      id: 'op-4',
      kind: 'game_settle',
      title: 'Выигрыш · Ракета',
      deltaAvailableNanotons: demoTonLiteralToNanotons('3.4'),
      deltaLockedNanotons: 0,
      status: 'success',
      createdAt: '2026-12-15T21:30:00.000Z',
      timeLabel: 'Вчера, 00:30',
    },
    {
      id: 'op-5',
      kind: 'deposit',
      title: 'Пополнение',
      deltaAvailableNanotons: demoTonLiteralToNanotons('10'),
      deltaLockedNanotons: 0,
      status: 'pending',
      createdAt: '2026-12-15T18:12:00.000Z',
      timeLabel: 'Вчера, 21:12',
      externalRef: 'dep_demo_pending',
    },
    {
      id: 'op-6',
      kind: 'game_settle',
      title: 'Выигрыш · Дуэль',
      deltaAvailableNanotons: demoTonLiteralToNanotons('2.88'),
      deltaLockedNanotons: -demoTonLiteralToNanotons('2'),
      status: 'success',
      createdAt: '2026-12-15T16:00:00.000Z',
      timeLabel: 'Вчера, 19:00',
    },
    {
      id: 'op-7',
      kind: 'withdrawal',
      title: 'Вывод',
      deltaAvailableNanotons: -demoTonLiteralToNanotons('5'),
      deltaLockedNanotons: 0,
      status: 'failed',
      createdAt: '2026-12-14T14:20:00.000Z',
      timeLabel: '14 дек, 17:20',
      externalRef: 'wd_demo_fail',
    },
    {
      id: 'op-8',
      kind: 'deposit',
      title: 'Пополнение',
      deltaAvailableNanotons: demoTonLiteralToNanotons('25'),
      deltaLockedNanotons: 0,
      status: 'success',
      createdAt: '2026-12-14T09:10:00.000Z',
      timeLabel: '14 дек, 12:10',
      externalRef: 'dep_demo_25',
    },
    {
      id: 'op-9',
      kind: 'marketplace',
      title: 'Покупка подарка',
      deltaAvailableNanotons: -demoTonLiteralToNanotons('3.2'),
      deltaLockedNanotons: 0,
      status: 'success',
      createdAt: '2026-12-13T20:45:00.000Z',
      timeLabel: '13 дек, 23:45',
    },
    {
      id: 'op-10',
      kind: 'game_refund',
      title: 'Возврат · Ракета',
      deltaAvailableNanotons: demoTonLiteralToNanotons('1'),
      deltaLockedNanotons: -demoTonLiteralToNanotons('1'),
      status: 'success',
      createdAt: '2026-12-13T12:00:00.000Z',
      timeLabel: '13 дек, 15:00',
    },
    {
      id: 'op-11',
      kind: 'deposit',
      title: 'Пополнение',
      deltaAvailableNanotons: demoTonLiteralToNanotons('8'),
      deltaLockedNanotons: 0,
      status: 'success',
      createdAt: '2026-12-12T11:30:00.000Z',
      timeLabel: '12 дек, 14:30',
      externalRef: 'dep_demo_8',
    },
    {
      id: 'op-12',
      kind: 'withdrawal',
      title: 'Вывод',
      deltaAvailableNanotons: -demoTonLiteralToNanotons('2'),
      deltaLockedNanotons: 0,
      status: 'success',
      createdAt: '2026-12-11T08:00:00.000Z',
      timeLabel: '11 дек, 11:00',
      externalRef: 'wd_demo_2',
      destinationAddress: 'UQBv…KlMn',
    },
  ];
}

let state: DemoWalletState = {
  availableNanotons: demoTonLiteralToNanotons('12.50'),
  lockedNanotons: demoTonLiteralToNanotons('1.50'),
  operations: createInitialOperations(),
  tonConnectLinked: false,
  tonConnect: null,
};

function setState(next: DemoWalletState) {
  state = next;
  emit();
  scheduleDemoPersist();
}

export interface DemoWalletPersistBlob {
  state: DemoWalletState;
  opSeq: number;
  intentSeq: number;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function getDemoWalletPersistBlob(): DemoWalletPersistBlob {
  return { state, opSeq, intentSeq };
}

export function hydrateDemoWalletPersistBlob(blob: DemoWalletPersistBlob) {
  const next = blob?.state;
  if (
    !next ||
    !isNonNegativeInt(next.availableNanotons) ||
    !isNonNegativeInt(next.lockedNanotons) ||
    !Array.isArray(next.operations)
  ) {
    return;
  }
  state = {
    availableNanotons: next.availableNanotons,
    lockedNanotons: next.lockedNanotons,
    operations: next.operations,
    tonConnectLinked: Boolean(next.tonConnectLinked && next.tonConnect),
    tonConnect: next.tonConnect ?? null,
  };
  if (Number.isInteger(blob.opSeq) && blob.opSeq >= 100) opSeq = blob.opSeq;
  if (Number.isInteger(blob.intentSeq) && blob.intentSeq >= 0) intentSeq = blob.intentSeq;
  emit();
}

export function getDemoWalletSnapshot(): DemoWalletState {
  return state;
}

export function subscribeDemoWallet(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React-хук к демо-балансу и операциям. */
export function useDemoWallet(): DemoWalletState {
  return useSyncExternalStore(subscribeDemoWallet, getDemoWalletSnapshot, getDemoWalletSnapshot);
}

export function getTotalNanotons(snapshot: DemoWalletState = state): number {
  return snapshot.availableNanotons + snapshot.lockedNanotons;
}

/**
 * Сводка за «сегодня» для UI обзора.
 * Учитывает только успешные deposit/withdrawal — резервы ставок не входят в «отток».
 */
export function getTodayFlowNanotons(snapshot: DemoWalletState = state): {
  inflowNanotons: number;
  outflowNanotons: number;
} {
  let inflowNanotons = 0;
  let outflowNanotons = 0;

  for (const op of snapshot.operations) {
    if (op.status !== 'success') continue;
    if (!op.timeLabel.startsWith('Сегодня')) continue;
    if (op.kind === 'deposit' && op.deltaAvailableNanotons > 0) {
      inflowNanotons += op.deltaAvailableNanotons;
    }
    if (op.kind === 'withdrawal' && op.deltaAvailableNanotons < 0) {
      outflowNanotons += Math.abs(op.deltaAvailableNanotons);
    }
  }

  return { inflowNanotons, outflowNanotons };
}

let opSeq = 100;
let intentSeq = 0;

function nextOpId(): string {
  opSeq += 1;
  return `op-${opSeq}`;
}

function nextIntentId(): string {
  intentSeq += 1;
  return `dep_intent_${intentSeq}`;
}

function assertIntegerNanotons(value: number, label: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer nanotons`);
  }
}

function patchOperation(
  operationId: string,
  patch: Partial<WalletOperation>,
): WalletOperation | null {
  const index = state.operations.findIndex((op) => op.id === operationId);
  if (index < 0) return null;
  const updated = { ...state.operations[index], ...patch };
  const operations = [...state.operations];
  operations[index] = updated;
  setState({ ...state, operations });
  return updated;
}

/** Мок-подключение TON Connect. */
export function demoConnectTonWallet(
  wallet: DemoTonConnectWallet = DEMO_TON_CONNECT_WALLETS[0],
): DemoTonConnectWallet {
  setState({
    ...state,
    tonConnect: wallet,
    tonConnectLinked: true,
  });
  return wallet;
}

/** Отключение мок-кошелька. */
export function demoDisconnectTonWallet() {
  setState({
    ...state,
    tonConnect: null,
    tonConnectLinked: false,
  });
}

export function demoSetTonConnectLinked(linked: boolean) {
  if (linked) {
    demoConnectTonWallet();
    return;
  }
  demoDisconnectTonWallet();
}

/**
 * Создаёт deposit intent: pending-операция без зачисления.
 * Зеркало будущего POST /v1/wallet/deposits (+ Idempotency-Key).
 */
export function demoCreateDepositIntent(
  amountNanotons: number,
): DemoWalletResult<DemoDepositIntent> {
  assertIntegerNanotons(amountNanotons, 'amountNanotons');
  if (amountNanotons < MIN_WALLET_AMOUNT_NANOTONS) {
    return { ok: false, error: 'BELOW_MINIMUM' };
  }
  if (!state.tonConnect) {
    return { ok: false, error: 'NOT_CONNECTED' };
  }

  const intentId = nextIntentId();
  const tons = Math.floor(amountNanotons / NANOTONS_PER_TON);
  const memo = `DP-${intentId}-${tons}`;
  const operationId = nextOpId();
  const op: WalletOperation = {
    id: operationId,
    kind: 'deposit',
    title: 'Пополнение',
    deltaAvailableNanotons: amountNanotons,
    deltaLockedNanotons: 0,
    status: 'pending',
    createdAt: new Date().toISOString(),
    timeLabel: 'Только что',
    externalRef: memo,
  };

  setState({
    ...state,
    operations: [op, ...state.operations],
  });

  return {
    ok: true,
    data: {
      intentId,
      operationId,
      amountNanotons,
      memo,
      status: 'pending',
    },
  };
}

/**
 * Подтверждает или отклоняет deposit intent.
 * success → зачисление на available; failed → статус без кредита.
 */
export function demoResolveDepositIntent(
  operationId: string,
  outcome: 'success' | 'failed',
): DemoWalletResult<WalletOperation> {
  const op = state.operations.find((item) => item.id === operationId);
  if (!op || op.kind !== 'deposit') return { ok: false, error: 'NOT_FOUND' };
  if (op.status !== 'pending') return { ok: false, error: 'INVALID_STATE' };

  if (outcome === 'failed') {
    const updated = patchOperation(operationId, { status: 'failed' });
    if (updated) {
      pushDemoNotification({
        id: `n-dep-${operationId}-failed`,
        kind: 'wallet',
        title: 'Пополнение не прошло',
        preview: `${formatTonLabel(op.deltaAvailableNanotons)} не зачислены`,
        body: 'Демо-подтверждение сети отклонило заявку. Баланс не изменён. Можно создать новое пополнение от 1 TON.',
        deepLink: { type: 'wallet' },
        metaLabel: 'Ошибка',
      });
    }
    return updated ? { ok: true, data: updated } : { ok: false, error: 'NOT_FOUND' };
  }

  const updated: WalletOperation = { ...op, status: 'success', timeLabel: 'Только что' };
  const operations = state.operations.map((item) =>
    item.id === operationId ? updated : item,
  );
  setState({
    ...state,
    availableNanotons: state.availableNanotons + op.deltaAvailableNanotons,
    operations,
  });
  pushDemoNotification({
    id: `n-dep-${operationId}`,
    kind: 'wallet',
    title: 'Пополнение подтверждено',
    preview: `${formatTonLabel(op.deltaAvailableNanotons, { withSign: true })} зачислены на доступный баланс`,
    body: `Заявка на пополнение выполнена (демо). Сумма ${formatTonLabel(op.deltaAvailableNanotons)} зачислена на доступный баланс в целых нанотоннах. Минимум пополнения — 1 TON.`,
    deepLink: { type: 'wallet' },
    metaLabel: formatTonLabel(op.deltaAvailableNanotons, { withSign: true }),
  });
  return { ok: true, data: updated };
}

/**
 * Резерв вывода: available → locked + pending операция.
 * Зеркало будущего POST /v1/wallet/withdrawals.
 */
export function demoStartWithdrawal(
  amountNanotons: number,
  destinationAddress: string,
): DemoWalletResult<{ operationId: string; amountNanotons: number }> {
  assertIntegerNanotons(amountNanotons, 'amountNanotons');
  if (amountNanotons < MIN_WALLET_AMOUNT_NANOTONS) {
    return { ok: false, error: 'BELOW_MINIMUM' };
  }
  if (!destinationAddress.trim()) {
    return { ok: false, error: 'INVALID_ADDRESS' };
  }
  if (state.availableNanotons < amountNanotons) {
    return { ok: false, error: 'INSUFFICIENT_FUNDS' };
  }

  const operationId = nextOpId();
  const op: WalletOperation = {
    id: operationId,
    kind: 'withdrawal',
    title: 'Вывод',
    deltaAvailableNanotons: -amountNanotons,
    deltaLockedNanotons: amountNanotons,
    status: 'pending',
    createdAt: new Date().toISOString(),
    timeLabel: 'Только что',
    externalRef: `wd_${operationId}`,
    destinationAddress: destinationAddress.trim(),
  };

  setState({
    ...state,
    availableNanotons: state.availableNanotons - amountNanotons,
    lockedNanotons: state.lockedNanotons + amountNanotons,
    operations: [op, ...state.operations],
  });

  pushDemoNotification({
    id: `n-wd-${operationId}-pending`,
    kind: 'wallet',
    title: 'Вывод в обработке',
    preview: `${formatTonLabel(amountNanotons)} · статус «в обработке»`,
    body: `Заявка на вывод ${formatTonLabel(amountNanotons)} создана (демо). Средства в резерве до подтверждения.`,
    deepLink: { type: 'wallet' },
    metaLabel: 'В обработке',
  });

  return { ok: true, data: { operationId, amountNanotons } };
}

/**
 * Финализация вывода: success — списание из locked; failed — возврат locked → available.
 */
export function demoResolveWithdrawal(
  operationId: string,
  outcome: 'success' | 'failed',
): DemoWalletResult<WalletOperation> {
  const op = state.operations.find((item) => item.id === operationId);
  if (!op || op.kind !== 'withdrawal') return { ok: false, error: 'NOT_FOUND' };
  if (op.status !== 'pending') return { ok: false, error: 'INVALID_STATE' };

  const amountNanotons = Math.abs(op.deltaAvailableNanotons);

  if (outcome === 'failed') {
    if (state.lockedNanotons < amountNanotons) {
      return { ok: false, error: 'INVALID_STATE' };
    }
    const updated: WalletOperation = {
      ...op,
      status: 'failed',
      deltaLockedNanotons: 0,
      timeLabel: 'Только что',
    };
    const operations = state.operations.map((item) =>
      item.id === operationId ? updated : item,
    );
    setState({
      ...state,
      availableNanotons: state.availableNanotons + amountNanotons,
      lockedNanotons: state.lockedNanotons - amountNanotons,
      operations,
    });
    pushDemoNotification({
      id: `n-wd-${operationId}-failed`,
      kind: 'wallet',
      title: 'Вывод отклонён',
      preview: `${formatTonLabel(amountNanotons)} возвращены на доступный баланс`,
      body: `Демо-вывод не выполнен. Резерв ${formatTonLabel(amountNanotons)} возвращён на доступный баланс.`,
      deepLink: { type: 'wallet' },
      metaLabel: 'Ошибка',
    });
    return { ok: true, data: updated };
  }

  if (state.lockedNanotons < amountNanotons) {
    return { ok: false, error: 'INVALID_STATE' };
  }

  const updated: WalletOperation = {
    ...op,
    status: 'success',
    deltaLockedNanotons: -amountNanotons,
    timeLabel: 'Только что',
  };
  const operations = state.operations.map((item) =>
    item.id === operationId ? updated : item,
  );
  setState({
    ...state,
    lockedNanotons: state.lockedNanotons - amountNanotons,
    operations,
  });
  pushDemoNotification({
    id: `n-wd-${operationId}`,
    kind: 'wallet',
    title: 'Вывод выполнен',
    preview: `${formatTonLabel(amountNanotons)} списаны с баланса`,
    body: `Демо-вывод ${formatTonLabel(amountNanotons)} завершён. Сумма списана из резерва.`,
    deepLink: { type: 'wallet' },
    metaLabel: formatTonLabel(-amountNanotons, { withSign: true }),
  });
  return { ok: true, data: updated };
}

/** Зачисление на available (мгновенное демо-пополнение без intent). */
export function demoCreditAvailable(amountNanotons: number, title = 'Пополнение'): WalletOperation {
  assertIntegerNanotons(amountNanotons, 'amountNanotons');
  const op: WalletOperation = {
    id: nextOpId(),
    kind: 'deposit',
    title,
    deltaAvailableNanotons: amountNanotons,
    deltaLockedNanotons: 0,
    status: 'success',
    createdAt: new Date().toISOString(),
    timeLabel: 'Только что',
  };
  setState({
    ...state,
    availableNanotons: state.availableNanotons + amountNanotons,
    operations: [op, ...state.operations],
  });
  return op;
}

/**
 * Резерв: available → locked.
 * Возвращает false при недостатке средств.
 */
export function demoLockFunds(amountNanotons: number, title: string): boolean {
  assertIntegerNanotons(amountNanotons, 'amountNanotons');
  if (state.availableNanotons < amountNanotons) return false;

  const op: WalletOperation = {
    id: nextOpId(),
    kind: 'game_lock',
    title,
    deltaAvailableNanotons: -amountNanotons,
    deltaLockedNanotons: amountNanotons,
    status: 'success',
    createdAt: new Date().toISOString(),
    timeLabel: 'Только что',
  };
  setState({
    ...state,
    availableNanotons: state.availableNanotons - amountNanotons,
    lockedNanotons: state.lockedNanotons + amountNanotons,
    operations: [op, ...state.operations],
  });
  return true;
}

/** Снятие резерва без settle (отмена / refund). */
export function demoUnlockFunds(amountNanotons: number, title: string): boolean {
  assertIntegerNanotons(amountNanotons, 'amountNanotons');
  if (state.lockedNanotons < amountNanotons) return false;

  const op: WalletOperation = {
    id: nextOpId(),
    kind: 'game_refund',
    title,
    deltaAvailableNanotons: amountNanotons,
    deltaLockedNanotons: -amountNanotons,
    status: 'success',
    createdAt: new Date().toISOString(),
    timeLabel: 'Только что',
  };
  setState({
    ...state,
    availableNanotons: state.availableNanotons + amountNanotons,
    lockedNanotons: state.lockedNanotons - amountNanotons,
    operations: [op, ...state.operations],
  });
  return true;
}

/**
 * Settle после игры: списать `stakeNanotons` из locked, зачислить `payoutNanotons` на available.
 * При проигрыше payout = 0; при выигрыше payout = приз (уже после комиссии 4% на стороне игры).
 */
export function demoSettleStake(
  stakeNanotons: number,
  payoutNanotons: number,
  title: string,
): DemoWalletResult<WalletOperation> {
  assertIntegerNanotons(stakeNanotons, 'stakeNanotons');
  assertIntegerNanotons(payoutNanotons, 'payoutNanotons');
  if (stakeNanotons <= 0) return { ok: false, error: 'INVALID_STATE' };
  if (state.lockedNanotons < stakeNanotons) {
    return { ok: false, error: 'INSUFFICIENT_FUNDS' };
  }

  const op: WalletOperation = {
    id: nextOpId(),
    kind: 'game_settle',
    title,
    deltaAvailableNanotons: payoutNanotons,
    deltaLockedNanotons: -stakeNanotons,
    status: 'success',
    createdAt: new Date().toISOString(),
    timeLabel: 'Только что',
  };
  setState({
    ...state,
    availableNanotons: state.availableNanotons + payoutNanotons,
    lockedNanotons: state.lockedNanotons - stakeNanotons,
    operations: [op, ...state.operations],
  });
  return { ok: true, data: op };
}

/**
 * Мгновенное списание available на Marketplace (покупка / финализация).
 * Без game settle — kind = marketplace.
 */
export function demoMarketplaceSpend(
  amountNanotons: number,
  title: string,
): DemoWalletResult<WalletOperation> {
  assertIntegerNanotons(amountNanotons, 'amountNanotons');
  if (amountNanotons <= 0) return { ok: false, error: 'INVALID_STATE' };
  if (state.availableNanotons < amountNanotons) {
    return { ok: false, error: 'INSUFFICIENT_FUNDS' };
  }

  const op: WalletOperation = {
    id: nextOpId(),
    kind: 'marketplace',
    title,
    deltaAvailableNanotons: -amountNanotons,
    deltaLockedNanotons: 0,
    status: 'success',
    createdAt: new Date().toISOString(),
    timeLabel: 'Только что',
  };
  setState({
    ...state,
    availableNanotons: state.availableNanotons - amountNanotons,
    operations: [op, ...state.operations],
  });
  return { ok: true, data: op };
}

/**
 * Демо-вывод: мгновенное списание с available (без lock-flow).
 * Возвращает false при недостатке.
 */
export function demoWithdrawAvailable(amountNanotons: number, title = 'Вывод'): boolean {
  assertIntegerNanotons(amountNanotons, 'amountNanotons');
  if (state.availableNanotons < amountNanotons) return false;

  const op: WalletOperation = {
    id: nextOpId(),
    kind: 'withdrawal',
    title,
    deltaAvailableNanotons: -amountNanotons,
    deltaLockedNanotons: 0,
    status: 'success',
    createdAt: new Date().toISOString(),
    timeLabel: 'Только что',
  };
  setState({
    ...state,
    availableNanotons: state.availableNanotons - amountNanotons,
    operations: [op, ...state.operations],
  });
  return true;
}

export type WalletOperationsFilter = 'all' | 'deposit' | 'withdrawal';

/**
 * Cursor-пагинация истории (зеркало GET /v1/wallet/operations).
 * cursor — id последней операции предыдущей страницы.
 */
export function listDemoWalletOperations(params: {
  cursor?: string | null;
  limit?: number;
  filter?: WalletOperationsFilter;
} = {}): { items: WalletOperation[]; nextCursor: string | null } {
  const limit = Math.min(Math.max(params.limit ?? 8, 1), 50);
  const filter = params.filter ?? 'all';

  let pool = state.operations;
  if (filter === 'deposit') {
    pool = pool.filter((op) => op.kind === 'deposit');
  } else if (filter === 'withdrawal') {
    pool = pool.filter((op) => op.kind === 'withdrawal');
  }

  let start = 0;
  if (params.cursor) {
    const idx = pool.findIndex((op) => op.id === params.cursor);
    start = idx >= 0 ? idx + 1 : 0;
  }

  const items = pool.slice(start, start + limit);
  const nextCursor =
    start + items.length < pool.length && items.length > 0
      ? items[items.length - 1].id
      : null;

  return { items, nextCursor };
}

/** Сброс к стартовым демо-значениям (для отладки). */
export function resetDemoWallet() {
  opSeq = 100;
  intentSeq = 0;
  setState({
    availableNanotons: demoTonLiteralToNanotons('12.50'),
    lockedNanotons: demoTonLiteralToNanotons('1.50'),
    operations: createInitialOperations(),
    tonConnectLinked: false,
    tonConnect: null,
  });
}
