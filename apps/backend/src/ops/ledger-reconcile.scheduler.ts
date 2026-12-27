import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { isProductionLike } from '../common/runtime-config';
import { LedgerReconcileService } from './ledger-reconcile.service';

const QUEUE_NAME = 'ledger_daily_reconcile';

@Injectable()
export class LedgerReconcileScheduler implements OnModuleInit, OnModuleDestroy {
  private queueConnection: IORedis | null = null;
  private workerConnection: IORedis | null = null;
  private queue: Queue | null = null;
  private worker: Worker | null = null;
  private fallbackTimer: NodeJS.Timeout | null = null;

  constructor(@Inject(LedgerReconcileService) private readonly reconcile: LedgerReconcileService) {}

  async onModuleInit() {
    if (!reconcileEnabled()) {
      return;
    }

    const parsed = Number(process.env.LEDGER_RECONCILE_INTERVAL_MS || 86_400_000);
    const intervalMs = Number.isFinite(parsed) && parsed >= 10_000 ? parsed : 86_400_000;
    const redisUrl = process.env.REDIS_URL;

    await this.reconcile.run().catch((error) => {
      console.error('ledger_daily_reconcile startup failed:', error);
    });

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
          'ledger-daily-reconcile-repeat',
          { every: intervalMs },
          { name: 'tick', data: {} },
        );
        return;
      } catch (error) {
        console.warn('Не удалось запустить BullMQ ledger_daily_reconcile, используем interval:', error);
        await this.stopBull();
      }
    }

    this.fallbackTimer = setInterval(() => {
      void this.reconcile.run().catch((error) => {
        console.error('ledger_daily_reconcile failed:', error);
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

function reconcileEnabled(): boolean {
  const flag = process.env.LEDGER_RECONCILE_ENABLED?.trim();
  if (flag === '0') return false;
  if (flag === '1') return true;
  return isProductionLike();
}
