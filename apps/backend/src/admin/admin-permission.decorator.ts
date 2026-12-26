import { SetMetadata } from '@nestjs/common';
import type { AdminPermission } from './admin.constants';

export const ADMIN_PERMISSION_KEY = 'admin_permission';

export const RequireAdminPermission = (...permissions: AdminPermission[]) =>
  SetMetadata(ADMIN_PERMISSION_KEY, permissions);
