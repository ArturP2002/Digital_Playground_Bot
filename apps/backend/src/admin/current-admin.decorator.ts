import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthenticatedAdmin, RequestWithAdmin } from './admin-auth.guard';

export const CurrentAdmin = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedAdmin => {
    const request = context.switchToHttp().getRequest<RequestWithAdmin>();
    if (!request.admin) {
      throw new Error('CurrentAdmin used without AdminAuthGuard');
    }
    return request.admin;
  },
);
