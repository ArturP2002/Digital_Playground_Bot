import { createHash } from 'node:crypto';
import {
  CallHandler,
  ExecutionContext,
  Inject,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { from, of, throwError } from 'rxjs';
import { catchError, mergeMap } from 'rxjs/operators';
import { ApiException } from './api';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { idempotencyKeys } from '../db/schema';
import type { RequestWithUser } from '../auth/auth.guard';
import type { RequestWithAdmin } from '../admin/admin-auth.guard';

const MUTATING = new Set(['POST', 'PUT', 'PATCH']);
const KEY_TTL_MS = 24 * 60 * 60 * 1000;

function hashRequest(method: string, path: string, body: unknown): string {
  return createHash('sha256')
    .update(method)
    .update('\n')
    .update(path)
    .update('\n')
    .update(JSON.stringify(body ?? {}))
    .digest('hex');
}

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const http = context.switchToHttp();
    const req = http.getRequest<RequestWithUser & RequestWithAdmin>();
    const res = http.getResponse<Response>();
    const key = req.header('idempotency-key')?.trim();

    if (!key || !MUTATING.has(req.method.toUpperCase())) {
      return next.handle();
    }

    if (key.length > 128) {
      throw new ApiException(400, 'HTTP_ERROR', 'Ключ защиты от повтора слишком длинный.');
    }

    const scope = req.admin?.id
      ? `admin:${req.admin.id}`
      : req.user?.id
        ? `user:${req.user.id}`
        : `ip:${req.ip || 'unknown'}`;
    const requestHash = hashRequest(req.method.toUpperCase(), req.originalUrl || req.url, req.body);

    return from(this.begin(scope, key, req.method.toUpperCase(), req.originalUrl || req.url, requestHash)).pipe(
      mergeMap((existing) => {
        if (existing) {
          res.status(existing.status);
          return of(existing.body);
        }

        let handlerSucceeded = false;
        return next.handle().pipe(
          mergeMap((body) => {
            handlerSucceeded = true;
            return from(
              this.completeWithRetry(scope, key, res.statusCode || 200, body).then(() => body),
            );
          }),
          catchError((error) => {
            if (handlerSucceeded) {
              return throwError(() => error);
            }
            return from(this.release(scope, key)).pipe(mergeMap(() => throwError(() => error)));
          }),
        );
      }),
    );
  }

  private async begin(
    scope: string,
    key: string,
    method: string,
    path: string,
    requestHash: string,
  ): Promise<{ status: number; body: unknown } | null> {
    const expiresAt = new Date(Date.now() + KEY_TTL_MS);
    const inserted = await this.db
      .insert(idempotencyKeys)
      .values({
        scope,
        key,
        method,
        path,
        requestHash,
        expiresAt,
      })
      .onConflictDoNothing()
      .returning({ id: idempotencyKeys.id });

    if (inserted.length > 0) {
      return null;
    }

    const [existing] = await this.db
      .select()
      .from(idempotencyKeys)
      .where(and(eq(idempotencyKeys.scope, scope), eq(idempotencyKeys.key, key)))
      .limit(1);

    if (!existing) {
      throw new ApiException(409, 'DUPLICATE_REQUEST', 'Конфликт ключа защиты от повтора.');
    }
    if (existing.expiresAt.getTime() <= Date.now()) {
      await this.db
        .delete(idempotencyKeys)
        .where(and(eq(idempotencyKeys.scope, scope), eq(idempotencyKeys.key, key)));
      return this.begin(scope, key, method, path, requestHash);
    }
    if (existing.requestHash !== requestHash) {
      throw new ApiException(
        409,
        'DUPLICATE_REQUEST',
        'Ключ защиты от повтора уже использован с другим телом запроса.',
      );
    }
    if (existing.responseStatus == null) {
      throw new ApiException(409, 'DUPLICATE_REQUEST', 'Запрос с этим ключом защиты от повтора ещё выполняется.');
    }

    return { status: existing.responseStatus, body: existing.responseBody };
  }

  private async complete(scope: string, key: string, status: number, body: unknown) {
    await this.db
      .update(idempotencyKeys)
      .set({ responseStatus: status, responseBody: body })
      .where(and(eq(idempotencyKeys.scope, scope), eq(idempotencyKeys.key, key)));
  }

  private async completeWithRetry(scope: string, key: string, status: number, body: unknown) {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await this.complete(scope, key, status, body);
        return;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }

  private async release(scope: string, key: string) {
    await this.db
      .delete(idempotencyKeys)
      .where(and(eq(idempotencyKeys.scope, scope), eq(idempotencyKeys.key, key)));
  }
}
