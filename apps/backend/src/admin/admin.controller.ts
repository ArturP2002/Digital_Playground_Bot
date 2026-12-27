import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { ok } from '../common/api';
import { requireIdempotencyKey, requireUuid } from '../common/query';
import { AdminAuthGuard, type RequestWithAdmin } from './admin-auth.guard';
import { AdminAuthService, type AuthenticatedAdmin } from './admin-auth.service';
import { AdminCatalogService } from './admin-catalog.service';
import { AdminPermissionGuard } from './admin-permission.guard';
import { RequireAdminPermission } from './admin-permission.decorator';
import { AdminInvestigationService } from './admin-investigation.service';
import { AdminQueryService } from './admin-query.service';
import { AdminSpkService } from './admin-spk.service';
import { AdminStarsService } from './admin-stars.service';
import { AdminTonFinanceService } from './admin-ton-finance.service';
import { CurrentAdmin } from './current-admin.decorator';
import {
  AdminCatalogStatusDto,
  AdminCosmeticUpsertDto,
  AdminCreateDto,
  AdminDisableDto,
  AdminGameMaintenanceDto,
  AdminPackageUpsertDto,
  AdminRefundDto,
  AdminSettingUpdateDto,
  AdminSpkAdjustDto,
  AdminSpkConfirmDto,
  AdminTicketUpdateDto,
  AdminTonUnmatchedCreditDto,
  AdminTonUnmatchedRefundDto,
  AdminUserRestrictDto,
} from './admin.dto';

@Controller('admin')
@UseGuards(AdminAuthGuard, AdminPermissionGuard)
export class AdminController {
  constructor(
    @Inject(AdminQueryService) private readonly query: AdminQueryService,
    @Inject(AdminInvestigationService) private readonly investigation: AdminInvestigationService,
    @Inject(AdminSpkService) private readonly spk: AdminSpkService,
    @Inject(AdminCatalogService) private readonly catalog: AdminCatalogService,
    @Inject(AdminStarsService) private readonly stars: AdminStarsService,
    @Inject(AdminTonFinanceService) private readonly tonFinance: AdminTonFinanceService,
    @Inject(AdminAuthService) private readonly auth: AdminAuthService,
  ) {}

  @Get('dashboard')
  @RequireAdminPermission('dashboard.read')
  async dashboard() {
    return ok(await this.query.dashboard());
  }

