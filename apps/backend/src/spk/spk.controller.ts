import { Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SessionAuthGuard } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
import { ok } from '../common/api';
import { SpkService } from './spk.service';

@Controller('spk')
@UseGuards(SessionAuthGuard)
export class SpkController {
  constructor(@Inject(SpkService) private readonly spkService: SpkService) {}

  @Get('wallet')
  async wallet(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.spkService.getWallet(current.id));
  }

  @Get('transactions')
  async transactions(
    @CurrentUser() current: AuthenticatedUser,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('type') type?: string,
  ) {
    const result = await this.spkService.listTransactions(current.id, { cursor, limit, type });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit });
  }

  @Get('packages')
  async packages() {
    return ok(await this.spkService.listPackages());
  }
}
