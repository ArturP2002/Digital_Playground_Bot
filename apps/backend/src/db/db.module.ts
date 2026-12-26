import { Global, Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import type { Sql } from 'postgres';
import { createDb, type Database } from './client';

export const DATABASE = Symbol('DATABASE');
export const DATABASE_SQL = Symbol('DATABASE_SQL');

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_SQL,
      useFactory: () => createDb(),
    },
    {
      provide: DATABASE,
      useFactory: (created: ReturnType<typeof createDb>): Database => created.db,
      inject: [DATABASE_SQL],
    },
  ],
  exports: [DATABASE],
})
export class DbModule implements OnModuleDestroy {
  constructor(@Inject(DATABASE_SQL) private readonly created: ReturnType<typeof createDb>) {}

  async onModuleDestroy() {
    await (this.created.sql as Sql).end({ timeout: 5 });
  }
}
