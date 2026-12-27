import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DuelService } from './duel.service';

@Injectable()
export class DuelTimeoutScheduler implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(@Inject(DuelService) private readonly duels: DuelService) {}

  onModuleInit() {
    if (process.env.DUEL_WORKERS_ENABLED === '0') {
      return;
    }
    const parsed = Number(process.env.DUEL_TIMEOUT_INTERVAL_MS || 2000);
    const intervalMs = Number.isFinite(parsed) && parsed >= 500 ? parsed : 2000;
    this.timer = setInterval(() => {
      void this.duels.processTimeouts().catch((error) => {
        console.warn('duel timeout worker failed:', error);
      });
    }, intervalMs);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
