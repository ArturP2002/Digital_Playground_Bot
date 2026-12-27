import { Inject, Injectable } from '@nestjs/common';
import { ApiException } from '../common/api';
import { AdminAuditService } from './admin-audit.service';
import type { AuthenticatedAdmin } from './admin-auth.service';
import { WalletService } from '../ton/wallet.service';

@Injectable()
export class AdminTonFinanceService {
  constructor(
    @Inject(WalletService) private readonly wallet: WalletService,
    @Inject(AdminAuditService) private readonly audit: AdminAuditService,
  ) {}

  listUnmatched() {
    return this.wallet.listUnmatchedIncoming(50);
  }

  async creditUnmatched(
    admin: AuthenticatedAdmin,
    incomingId: string,
    input: { user_id: string; reason: string; confirm: boolean },
    ip?: string | null,
  ) {
    if (!input.confirm) {
      throw new ApiException(422, 'HTTP_ERROR', 'Подтвердите ручное зачисление.');
    }
    const credited = await this.wallet.creditUnmatchedIncoming({
      incomingId,
      userId: input.user_id,
      adminUserId: admin.id,
      reason: input.reason,
    });
    await this.audit.record({
      adminUserId: admin.id,
      action: 'finance.ton.unmatched.credit',
      resource: 'ton_incoming_transfers',
      resourceId: incomingId,
      payload: { user_id: input.user_id, reason: input.reason, tx_hash: credited.tx_hash },
      ip,
    });
    return credited;
  }

  async markRefund(
    admin: AuthenticatedAdmin,
    incomingId: string,
    input: { reason: string; confirm: boolean },
    ip?: string | null,
  ) {
    if (!input.confirm) {
      throw new ApiException(422, 'HTTP_ERROR', 'Подтвердите пометку к возврату.');
    }
    const marked = await this.wallet.markUnmatchedRefund({
      incomingId,
      adminUserId: admin.id,
      reason: input.reason,
    });
    await this.audit.record({
      adminUserId: admin.id,
      action: 'finance.ton.unmatched.refund_mark',
      resource: 'ton_incoming_transfers',
      resourceId: incomingId,
      payload: { reason: input.reason, tx_hash: marked.tx_hash },
      ip,
    });
    return marked;
  }
}
