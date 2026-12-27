import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { GiftCustodyService } from './gift-custody.service';
import { MarketplaceService } from './marketplace.service';

@Injectable()
export class GiftsWorkersScheduler implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(GiftCustodyService) private readonly custody: GiftCustodyService,
    @Inject(MarketplaceService) private readonly market: MarketplaceService,
  ) {}

  onModuleInit() {
    if (process.env.GIFT_WORKERS_ENABLED === '0') {
      return;
    }
    const parsed = Number(process.env.GIFT_WORKERS_INTERVAL_MS || 15_000);
    const intervalMs = Number.isFinite(parsed) && parsed >= 1000 ? parsed : 15_000;
    this.timer = setInterval(() => {
      void this.tick().catch((error) => {
        console.warn('gift workers failed:', error);
      });
    }, intervalMs);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick() {
    await this.custody.verifyPendingDeposits();
    await this.custody.processWithdrawals();
    await this.market.expireOffers();
    await this.market.closeDueAuctions();
  }
}