  @Get('users')
  @RequireAdminPermission('users.read')
  async users(
    @Query('q') q?: string,
    @Query('status') status?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.query.listUsers({ q, status, cursor, limit });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit });
  }

  @Get('users/:id')
  @RequireAdminPermission('users.read')
  async user(@Param('id') id: string) {
    return ok(await this.query.getUser(requireUuid(id, 'id')));
  }

  @Patch('users/:id')
  @RequireAdminPermission('users.write')
  async restrictUser(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: AdminUserRestrictDto, whitelist: true, transform: true }))
    body: AdminUserRestrictDto,
    @Req() req: RequestWithAdmin,
  ) {
    return ok(await this.query.restrictUser(admin, requireUuid(id, 'id'), body.status, body.reason, req.ip));
  }

  @Get('games')
  @RequireAdminPermission('games.read')
  async games() {
    return ok(await this.query.gamesOverview());
  }

  @Get('games/rounds')
  @RequireAdminPermission('games.read')
  async rounds(
    @Query('game') game?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.query.listRounds({ game, cursor, limit });
    return ok(result.items, {
      next_cursor: result.next_cursor,
      limit: result.limit,
      adapter: result.adapter,
    });
  }

  @Get('games/rounds/:id')
  @RequireAdminPermission('games.read')
  async roundInvestigation(@Param('id') id: string) {
    return ok(await this.investigation.getRound(requireUuid(id, 'id')));
  }

  @Post('games/:game/maintenance')
  @HttpCode(200)
  @RequireAdminPermission('games.maintenance')
  async maintenance(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('game') game: string,
    @Body(new ValidationPipe({ expectedType: AdminGameMaintenanceDto, whitelist: true, transform: true }))
    body: AdminGameMaintenanceDto,
    @Req() req: RequestWithAdmin,
  ) {
    return ok(await this.query.setMaintenance(admin, game, body, req.ip));
  }

  @Get('finance/ton')
  @RequireAdminPermission('finance.read')
  async finance() {
    return ok(await this.query.financeSummary());
  }

  @Get('finance/ton/operations')
  @RequireAdminPermission('finance.read')
  async tonOps(
    @Query('kind') kind?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.query.listTonOperations({ kind, cursor, limit });
    return ok(result.items, {
      next_cursor: result.next_cursor,
      limit: result.limit,
      adapter: result.adapter,
    });
  }

  @Get('finance/ton/operations/:id')
  @RequireAdminPermission('finance.read')
  async tonOperationInvestigation(@Param('id') id: string) {
    return ok(await this.investigation.getTonOperation(requireUuid(id, 'id')));
  }

  @Get('finance/ton/unmatched')
  @RequireAdminPermission('finance.read')
  async unmatchedTon() {
    return ok(await this.tonFinance.listUnmatched());
  }

  @Post('finance/ton/unmatched/:id/credit')
  @HttpCode(200)
  @RequireAdminPermission('finance.write')
  async creditUnmatchedTon(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: AdminTonUnmatchedCreditDto, whitelist: true, transform: true }))
    body: AdminTonUnmatchedCreditDto,
    @Req() req: RequestWithAdmin,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.tonFinance.creditUnmatched(admin, requireUuid(id, 'id'), body, req.ip));
  }

  @Post('finance/ton/unmatched/:id/refund-mark')
  @HttpCode(200)
  @RequireAdminPermission('finance.write')
  async refundMarkUnmatchedTon(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: AdminTonUnmatchedRefundDto, whitelist: true, transform: true }))
    body: AdminTonUnmatchedRefundDto,
    @Req() req: RequestWithAdmin,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.tonFinance.markRefund(admin, requireUuid(id, 'id'), body, req.ip));
  }

  @Get('gifts')
  @RequireAdminPermission('gifts.read')
  async gifts(@Query('q') q?: string, @Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    const result = await this.query.listGifts({ q, cursor, limit });
    return ok(result.items, {
      next_cursor: result.next_cursor,
      limit: result.limit,
      adapter: result.adapter,
      unique_ids: true,
    });
  }

  @Get('gifts/:id')
  @RequireAdminPermission('gifts.read')
  async giftInvestigation(@Param('id') id: string) {
    return ok(await this.investigation.getGift(requireUuid(id, 'id')));
  }

  @Get('ops/errors')
  @RequireAdminPermission('dashboard.read')
  async opsErrors() {
    return ok(await this.investigation.listOpsErrors());
  }

  @Get('spk/wallets')
  @RequireAdminPermission('spk.read')
  async wallets(@Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    const result = await this.spk.listWallets({ cursor, limit });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit });
  }

  @Get('spk/users/:id/transactions')
  @RequireAdminPermission('spk.read')
  async spkHistory(
    @Param('id') id: string,
    @Query('type') type?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.spk.listTransactions(requireUuid(id, 'id'), { type, cursor, limit });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit });
  }

  @Get('spk/adjustments')
  @RequireAdminPermission('spk.read')
  async adjustments(
    @Query('status') status?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.spk.listAdjustments({ status, cursor, limit });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit });
  }

  @Post('spk/adjustments')
  @HttpCode(200)
  @RequireAdminPermission('spk.adjust')
  async adjust(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body(new ValidationPipe({ expectedType: AdminSpkAdjustDto, whitelist: true, transform: true }))
    body: AdminSpkAdjustDto,
    @Req() req: RequestWithAdmin,
  ) {
    const key = requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.spk.createAdjustment(admin, body, key, req.ip));
  }

  @Post('spk/adjustments/:id/confirm')
  @HttpCode(200)
  @RequireAdminPermission('spk.adjust')
  async confirmAdjust(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: AdminSpkConfirmDto, whitelist: true, transform: true }))
    body: AdminSpkConfirmDto,
    @Req() req: RequestWithAdmin,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.spk.confirmAdjustment(admin, requireUuid(id, 'id'), body.confirm, req.ip));
  }

  @Post('spk/adjustments/:id/cancel')
  @HttpCode(200)
  @RequireAdminPermission('spk.adjust')
  async cancelAdjust(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Req() req: RequestWithAdmin,
  ) {
    return ok(await this.spk.cancelAdjustment(admin, requireUuid(id, 'id'), req.ip));
  }

  @Get('spk/packages')
  @RequireAdminPermission('spk.catalog', 'spk.read')
  async packages() {
    return ok(await this.catalog.listPackages());
  }

  @Post('spk/packages')
  @HttpCode(200)
  @RequireAdminPermission('spk.catalog')
  async createPackage(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body(new ValidationPipe({ expectedType: AdminPackageUpsertDto, whitelist: true, transform: true }))
    body: AdminPackageUpsertDto,
    @Req() req: RequestWithAdmin,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.catalog.createPackage(admin, body, req.ip));
  }

  @Put('spk/packages/:id')
  @RequireAdminPermission('spk.catalog')
  async updatePackage(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: AdminPackageUpsertDto, whitelist: true, transform: true }))
    body: AdminPackageUpsertDto,
    @Req() req: RequestWithAdmin,
  ) {
    return ok(await this.catalog.updatePackage(admin, requireUuid(id, 'id'), body, req.ip));
  }

  @Post('spk/packages/:id/status')
  @HttpCode(200)
  @RequireAdminPermission('spk.catalog')
  async packageStatus(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: AdminCatalogStatusDto, whitelist: true, transform: true }))
    body: AdminCatalogStatusDto,
    @Req() req: RequestWithAdmin,
  ) {
    return ok(await this.catalog.setPackageStatus(admin, requireUuid(id, 'id'), body.status, req.ip));
  }

  @Get('cosmetics')
  @RequireAdminPermission('spk.catalog', 'spk.read')
  async cosmetics() {
    return ok(await this.catalog.listCosmetics());
  }

  @Post('cosmetics')
  @HttpCode(200)
  @RequireAdminPermission('spk.catalog')
  async createCosmetic(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body(new ValidationPipe({ expectedType: AdminCosmeticUpsertDto, whitelist: true, transform: true }))
    body: AdminCosmeticUpsertDto,
    @Req() req: RequestWithAdmin,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.catalog.createCosmetic(admin, body, req.ip));
  }

  @Put('cosmetics/:id')
  @RequireAdminPermission('spk.catalog')
  async updateCosmetic(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: AdminCosmeticUpsertDto, whitelist: true, transform: true }))
    body: AdminCosmeticUpsertDto,
    @Req() req: RequestWithAdmin,
  ) {
    return ok(await this.catalog.updateCosmetic(admin, requireUuid(id, 'id'), body, req.ip));
  }

  @Post('cosmetics/:id/status')
  @HttpCode(200)
  @RequireAdminPermission('spk.catalog')
  async cosmeticStatus(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: AdminCatalogStatusDto, whitelist: true, transform: true }))
    body: AdminCatalogStatusDto,
    @Req() req: RequestWithAdmin,
  ) {
    return ok(await this.catalog.setCosmeticStatus(admin, requireUuid(id, 'id'), body.status, req.ip));
  }

  @Get('stars/orders')
  @RequireAdminPermission('stars.read')
  async starsOrders(
    @Query('status') status?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.stars.listOrders({ status, cursor, limit });
    return ok(result.items, {
      next_cursor: result.next_cursor,
      limit: result.limit,
      manual_paid_forbidden: true,
    });
  }

  @Get('stars/orders/:id')
  @RequireAdminPermission('stars.read')
  async starsOrder(@Param('id') id: string) {
    return ok(await this.stars.getOrder(requireUuid(id, 'id')));
  }

  @Get('stars/payments')
  @RequireAdminPermission('stars.read')
  async starsPayments(@Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    const result = await this.query.listStarPayments({ cursor, limit });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit });
  }

  @Post('stars/orders/:id/refund')
  @HttpCode(200)
  @RequireAdminPermission('stars.refund')
  async refund(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: AdminRefundDto, whitelist: true, transform: true }))
    body: AdminRefundDto,
    @Req() req: RequestWithAdmin,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.stars.refund(admin, requireUuid(id, 'id'), body.reason, body.confirm, req.ip));
  }

  @Get('support/tickets')
  @RequireAdminPermission('support.read')
  async tickets(
    @Query('status') status?: string,
    @Query('cursor') cursor?: string,
    @Query('limit') limit?: string,
  ) {
    const result = await this.query.listTickets({ status, cursor, limit });
    return ok(result.items, { next_cursor: result.next_cursor, limit: result.limit });
  }

  @Patch('support/tickets/:id')
  @RequireAdminPermission('support.write')
  async updateTicket(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: AdminTicketUpdateDto, whitelist: true, transform: true }))
    body: AdminTicketUpdateDto,
    @Req() req: RequestWithAdmin,
  ) {
    return ok(await this.query.updateTicket(admin, requireUuid(id, 'id'), body.status, req.ip));
  }

  @Get('settings')
  @RequireAdminPermission('settings.read', 'settings.write')
  async settings() {
    return ok(await this.query.listSettings());
  }

  @Put('settings/:key')
  @RequireAdminPermission('settings.write')
  async updateSetting(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('key') key: string,
    @Body(new ValidationPipe({ expectedType: AdminSettingUpdateDto, whitelist: true, transform: true }))
    body: AdminSettingUpdateDto,
    @Req() req: RequestWithAdmin,
  ) {
    return ok(await this.query.updateSetting(admin, key, body.value, body.reason, req.ip));
  }

  @Get('audit')
  @RequireAdminPermission('audit.read')
  async audit(@Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    const result = await this.query.listAudit({ cursor, limit });
    return ok(result.items, {
      next_cursor: result.next_cursor,
      limit: result.limit,
      append_only: true,
    });
  }

  @Get('security/login-log')
  @RequireAdminPermission('audit.read', 'admin.manage')
  async loginLog() {
    return ok(await this.auth.listLoginLog());
  }

  @Get('admins')
  @RequireAdminPermission('admin.manage')
  async admins() {
    return ok(await this.auth.listAdmins());
  }

  @Post('admins')
  @HttpCode(200)
  @RequireAdminPermission('admin.manage')
  async createAdmin(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Body(new ValidationPipe({ expectedType: AdminCreateDto, whitelist: true, transform: true }))
    body: AdminCreateDto,
    @Req() req: RequestWithAdmin,
  ) {
    return ok(await this.auth.createAdmin(body, admin.id, req.ip));
  }

  @Post('admins/:id/disabled')
  @HttpCode(200)
  @RequireAdminPermission('admin.manage')
  async disableAdmin(
    @CurrentAdmin() admin: AuthenticatedAdmin,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: AdminDisableDto, whitelist: true, transform: true }))
    body: AdminDisableDto,
    @Req() req: RequestWithAdmin,
  ) {
    return ok(await this.auth.setDisabled(requireUuid(id, 'id'), body.disabled, admin, req.ip));
  }
}
