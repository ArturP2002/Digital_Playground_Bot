import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SessionAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
import { ok } from '../common/api';
import { ProfileService } from './profile.service';

@Controller()
@UseGuards(SessionAuthGuard)
export class ProfileController {
  constructor(@Inject(ProfileService) private readonly profile: ProfileService) {}

  @Get('profile/stats')
  async stats(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.profile.stats(current.id));
  }

  @Get('profile/history')
  async history(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.profile.history(current.id));
  }

  @Get('profile/leaderboard')
  async leaderboard(@CurrentUser() current: AuthenticatedUser, @Query('period') period?: string) {
    return ok(await this.profile.leaderboard(current.id, period));
  }
}
