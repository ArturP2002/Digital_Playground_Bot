import { Controller, Get, HttpCode, Inject, Param, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SessionAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
import { ok } from '../common/api';
import { requireUuid } from '../common/query';
import { NotificationsService } from './notifications.service';

@Controller('notifications')
@UseGuards(SessionAuthGuard)
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}

  @Get()
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('filter') filter?: string,
  ) {
    const result = await this.notifications.list(user.id, { cursor, limit, filter });
    return ok(result.items, {
      next_cursor: result.next_cursor,
      limit: result.limit,
      unread_count: result.unread_count,
    });
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.notifications.get(user.id, requireUuid(id, 'id')));
  }

  @Post('read-all')
  @HttpCode(200)
  async readAll(@CurrentUser() user: AuthenticatedUser) {
    return ok(await this.notifications.markAllRead(user.id));
  }

  @Post(':id/read')
  @HttpCode(200)
  async read(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.notifications.markRead(user.id, requireUuid(id, 'id')));
  }
}
