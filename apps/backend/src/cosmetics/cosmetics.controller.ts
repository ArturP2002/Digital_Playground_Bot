import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SessionAuthGuard, type RequestWithUser } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
import { ApiException, ok } from '../common/api';
import { requireIdempotencyKey, requireUuid, UUID_RE } from '../common/query';
import { CosmeticsService } from './cosmetics.service';

@Controller('cosmetics')
@UseGuards(SessionAuthGuard)
export class CosmeticsController {
  constructor(@Inject(CosmeticsService) private readonly cosmeticsService: CosmeticsService) {}

  @Get()
  async list(@CurrentUser() current: AuthenticatedUser, @Query('slot') slot?: string) {
    return ok(await this.cosmeticsService.listCatalog(current.id, slot));
  }

  @Get('my')
  async my(@CurrentUser() current: AuthenticatedUser) {
    return ok(await this.cosmeticsService.listInventory(current.id));
  }

  @Get(':id')
  async getOne(@CurrentUser() current: AuthenticatedUser, @Param('id') id: string) {
    return ok(await this.cosmeticsService.getCatalogItem(current.id, requireUuid(id, 'id')));
  }

  @Post(':id/purchase')
  @HttpCode(200)
  async purchase(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    const itemId = requireUuid(id, 'id');
    const key = requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.cosmeticsService.purchase(current.id, itemId, key));
  }

  @Put('equipment/:slot')
  async equip(
    @CurrentUser() current: AuthenticatedUser,
    @Param('slot') slot: string,
    @Body() body: { item_id?: unknown },
  ) {
    if (!body || typeof body !== 'object' || !('item_id' in body)) {
      throw new ApiException(400, 'HTTP_ERROR', 'Поле идентификатора предмета обязательно.');
    }
    let itemId: string | null;
    if (body.item_id === null) {
      itemId = null;
    } else if (typeof body.item_id === 'string' && UUID_RE.test(body.item_id)) {
      itemId = body.item_id;
    } else {
      throw new ApiException(400, 'HTTP_ERROR', 'Поле идентификатора предмета должно быть корректным идентификатором или пустым.');
    }
    return ok(await this.cosmeticsService.setEquipment(current.id, slot, itemId));
  }
}
