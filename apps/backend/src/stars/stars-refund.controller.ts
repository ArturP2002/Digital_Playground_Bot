import { Body, Controller, HttpCode, Inject, Param, Post, UseGuards, ValidationPipe } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ok } from '../common/api';
import { requireUuid } from '../common/query';
import { StarsRefundGuard } from './stars-refund.guard';
import { RefundStarsOrderDto } from './stars.dto';
import { StarsService } from './stars.service';

@Controller('internal/stars')
@UseGuards(StarsRefundGuard)
@SkipThrottle()
export class StarsRefundController {
  constructor(@Inject(StarsService) private readonly starsService: StarsService) {}

  @Post('orders/:id/refund')
  @HttpCode(200)
  async refund(
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: RefundStarsOrderDto, whitelist: true, transform: true }))
    body: RefundStarsOrderDto,
  ) {
    return ok(
      await this.starsService.refundOrder(requireUuid(id, 'id'), {
        reason: body.reason,
        actor: body.actor ?? 'refund_token',
      }),
    );
  }
}
