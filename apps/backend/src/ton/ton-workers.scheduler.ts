import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { TonDepositScanService } from './ton-deposit-scan.service';
import { TonWithdrawService } from './ton-withdraw.service';

const DEPOSIT_QUEUE = 'ton_deposit_scan';
const WITHDRAW_QUEUE = 'ton_withdraw_confirm';

@Injectable()
export class TonWorkersScheduler implements OnModuleInit, OnModuleDestroy {
  private connections: IORedis[] = [];
  private queues: Queue[] = [];
  private workers: Worker[] = [];
  private fallbackTimers: NodeJS.Timeout[] = [];
  private depositRunning = false;
  private withdrawRunning = false;

  constructor(
    @Inject(TonDepositScanService) private readonly deposits: TonDepositScanService,
    @Inject(TonWithdrawService) private readonly withdrawals: TonWithdrawService,
  ) {}

  async onModuleInit() {
    if (process.env.TON_WORKERS_ENABLED === '0') {
      return;
    }
    const canRun =
      process.env.TON_FAKE_CHAIN === '1' || Boolean(process.env.TON_DEPOSIT_ADDRESS?.trim());
    if (!canRun) {
      return;
    }

    const parsedInterval = Number(process.env.TON_SCAN_INTERVAL_MS || 15_000);
    const intervalMs = Number.isFinite(parsedInterval) && parsedInterval >= 1000 ? parsedInterval : 15_000;
    const redisUrl = process.env.REDIS_URL;
    if (redisUrl) {
      try {
        await this.startQueue(DEPOSIT_QUEUE, intervalMs, redisUrl, () => this.runExclusive('deposit'));
        await this.startQueue(WITHDRAW_QUEUE, intervalMs, redisUrl, () => this.runExclusive('withdraw'));
        return;
      } catch (error) {
        console.warn('Не удалось запустить TON workers через BullMQ, используем interval:', error);
        await this.stopBull();
      }
    }

    this.startFallback(intervalMs, () => this.runExclusive('deposit'), 'ton_deposit_scan');
    this.startFallback(intervalMs, () => this.runExclusive('withdraw'), 'ton_withdraw_confirm');
  }

  async onModuleDestroy() {
    for (const timer of this.fallbackTimers) {
      clearInterval(timer);
    }
    await this.stopBull();
  }

  private async runExclusive(kind: 'deposit' | 'withdraw') {
    if (kind === 'deposit') {
      if (this.depositRunning) return;
      this.depositRunning = true;
      try {
        await this.deposits.run();
      } finally {
        this.depositRunning = false;
      }
      return;
    }
    if (this.withdrawRunning) return;
    this.withdrawRunning = true;
    try {
      await this.withdrawals.run();
    } finally {
      this.withdrawRunning = false;
    }
  }

  private async startQueue(
    name: string,
    intervalMs: number,
    redisUrl: string,
    handler: () => Promise<unknown>,
  ) {
    const queueConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
    const workerConnection = new IORedis(redisUrl, { maxRetriesPerRequest: null });
    this.connections.push(queueConnection, workerConnection);
    const queue = new Queue(name, { connection: queueConnection });
    const worker = new Worker(
      name,
      async () => {
        await handler();
      },
      { connection: workerConnection, concurrency: 1 },
    );
    this.queues.push(queue);
    this.workers.push(worker);
    await queue.upsertJobScheduler(`${name}-repeat`, { every: intervalMs }, { name: 'tick', data: {} });
  }

  private startFallback(intervalMs: number, handler: () => Promise<unknown>, label: string) {
    const timer = setInterval(() => {
      void handler().catch((error) => {
        console.error(`${label} failed:`, error);
      });
    }, intervalMs);
    timer.unref?.();
    this.fallbackTimers.push(timer);
  }

  private async stopBull() {
    for (const worker of this.workers) {
      await worker.close();
    }
    for (const queue of this.queues) {
      await queue.close();
    }
    for (const connection of this.connections) {
      connection.disconnect();
    }
    this.workers = [];
    this.queues = [];
    this.connections = [];
  }
}
