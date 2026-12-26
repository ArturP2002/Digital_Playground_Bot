import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ApiException } from '../common/api';
import { AuthService, type AuthenticatedUser } from './auth.service';

export interface RequestWithUser extends Request {
  user?: AuthenticatedUser;
}

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const header = request.header('authorization') || '';
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Требуется токен сессии.');
    }

    request.user = await this.authService.resolveSession(match[1].trim());
    return true;
  }
}
