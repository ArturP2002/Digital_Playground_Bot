import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SessionAuthGuard, type RequestWithUser } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
import { ok } from '../common/api';
import { requireIdempotencyKey, requireUuid } from '../common/query';
import { GiftCustodyService } from './gift-custody.service';
import { CreateGiftDepositDto } from './gifts.dto';
import { MarketplaceService } from './marketplace.service';

@Controller()
@UseGuards(SessionAuthGuard)
export class GiftsController {
  constructor(
    @Inject(GiftCustodyService) private readonly custody: GiftCustodyService,
    @Inject(MarketplaceService) private readonly market: MarketplaceService,
  ) {}

  @Get('gifts/custody')
  async custodyStatus() {
    return ok(await this.custody.custodyStatus());
  }

  @Get('gifts/inventory')
  async inventory(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.custody.listInventory(current.id));
  }

  @Get('gifts/market')
  async marketSnapshot(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.market.snapshot(current.id));
  }

  @Get('gifts')
  async catalog(
    @CurrentUser() current: AuthenticatedUser,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.custody.listCatalog({ cursor, limit });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit, viewer: current.id });
  }

  @Post('gifts/deposits')
  @HttpCode(200)
  async createDeposit(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ValidationPipe({ expectedType: CreateGiftDepositDto, whitelist: true, transform: true }))
    body: CreateGiftDepositDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.custody.createDeposit(current.id, body.telegram_unique_id));
  }

  @Get('gifts/deposits/:id')
  async getDeposit(@CurrentUser() current: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.custody.getDeposit(current.id, requireUuid(id, 'id')));
  }

  @Post('gifts/deposits/:id/cancel')
  @HttpCode(200)
  async cancelDeposit(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.custody.cancelDeposit(current.id, requireUuid(id, 'id')));
  }

  @Get('gifts/withdrawals')
  async listWithdrawals(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.custody.listWithdrawals(current.id));
  }

  @Get('gifts/withdrawals/:id')
  async getWithdrawal(@CurrentUser() current: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.custody.getWithdrawal(current.id, requireUuid(id, 'id')));
  }

  @Post('gifts/withdrawals/:id/cancel')
  @HttpCode(200)
  async cancelWithdrawal(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.custody.cancelWithdrawal(current.id, requireUuid(id, 'id')));
  }

  @Post('gifts/:id/withdrawals')
  @HttpCode(200)
  async withdraw(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.custody.requestWithdrawal(current.id, requireUuid(id, 'id')));
  }

  @Get('gifts/:id')
  async gift(@CurrentUser() current: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.custody.getGift(current.id, requireUuid(id, 'id')));
  }
}
