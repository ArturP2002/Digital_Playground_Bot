import { Inject, Injectable } from '@nestjs/common';
import type { IncomingTonTransfer, TonChainClient } from './ton-chain.client';
import { TON_CHAIN_CLIENT } from './ton.constants';
import { TonScanCursorStore } from './ton-scan-cursor.store';
import { WalletService } from './wallet.service';

@Injectable()
export class TonDepositScanService {
  constructor(
    @Inject(WalletService) private readonly wallet: WalletService,
    @Inject(TON_CHAIN_CLIENT) private readonly chain: TonChainClient,
    @Inject(TonScanCursorStore) private readonly cursors: TonScanCursorStore,
  ) {}

  async run() {
    await this.wallet.expirePendingDeposits();
    const address = this.chain.getDepositAddress();
    if (!address) {
      return { scanned: 0, credited: 0, unmatched: 0, gap: false };
    }

    const state = await this.cursors.read(address, 'incoming');
    if (state.gap) {
      return this.recoverGap(address, state);
    }

    const scanned = await this.chain.scanIncoming(address, state.cursor);
    const applied = await this.applyTransfers(scanned.transfers);
    if (scanned.gap) {
      const message = `Индексатор депозитов не пересёк курсор ${address}: окно истории исчерпано.`;
      console.error(message);
      await this.cursors.markGap(address, 'incoming', state, scanned, message);
      return { ...applied, scanned: scanned.transfers.length, gap: true };
    }

    await this.cursors.markCaughtUp(address, 'incoming', scanned.newest ?? state.cursor);
    return { ...applied, scanned: scanned.transfers.length, gap: false };
  }

  private async recoverGap(
    address: string,
    state: Awaited<ReturnType<TonScanCursorStore['read']>>,
  ) {
    let scannedCount = 0;
    let credited = 0;
    let unmatched = 0;

    if (state.pendingNewest) {
      const head = await this.chain.scanIncoming(address, state.pendingNewest);
      const applied = await this.applyTransfers(head.transfers);
      scannedCount += head.transfers.length;
      credited += applied.credited;
      unmatched += applied.unmatched;
    }

    const backfill = await this.chain.scanIncoming(address, state.cursor, { from: state.backfill });
    const appliedBackfill = await this.applyTransfers(backfill.transfers);
    scannedCount += backfill.transfers.length;
    credited += appliedBackfill.credited;
    unmatched += appliedBackfill.unmatched;

    if (backfill.gap) {
      const message = `Индексатор депозитов продолжает историческую сверку ${address}.`;
      console.error(message);
      await this.cursors.markBackfillProgress(address, 'incoming', state, backfill.oldest, message);
      return { scanned: scannedCount, credited, unmatched, gap: true };
    }

    const head = await this.chain.scanIncoming(address, null);
    await this.cursors.markCaughtUp(address, 'incoming', head.newest ?? state.pendingNewest ?? state.cursor);
    return { scanned: scannedCount, credited, unmatched, gap: false };
  }

  private async applyTransfers(transfers: IncomingTonTransfer[]) {
    const chronological = [...transfers].reverse();
    let credited = 0;
    let unmatched = 0;
    for (const transfer of chronological) {
      const applied = await this.wallet.creditConfirmedDeposit(transfer);
      if (applied) credited += 1;
      else unmatched += 1;
    }
    return { credited, unmatched };
  }
}
