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
import { CreateStarsOrderDto } from './stars.dto';
import { StarsService } from './stars.service';

@Controller('stars')
@UseGuards(SessionAuthGuard)
export class StarsController {
  constructor(@Inject(StarsService) private readonly starsService: StarsService) {}

  @Post('orders')
  @HttpCode(200)
  async createOrder(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ValidationPipe({ expectedType: CreateStarsOrderDto, whitelist: true, transform: true }))
    body: CreateStarsOrderDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.starsService.createOrder(current.id, body.package_id));
  }

  @Post('invoices')
  @HttpCode(200)
  async createInvoice(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ValidationPipe({ expectedType: CreateStarsOrderDto, whitelist: true, transform: true }))
    body: CreateStarsOrderDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.starsService.createOrder(current.id, body.package_id));
  }

  @Get('orders')
  async listOrders(
    @CurrentUser() current: AuthenticatedUser,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.starsService.listOrders(current.id, { cursor, limit });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit });
  }

  @Get('orders/:id')
  async getOrder(@CurrentUser() current: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.starsService.getOrder(current.id, requireUuid(id, 'id')));
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  async cancelOrder(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.starsService.cancelOrder(current.id, requireUuid(id, 'id')));
  }
}
