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
import { SkipThrottle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/current-user.decorator';
import { SessionAuthGuard, type RequestWithUser } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
import { ok } from '../common/api';
import { requireIdempotencyKey, requireUuid } from '../common/query';
import { CreateDuelDto, JoinDuelDto } from './duel.dto';
import { DuelService } from './duel.service';

@Controller()
@UseGuards(SessionAuthGuard)
export class DuelController {
  constructor(@Inject(DuelService) private readonly duels: DuelService) {}

  @SkipThrottle()
  @Get('duels')
  async listPublic(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.duels.listPublic(current.id));
  }

  @SkipThrottle()
  @Get('duels/mine')
  async listMine(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.duels.listMine(current.id));
  }

  @SkipThrottle()
  @Get('duels/history')
  async history(
    @CurrentUser() current: AuthenticatedUser,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.duels.history(current.id, { cursor, limit });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit });
  }

  @SkipThrottle()
  @Get('duels/invite/:token')
  async byInvite(@CurrentUser() current: AuthenticatedUser, @Param('token') token: string) {
    return ok(await this.duels.getByInvite(current.id, token));
  }

  @SkipThrottle()
  @Get('duels/:id')
  async getOne(@CurrentUser() current: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.duels.getDuel(current.id, requireUuid(id, 'id')));
  }

  @Post('duels')
  @HttpCode(200)
  async create(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ValidationPipe({ expectedType: CreateDuelDto, whitelist: true, transform: true }))
    body: CreateDuelDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.duels.create(current.id, body.stake_nanotons, body.visibility));
  }

  @Post('duels/:id/join')
  @HttpCode(200)
  async join(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: JoinDuelDto, whitelist: true, transform: true }))
    body: JoinDuelDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.duels.join(current.id, requireUuid(id, 'id'), body.stake_nanotons, body.invitation_token));
  }

  @Post('duels/:id/confirm')
  @HttpCode(200)
  async confirm(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.duels.confirm(current.id, requireUuid(id, 'id')));
  }

  @Post('duels/:id/cancel')
  @HttpCode(200)
  async cancel(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.duels.cancel(current.id, requireUuid(id, 'id')));
  }

}
