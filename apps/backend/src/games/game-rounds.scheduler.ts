import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { BallService } from './ball.service';
import { RocketService } from './rocket.service';

@Injectable()
export class GameRoundsScheduler implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(RocketService) private readonly rocket: RocketService,
    @Inject(BallService) private readonly ball: BallService,
  ) {}

  onModuleInit() {
    if (process.env.GAME_WORKERS_ENABLED === '0') {
      return;
    }
    const parsed = Number(process.env.GAME_TICK_INTERVAL_MS || 100);
    const intervalMs = Number.isFinite(parsed) && parsed >= 50 ? parsed : 100;
    this.timer = setInterval(() => {
      void this.rocket.processTick().catch((error) => {
        console.warn('rocket worker failed:', error);
      });
      void this.ball.processTick().catch((error) => {
        console.warn('ball worker failed:', error);
      });
    }, intervalMs);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
