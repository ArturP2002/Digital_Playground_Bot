import { Body, Controller, Inject, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { ApiException, ok } from '../common/api';
import { AuthService } from './auth.service';
import { TelegramAuthDto } from './auth.dto';
import { MAX_INIT_DATA_LENGTH } from './telegram-init-data';

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post('telegram')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async telegram(@Body() body: TelegramAuthDto, @Req() req: Request) {
    if (!body || typeof body.initData !== 'string' || body.initData.trim().length === 0) {
      throw new ApiException(400, 'INVALID_SIGNATURE', 'Данные Telegram обязательны.');
    }
    if (body.initData.length > MAX_INIT_DATA_LENGTH) {
      throw new ApiException(400, 'INVALID_PAYLOAD', 'Данные Telegram слишком длинные.');
    }

    const session = await this.authService.authenticateTelegram(body.initData, {
      ip: req.ip,
      userAgent: req.header('user-agent'),
    });
    return ok(session);
  }
}
