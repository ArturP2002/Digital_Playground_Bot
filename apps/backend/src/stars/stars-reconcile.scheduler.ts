import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { StarsReconcileService } from './stars-reconcile.service';

const QUEUE_NAME = 'stars_payment_reconcile';

@Injectable()
export class StarsReconcileScheduler implements OnModuleInit, OnModuleDestroy {
  private queueConnection: IORedis | null = null;
  private workerConnection: IORedis | null = null;
  private queue: Queue | null = null;
  private worker: Worker | null = null;
  private fallbackTimer: NodeJS.Timeout | null = null;

  constructor(@Inject(StarsReconcileService) private readonly reconcile: StarsReconcileService) {}

  async onModuleInit() {
    if (process.env.STARS_RECONCILE_ENABLED === '0') {
      return;
    }

    const intervalMs = Number(process.env.STARS_RECONCILE_INTERVAL_MS || 30_000);
    const redisUrl = process.env.REDIS_URL;

    if (redisUrl) {
      try {
        this.queueConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
        this.workerConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
        this.queue = new Queue(QUEUE_NAME, { connection: this.queueConnection });
        this.worker = new Worker(
          QUEUE_NAME,
          async () => {
            await this.reconcile.run();
          },
          { connection: this.workerConnection },
        );
        await this.queue.upsertJobScheduler(
          'stars-payment-reconcile-repeat',
          { every: intervalMs },
          { name: 'tick', data: {} },
        );
        return;
      } catch (error) {
        console.warn('Не удалось запустить BullMQ stars_payment_reconcile, используем interval:', error);
        await this.stopBull();
      }
    }

    this.fallbackTimer = setInterval(() => {
      void this.reconcile.run().catch((error) => {
        console.error('stars_payment_reconcile failed:', error);
      });
    }, intervalMs);
    this.fallbackTimer.unref?.();
  }

  async onModuleDestroy() {
    if (this.fallbackTimer) {
      clearInterval(this.fallbackTimer);
    }
    await this.stopBull();
  }

  private async stopBull() {
    await this.worker?.close();
    await this.queue?.close();
    this.queueConnection?.disconnect();
    this.workerConnection?.disconnect();
    this.worker = null;
    this.queue = null;
    this.queueConnection = null;
    this.workerConnection = null;
  }
}
