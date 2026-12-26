import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SessionAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
import { ApiException, ok } from '../common/api';
import { UsersService } from './users.service';

@Controller()
export class MeController {
  constructor(@Inject(UsersService) private readonly usersService: UsersService) {}

  @Get('me')
  @UseGuards(SessionAuthGuard)
  async me(@CurrentUser() current: AuthenticatedUser) {
    const profile = await this.usersService.getProfile(current.id);
    if (!profile) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Пользователь сессии не найден.');
    }

    const { user, wallet } = profile;
    return ok({
      id: user.id,
      telegram_id: user.telegramId,
      username: user.username,
      first_name: user.firstName,
      last_name: user.lastName,
      display_name: user.displayName,
      photo_url: user.photoUrl,
      language_code: user.languageCode,
      is_premium: user.isPremium,
      wallet: {
        spk_balance: wallet?.balance ?? 0,
      },
    });
  }
}
