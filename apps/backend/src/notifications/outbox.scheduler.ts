import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { NotificationOutboxService } from './outbox.service';

const QUEUE_NAME = 'notification_outbox';

@Injectable()
export class NotificationOutboxScheduler implements OnModuleInit, OnModuleDestroy {
  private queueConnection: IORedis | null = null;
  private workerConnection: IORedis | null = null;
  private queue: Queue | null = null;
  private worker: Worker | null = null;
  private fallbackTimer: NodeJS.Timeout | null = null;

  constructor(@Inject(NotificationOutboxService) private readonly outbox: NotificationOutboxService) {}

  async onModuleInit() {
    if (process.env.NOTIFICATION_WORKERS_ENABLED === '0') {
      return;
    }
    if (process.argv.includes('--test')) {
      return;
    }

    const intervalMs = Number(process.env.NOTIFICATION_OUTBOX_INTERVAL_MS || 5000);
    const redisUrl = process.env.REDIS_URL;
    if (redisUrl) {
      try {
        this.queueConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
        this.workerConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
        this.queue = new Queue(QUEUE_NAME, { connection: this.queueConnection });
        this.worker = new Worker(
          QUEUE_NAME,
          async () => {
            await this.outbox.drain();
          },
          { connection: this.workerConnection },
        );
        await this.queue.upsertJobScheduler(
          'notification-outbox-repeat',
          { every: intervalMs },
          { name: 'tick', data: {} },
        );
        return;
      } catch (error) {
        console.warn('Не удалось запустить BullMQ notification_outbox, используем interval:', error);
        await this.stopBull();
      }
    }

    this.fallbackTimer = setInterval(() => {
      void this.outbox.drain().catch((error) => {
        console.error('notification_outbox failed:', error);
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
