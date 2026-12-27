import { Inject, Injectable } from '@nestjs/common';
import type { TonChainClient } from './ton-chain.client';
import { TON_CHAIN_CLIENT } from './ton.constants';
import { WalletService } from './wallet.service';

@Injectable()
export class TonDepositScanService {
  constructor(
    @Inject(WalletService) private readonly wallet: WalletService,
    @Inject(TON_CHAIN_CLIENT) private readonly chain: TonChainClient,
  ) {}

  async run() {
    await this.wallet.expirePendingDeposits();
    const address = this.chain.getDepositAddress();
    if (!address) {
      return { scanned: 0, credited: 0 };
    }
    const incoming = await this.chain.listIncoming(address, 50);
    let credited = 0;
    for (const transfer of incoming) {
      if (transfer.bounced) continue;
      const applied = await this.wallet.creditConfirmedDeposit(transfer);
      if (applied) credited += 1;
    }
    return { scanned: incoming.length, credited };
  }
}
