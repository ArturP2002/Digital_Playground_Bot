import { Body, Controller, Get, HttpCode, Inject, Param, Post, Req, UseGuards, ValidationPipe } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { SessionAuthGuard } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.service';
import { ok } from '../common/api';
import { requireUuid } from '../common/query';
import { AdminAuthGuard, type RequestWithAdmin } from './admin-auth.guard';
import { AdminAuthService } from './admin-auth.service';
import { CurrentAdmin } from './current-admin.decorator';
import type { AuthenticatedAdmin } from './admin-auth.service';
import { AdminPermissionGuard } from './admin-permission.guard';
import { AdminLoginDto, AdminTotpDto } from './admin.dto';
import { assertMiniAppAdminAccess, isAdminTelegramId } from './admin-telegram-gate';

@Controller('admin')
export class AdminAuthController {
  constructor(
    @Inject(AdminAuthService) private readonly auth: AdminAuthService,
    @Inject(AuthService) private readonly userAuth: AuthService,
  ) {}

  @Get('access')
  @UseGuards(SessionAuthGuard)
  async access(@CurrentUser() user: AuthenticatedUser) {
    return ok({
      allowed: isAdminTelegramId(user.telegramId),
      telegram_id: user.telegramId,
    });
  }

  @Post('auth/login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(
    @Body(new ValidationPipe({ expectedType: AdminLoginDto, whitelist: true, transform: true }))
    body: AdminLoginDto,
    @Req() req: Request,
  ) {
    await assertMiniAppAdminAccess(req, this.userAuth);
    return ok(
      await this.auth.login(body.email, body.password, {
        ip: req.ip,
        userAgent: req.header('user-agent'),
      }),
    );
  }

  @Post('auth/totp')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async totp(
    @Body(new ValidationPipe({ expectedType: AdminTotpDto, whitelist: true, transform: true }))
    body: AdminTotpDto,
    @Req() req: Request,
  ) {
    await assertMiniAppAdminAccess(req, this.userAuth);
    return ok(
      await this.auth.completeTotp(body.challenge_token, body.code, {
        ip: req.ip,
        userAgent: req.header('user-agent'),
      }),
    );
  }

  @Get('auth/me')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  async me(@CurrentAdmin() admin: AuthenticatedAdmin) {
    return ok({
      id: admin.id,
      email: admin.email,
      roles: admin.roles,
      permissions: admin.permissions,
      totp_enabled: admin.totpEnabled,
      session_id: admin.sessionId,
    });
  }

  @Post('auth/logout')
  @HttpCode(200)
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  async logout(@CurrentAdmin() admin: AuthenticatedAdmin, @Req() req: RequestWithAdmin) {
    return ok(await this.auth.logout(admin, req.ip));
  }

  @Get('auth/sessions')
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  async sessions(@CurrentAdmin() admin: AuthenticatedAdmin) {
    return ok(await this.auth.listSessions(admin.id));
  }

  @Post('auth/sessions/:id/revoke')
  @HttpCode(200)
  @UseGuards(AdminAuthGuard, AdminPermissionGuard)
  async revoke(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Req() req: RequestWithAdmin,
  ) {
    return ok(await this.auth.revokeSession(admin, requireUuid(id, 'id'), req.ip));
  }
}
