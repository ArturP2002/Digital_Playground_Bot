import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { withdrawals } from '../db/schema';
import type { TonChainClient } from './ton-chain.client';
import { TON_CHAIN_CLIENT } from './ton.constants';
import { WalletService } from './wallet.service';

@Injectable()
export class TonWithdrawService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(WalletService) private readonly wallet: WalletService,
    @Inject(TON_CHAIN_CLIENT) private readonly chain: TonChainClient,
  ) {}

  async run() {
    const reserved = await this.db
      .select()
      .from(withdrawals)
      .where(eq(withdrawals.status, 'reserved'))
      .orderBy(asc(withdrawals.createdAt))
      .limit(10);

    for (const row of reserved) {
      await this.broadcast(row.id);
    }

    const pending = await this.db
      .select()
      .from(withdrawals)
      .where(inArray(withdrawals.status, ['submitted', 'requires_review']))
      .orderBy(asc(withdrawals.createdAt))
      .limit(20);

    for (const row of pending) {
      await this.confirmIfSeen(row.id, row.txHash);
    }
  }

  private async broadcast(withdrawalId: string) {
    const [row] = await this.db.select().from(withdrawals).where(eq(withdrawals.id, withdrawalId)).limit(1);
    if (!row || row.status !== 'reserved') return;

    if (row.sendQueryId) {
      await this.wallet.markWithdrawalSubmitted(row.id, {
        queryId: row.sendQueryId,
        txHash: row.txHash,
        uncertain: true,
        error: 'Повторная отправка остановлена: предыдущая попытка уже зафиксирована.',
      });
      return;
    }

    const queryId = `wd:${row.id}`;
    const claimed = await this.wallet.claimWithdrawalForBroadcast(row.id, queryId);
    if (!claimed) return;

    const comment = `DPW-${row.id}`;
    const payout = this.wallet.withdrawalPayoutNanotons(claimed);

    try {
      const sent = await this.chain.sendTransfer({
        toAddress: claimed.destinationAddress,
        amountNanotons: payout,
        comment,
        queryId,
      });
      await this.wallet.markWithdrawalSubmitted(claimed.id, {
        queryId: sent.queryId,
        txHash: sent.txHash,
        uncertain: sent.uncertain,
        error: sent.uncertain ? 'Сеть не подтвердила отправку. Резерв сохранён до сверки.' : null,
      });
      if (!sent.uncertain) {
        await this.confirmIfSeen(claimed.id, sent.txHash);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const uncertain = /timeout|network|ECONNRESET|fetch failed|uncertain/i.test(message);
      if (uncertain) {
        await this.wallet.markWithdrawalSubmitted(claimed.id, {
          queryId,
          txHash: null,
          uncertain: true,
          error: message,
        });
        return;
      }
      await this.wallet.failWithdrawal(claimed.id, message);
    }
  }

  private async confirmIfSeen(withdrawalId: string, knownHash: string | null) {
    const [row] = await this.db.select().from(withdrawals).where(eq(withdrawals.id, withdrawalId)).limit(1);
    if (!row || row.status === 'confirmed' || row.status === 'failed' || row.status === 'reserved') {
      return;
    }
    const comment = `DPW-${row.id}`;
    const found = await this.chain.findOutgoingByComment(comment, {
      destinationAddress: row.destinationAddress,
      amountNanotons: this.wallet.withdrawalPayoutNanotons(row),
    });
    if (found) {
      await this.wallet.confirmWithdrawal(row.id, found.txHash);
      return;
    }
    if (knownHash && process.env.TON_FAKE_CHAIN === '1') {
      await this.wallet.confirmWithdrawal(row.id, knownHash);
    }
  }
}
