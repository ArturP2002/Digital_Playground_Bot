import { Controller, Get, Inject } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { ok } from './common/api';
import type { Database } from './db/client';
import { DATABASE } from './db/db.module';

@Controller()
export class HealthController {
  constructor(@Inject(DATABASE) private readonly db: Database) {}

  @Get('health')
  async getHealth() {
    await this.db.execute(sql`select 1`);
    return ok({
      status: 'ok',
      service: 'digital-playground-backend',
      timestamp: new Date().toISOString(),
    });
  }
}
