import { Inject, Injectable, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { eq } from 'drizzle-orm';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { AuthService } from '../auth/auth.service';
import { ApiException } from '../common/api';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { duels, gameRounds, giftAuctions } from '../db/schema';
import { RealtimeService, type RealtimeEnvelope } from './realtime.service';

interface SocketState {
  userId: string | null;
  channels: Map<string, () => void>;
}

@Injectable()
export class RealtimeGateway implements OnApplicationBootstrap, OnModuleDestroy {
  private wss: WebSocketServer | null = null;

  constructor(
    @Inject(HttpAdapterHost) private readonly httpAdapterHost: HttpAdapterHost,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(RealtimeService) private readonly realtime: RealtimeService,
    @Inject(DATABASE) private readonly db: Database,
  ) {}

  onApplicationBootstrap() {
    const server = this.httpAdapterHost.httpAdapter.getHttpServer() as HttpServer;
    this.wss = new WebSocketServer({ server, path: '/v1/realtime' });
    this.wss.on('connection', (socket, request) => {
      this.handleConnection(socket, request);
    });
  }

  onModuleDestroy() {
    this.wss?.close();
    this.wss = null;
  }

  private handleConnection(socket: WebSocket, _request: IncomingMessage) {
    const state: SocketState = { userId: null, channels: new Map() };

    const send = (payload: unknown) => {
      if (socket.readyState === socket.OPEN) {
        socket.send(JSON.stringify(payload));
      }
    };

    socket.on('message', (raw) => {
      void this.onMessage(socket, state, send, raw.toString()).catch((error: unknown) => {
        const unauthorized = error instanceof ApiException && error.status === 401;
        send({
          type: 'error',
          error: {
            code: unauthorized ? 'UNAUTHORIZED' : error instanceof ApiException ? error.code : 'HTTP_ERROR',
            message: error instanceof Error ? error.message : 'Ошибка WebSocket.',
          },
        });
        if (unauthorized) socket.close();
      });
    });

    socket.on('close', () => {
      for (const unsubscribe of state.channels.values()) unsubscribe();
      state.channels.clear();
    });
  }

  private async onMessage(
    socket: WebSocket,
    state: SocketState,
    send: (payload: unknown) => void,
    raw: string,
  ) {
    let message: { type?: string; token?: string; channel?: string };
    try {
      message = JSON.parse(raw) as { type?: string; token?: string; channel?: string };
    } catch {
      send({ type: 'error', error: { code: 'HTTP_ERROR', message: 'Некорректное сообщение.' } });
      return;
    }

    if (message.type === 'auth') {
      if (!message.token) {
        send({ type: 'error', error: { code: 'UNAUTHORIZED', message: 'Нужен токен сессии.' } });
        socket.close();
        return;
      }
      try {
        const user = await this.auth.resolveSession(message.token);
        state.userId = user.id;
        send({ type: 'authed', user_id: user.id });
      } catch (error) {
        send({
          type: 'error',
          error: {
            code: 'UNAUTHORIZED',
            message: error instanceof Error ? error.message : 'Сессия недействительна или истекла.',
          },
        });
        socket.close();
      }
      return;
    }

    if (!state.userId) {
      send({ type: 'error', error: { code: 'UNAUTHORIZED', message: 'Сначала выполните auth.' } });
      return;
    }

    if (message.type === 'subscribe') {
      const channel = message.channel?.trim() ?? '';
      const allowed = await this.canSubscribe(state.userId, channel);
      if (!allowed) {
        send({ type: 'error', error: { code: 'FORBIDDEN', message: 'Канал недоступен.' } });
        return;
      }
      if (!state.channels.has(channel)) {
        const unsubscribe = this.realtime.subscribe(channel, (event: RealtimeEnvelope) => send(event));
        state.channels.set(channel, unsubscribe);
      }
      send({ type: 'subscribed', channel, seq: await this.realtime.latestSeq(channel) });
      return;
    }

    if (message.type === 'unsubscribe') {
      const channel = message.channel?.trim() ?? '';
      state.channels.get(channel)?.();
      state.channels.delete(channel);
      send({ type: 'unsubscribed', channel });
      return;
    }

    if (message.type === 'ping') {
      send({ type: 'pong', server_timestamp: new Date().toISOString() });
    }
  }

  private async canSubscribe(userId: string, channel: string): Promise<boolean> {
    if (channel === `user:${userId}`) return true;
    if (channel === 'game:rocket:current' || channel === 'game:ball:current') return true;
    const sharedMatch = /^game:(rocket|ball):([0-9a-f-]{36})$/i.exec(channel);
    if (sharedMatch) {
      const [round] = await this.db
        .select({ id: gameRounds.id, game: gameRounds.game })
        .from(gameRounds)
        .where(eq(gameRounds.id, sharedMatch[2]))
        .limit(1);
      return Boolean(round && round.game === sharedMatch[1]);
    }
    const auctionMatch = /^auction:([0-9a-f-]{36})$/i.exec(channel);
    if (auctionMatch) {
      const [auction] = await this.db
        .select({ id: giftAuctions.id })
        .from(giftAuctions)
        .where(eq(giftAuctions.id, auctionMatch[1]))
        .limit(1);
      return Boolean(auction);
    }
    const duelMatch = /^duel:([0-9a-f-]{36})$/i.exec(channel);
    if (!duelMatch) return false;
    const [duel] = await this.db.select().from(duels).where(eq(duels.id, duelMatch[1])).limit(1);
    if (!duel) return false;
    if (duel.creatorUserId === userId || duel.opponentUserId === userId) return true;
    return duel.visibility === 'public' && (duel.uiStatus === 'open' || duel.uiStatus === 'waiting');
  }
}
