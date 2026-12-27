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
import { BallService } from './ball.service';
import { BallStakeDto, RocketStakeDto } from './games.dto';
import { RocketService } from './rocket.service';
import { RoundFairnessService } from './round-fairness.service';

@Controller()
@UseGuards(SessionAuthGuard)
export class GamesController {
  constructor(
    @Inject(RocketService) private readonly rocket: RocketService,
    @Inject(BallService) private readonly ball: BallService,
    @Inject(RoundFairnessService) private readonly fairness: RoundFairnessService,
  ) {}

  @SkipThrottle()
  @Get('games/rocket/rounds/current')
  async rocketCurrent(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.rocket.current(current.id));
  }

  @SkipThrottle()
  @Get('games/rocket/rounds/:id')
  async rocketRound(@CurrentUser() current: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.rocket.getRound(current.id, requireUuid(id, 'id')));
  }

  @SkipThrottle()
  @Get('games/rocket/history')
  async rocketHistory(
    @CurrentUser() current: AuthenticatedUser,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.rocket.history(current.id, { cursor, limit });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit });
  }

  @Post('games/rocket/rounds/:id/stakes')
  @HttpCode(200)
  async rocketStake(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: RocketStakeDto, whitelist: true, transform: true }))
    body: RocketStakeDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.rocket.stake(current.id, requireUuid(id, 'id'), body.stake_nanotons));
  }

  @Post('games/rocket/rounds/:id/stakes/cancel')
  @HttpCode(200)
  async rocketCancel(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.rocket.cancelStake(current.id, requireUuid(id, 'id')));
  }

  @Post('games/rocket/rounds/:id/cashout')
  @HttpCode(200)
  async rocketCashout(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.rocket.cashout(current.id, requireUuid(id, 'id')));
  }

  @SkipThrottle()
  @Get('games/ball/rounds/current')
  async ballCurrent(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.ball.current(current.id));
  }

  @SkipThrottle()
  @Get('games/ball/rounds/:id')
  async ballRound(@CurrentUser() current: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.ball.getRound(current.id, requireUuid(id, 'id')));
  }

  @SkipThrottle()
  @Get('games/ball/history')
  async ballHistory(
    @CurrentUser() current: AuthenticatedUser,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.ball.history(current.id, { cursor, limit });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit });
  }

  @Post('games/ball/rounds/:id/stakes')
  @HttpCode(200)
  async ballStake(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: BallStakeDto, whitelist: true, transform: true }))
    body: BallStakeDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(
      await this.ball.stake(
        current.id,
        requireUuid(id, 'id'),
        body.sectors,
        body.stake_per_sector_nanotons,
      ),
    );
  }

  @Post('games/ball/rounds/:id/stakes/cancel')
  @HttpCode(200)
  async ballCancel(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.ball.cancelStake(current.id, requireUuid(id, 'id')));
  }

  @SkipThrottle()
  @Get('rounds/:id/fairness')
  async roundFairness(@CurrentUser() current: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.fairness.fairness(current.id, requireUuid(id, 'id')));
  }
}
