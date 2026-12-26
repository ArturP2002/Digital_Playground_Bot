import { Inject, Injectable } from '@nestjs/common';
import type { Database } from '../db/client';
import { DATABASE } from '../db/db.module';
import { adminAuditLog } from '../db/schema';
import type { DbTransaction } from '../db/tx';

export interface AuditInput {
  adminUserId: string | null;
  action: string;
  resource: string;
  resourceId?: string | null;
  payload?: Record<string, unknown>;
  ip?: string | null;
}

@Injectable()
export class AdminAuditService {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async record(input: AuditInput, tx?: DbTransaction): Promise<void> {
    const executor = tx ?? this.db;
    await executor.insert(adminAuditLog).values({
      adminUserId: input.adminUserId,
      action: input.action,
      resource: input.resource,
      resourceId: input.resourceId ?? null,
      payload: input.payload ?? {},
      ip: input.ip ?? null,
    });
  }
}
