import { timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ApiException } from '../common/api';

@Injectable()
export class InternalTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = process.env.INTERNAL_API_TOKEN?.trim();
    if (!expected) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Внутренний токен API не задан на сервере.');
    }

    const request = context.switchToHttp().getRequest<Request>();
    const header = request.header('x-internal-token') || request.header('authorization') || '';
    const provided = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : header.trim();
    if (!provided || !safeEqual(provided, expected)) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Внутренний токен недействителен.');
    }
    return true;
  }
}

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}
