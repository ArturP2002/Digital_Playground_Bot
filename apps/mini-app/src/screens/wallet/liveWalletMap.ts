import type { WalletOperation } from '../../data/demoWallet';
import type { TonWalletOperation } from '../../lib/api';
import { formatWalletTimeLabel, nanotonsFromApi } from '../../lib/tonPayload';

export function mapLiveOperation(op: TonWalletOperation): WalletOperation {
  return {
    id: op.id,
    kind: op.kind,
    title: op.title,
    deltaAvailableNanotons: nanotonsFromApi(op.delta_available_nanotons),
    deltaLockedNanotons: nanotonsFromApi(op.delta_locked_nanotons),
    status: op.status,
    createdAt: op.created_at,
    timeLabel: formatWalletTimeLabel(op.created_at),
    externalRef: op.reference ?? undefined,
    destinationAddress: op.destination_address ?? undefined,
  };
}

export function todayFlowFromLive(operations: TonWalletOperation[]): {
  inflowNanotons: number;
  outflowNanotons: number;
} {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  let inflowNanotons = 0;
  let outflowNanotons = 0;
  for (const op of operations) {
    if (op.status !== 'success') continue;
    if (new Date(op.created_at).getTime() < start.getTime()) continue;
    const delta = nanotonsFromApi(op.delta_available_nanotons);
    if (op.kind === 'deposit' && delta > 0) inflowNanotons += delta;
    if (op.kind === 'withdrawal' && delta < 0) outflowNanotons += Math.abs(delta);
  }
  return { inflowNanotons, outflowNanotons };
}
