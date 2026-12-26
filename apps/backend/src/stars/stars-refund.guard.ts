import { timingSafeEqual } from 'node:crypto';
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ApiException } from '../common/api';

@Injectable()
export class StarsRefundGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expected = process.env.STARS_REFUND_TOKEN?.trim();
    if (!expected) {
      throw new ApiException(500, 'INTERNAL_ERROR', 'Токен возврата Stars не задан на сервере.');
    }

    const request = context.switchToHttp().getRequest<Request>();
    const header = request.header('x-stars-refund-token') || '';
    const provided = header.trim();
    if (!provided || !safeEqual(provided, expected)) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Токен возврата недействителен.');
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
