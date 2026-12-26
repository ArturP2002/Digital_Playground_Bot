import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiException } from '../common/api';
import type { RequestWithAdmin } from './admin-auth.guard';
import type { AdminPermission } from './admin.constants';
import { ADMIN_PERMISSION_KEY } from './admin-permission.decorator';

@Injectable()
export class AdminPermissionGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<AdminPermission[] | undefined>(ADMIN_PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<RequestWithAdmin>();
    if (!request.admin) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Требуется сессия администратора.');
    }
    if (!required || required.length === 0) {
      return true;
    }
    const allowed = required.some((permission) => request.admin?.permissions.includes(permission));
    if (!allowed) {
      throw new ApiException(403, 'FORBIDDEN', 'Недостаточно прав для этого действия.');
    }
    return true;
  }
}
