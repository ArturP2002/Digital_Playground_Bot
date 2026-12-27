import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  UseGuards,
  ValidationPipe,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { SessionAuthGuard, type RequestWithUser } from '../auth/auth.guard';
import type { AuthenticatedUser } from '../auth/auth.service';
import { ok } from '../common/api';
import { requireIdempotencyKey, requireUuid } from '../common/query';
import {
  CreateGiftAuctionDto,
  CreateGiftBidDto,
  CreateGiftListingDto,
  CreateGiftOfferDto,
  CreateGiftSwapDto,
} from './gifts.dto';
import { MarketplaceService } from './marketplace.service';

@Controller('market')
@UseGuards(SessionAuthGuard)
export class MarketController {
  constructor(@Inject(MarketplaceService) private readonly market: MarketplaceService) {}

  @Get('listings')
  async listings() {
    return ok(await this.market.listActiveListings());
  }

  @Post('listings')
  @HttpCode(200)
  async createListing(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ValidationPipe({ expectedType: CreateGiftListingDto, whitelist: true, transform: true }))
    body: CreateGiftListingDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.market.createListing(current.id, requireUuid(body.gift_id, 'gift_id'), body.price_nanotons));
  }

  @Post('listings/:id/buy')
  @HttpCode(200)
  async buy(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.market.buyListing(current.id, requireUuid(id, 'id')));
  }

  @Post('listings/:id/cancel')
  @HttpCode(200)
  async cancel(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.market.cancelListing(current.id, requireUuid(id, 'id')));
  }

  @Post('offers')
  @HttpCode(200)
  async createOffer(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ValidationPipe({ expectedType: CreateGiftOfferDto, whitelist: true, transform: true }))
    body: CreateGiftOfferDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(
      await this.market.createOffer(current.id, requireUuid(body.listing_id, 'listing_id'), body.amount_nanotons),
    );
  }

  @Post('offers/:id/accept')
  @HttpCode(200)
  async acceptOffer(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.market.acceptOffer(current.id, requireUuid(id, 'id')));
  }

  @Post('offers/:id/decline')
  @HttpCode(200)
  async declineOffer(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.market.declineOffer(current.id, requireUuid(id, 'id')));
  }

  @Post('swaps')
  @HttpCode(200)
  async createSwap(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ValidationPipe({ expectedType: CreateGiftSwapDto, whitelist: true, transform: true }))
    body: CreateGiftSwapDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(
      await this.market.createSwap(
        current.id,
        requireUuid(body.offered_gift_id, 'offered_gift_id'),
        requireUuid(body.requested_gift_id, 'requested_gift_id'),
        body.extra_nanotons,
      ),
    );
  }

  @Post('swaps/:id/accept')
  @HttpCode(200)
  async acceptSwap(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.market.acceptSwap(current.id, requireUuid(id, 'id')));
  }

  @Post('swaps/:id/decline')
  @HttpCode(200)
  async declineSwap(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.market.declineSwap(current.id, requireUuid(id, 'id')));
  }

  @Post('auctions')
  @HttpCode(200)
  async createAuction(
    @CurrentUser() current: AuthenticatedUser,
    @Body(new ValidationPipe({ expectedType: CreateGiftAuctionDto, whitelist: true, transform: true }))
    body: CreateGiftAuctionDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(
      await this.market.createAuction(
        current.id,
        requireUuid(body.gift_id, 'gift_id'),
        body.start_bid_nanotons,
        body.duration_hours,
      ),
    );
  }

  @Post('auctions/:id/bids')
  @HttpCode(200)
  async bid(
    @CurrentUser() current: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ValidationPipe({ expectedType: CreateGiftBidDto, whitelist: true, transform: true }))
    body: CreateGiftBidDto,
    @Req() req: RequestWithUser,
  ) {
    requireIdempotencyKey(req.header('idempotency-key'));
    return ok(await this.market.placeBid(current.id, requireUuid(id, 'id'), body.amount_nanotons));
  }
}
