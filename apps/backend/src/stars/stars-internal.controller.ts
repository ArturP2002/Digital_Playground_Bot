import { Body, Controller, HttpCode, Inject, Post, UseGuards, ValidationPipe } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ok } from '../common/api';
import { InternalTokenGuard } from './stars-internal.guard';
import { PaysupportDto, PreCheckoutDto, SuccessfulPaymentDto } from './stars.dto';
import { StarsService } from './stars.service';

@Controller('internal/stars')
@UseGuards(InternalTokenGuard)
@SkipThrottle()
export class StarsInternalController {
  constructor(@Inject(StarsService) private readonly starsService: StarsService) {}

  @Post('pre-checkout')
  @HttpCode(200)
  async preCheckout(
    @Body(new ValidationPipe({ expectedType: PreCheckoutDto, whitelist: true, transform: true }))
    body: PreCheckoutDto,
  ) {
    return ok(
      await this.starsService.handlePreCheckout({
        telegramUserId: body.telegram_user_id,
        currency: body.currency,
        totalAmount: body.total_amount,
        invoicePayload: body.invoice_payload,
        preCheckoutQueryId: body.pre_checkout_query_id,
      }),
    );
  }

  @Post('successful-payment')
  @HttpCode(200)
  async successfulPayment(
    @Body(new ValidationPipe({ expectedType: SuccessfulPaymentDto, whitelist: true, transform: true }))
    body: SuccessfulPaymentDto,
  ) {
    return ok(
      await this.starsService.applySuccessfulPayment({
        telegramUserId: body.telegram_user_id,
        currency: body.currency,
        totalAmount: body.total_amount,
        invoicePayload: body.invoice_payload,
        telegramPaymentChargeId: body.telegram_payment_charge_id,
        providerPaymentChargeId: body.provider_payment_charge_id,
        rawPayload: body.raw_payload,
      }),
    );
  }

  @Post('paysupport')
  @HttpCode(200)
  async paysupport(
    @Body(new ValidationPipe({ expectedType: PaysupportDto, whitelist: true, transform: true }))
    body: PaysupportDto,
  ) {
    return ok(
      await this.starsService.createPaysupportTicket({
        telegramUserId: body.telegram_user_id,
        username: body.username,
        firstName: body.first_name,
        message: body.message,
        orderRef: body.order_ref,
      }),
    );
  }
}
