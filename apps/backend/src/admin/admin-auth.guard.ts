import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service';
import { ApiException } from '../common/api';
import { AdminAuthService, type AuthenticatedAdmin } from './admin-auth.service';
import { assertMiniAppAdminAccess } from './admin-telegram-gate';

export type { AuthenticatedAdmin };

export interface RequestWithAdmin extends Request {
  admin?: AuthenticatedAdmin;
}

@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(
    @Inject(AdminAuthService) private readonly authService: AdminAuthService,
    @Inject(AuthService) private readonly userAuth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithAdmin>();
    await assertMiniAppAdminAccess(request, this.userAuth);
    const header = request.header('authorization') || '';
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Требуется токен сессии администратора.');
    }

    request.admin = await this.authService.resolveSession(match[1].trim());
    return true;
  }
}
