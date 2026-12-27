import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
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
import { CreateDepositDto, CreateWithdrawalDto, LinkTonConnectDto } from './wallet.dto';
import { WalletService } from './wallet.service';

@Controller('wallet')
@UseGuards(SessionAuthGuard)
export class WalletController {
  constructor(@Inject(WalletService) private readonly wallet: WalletService) {}

  @Get('balances')
  async balances(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.wallet.getBalances(current.id));
  }

  @Put('ton-connect')
  async link(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ValidationPipe({ expectedType: LinkTonConnectDto, whitelist: true, transform: true }))
    body: LinkTonConnectDto,
  ) {
    return ok(await this.wallet.linkTonConnect(current.id, body.address));
  }

  @Delete('ton-connect')
  async unlink(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.wallet.unlinkTonConnect(current.id));
  }

  @Post('deposits')
  @HttpCode(200)
  async createDeposit(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ValidationPipe({ expectedType: CreateDepositDto, whitelist: true, transform: true }))
    body: CreateDepositDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.wallet.createDeposit(current.id, body.amount_nanotons, body.from_address));
  }

  @Get('deposits/:id')
  async getDeposit(@CurrentUser() current: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.wallet.getDeposit(current.id, requireUuid(id, 'id')));
  }

  @Post('withdrawals')
  @HttpCode(200)
  async createWithdrawal(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ValidationPipe({ expectedType: CreateWithdrawalDto, whitelist: true, transform: true }))
    body: CreateWithdrawalDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.wallet.createWithdrawal(current.id, body.amount_nanotons, body.destination_address));
  }

  @Get('withdrawals/:id')
  async getWithdrawal(@CurrentUser() current: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.wallet.getWithdrawal(current.id, requireUuid(id, 'id')));
  }

  @Get('operations')
  async operations(
    @CurrentUser() current: AuthenticatedUser,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
    @Query('kind') kind?: string,
  ) {
    const result = await this.wallet.listOperations(current.id, { cursor, limit, kind });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit });
  }
}
