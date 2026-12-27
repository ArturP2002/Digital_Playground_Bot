import { IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

const NANOTONS_RE = /^(0|[1-9][0-9]*)$/;
const UNIQUE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{1,127}$/;

export class CreateGiftDepositDto {
  @IsString()
  @Matches(UNIQUE_RE, { message: 'telegram_unique_id must be a unique gift slug' })
  telegram_unique_id!: string;
}

export class CreateGiftListingDto {
  @IsString()
  gift_id!: string;

  @IsString()
  @Matches(NANOTONS_RE, { message: 'price_nanotons must be an integer nanotons string' })
  price_nanotons!: string;
}

export class CreateGiftOfferDto {
  @IsString()
  listing_id!: string;

  @IsString()
  @Matches(NANOTONS_RE, { message: 'amount_nanotons must be an integer nanotons string' })
  amount_nanotons!: string;
}

export class CreateGiftSwapDto {
  @IsString()
  offered_gift_id!: string;

  @IsString()
  requested_gift_id!: string;

  @IsOptional()
  @IsString()
  @Matches(NANOTONS_RE, { message: 'extra_nanotons must be an integer nanotons string' })
  extra_nanotons?: string;
}

export class CreateGiftAuctionDto {
  @IsString()
  gift_id!: string;

  @IsString()
  @Matches(NANOTONS_RE, { message: 'start_bid_nanotons must be an integer nanotons string' })
  start_bid_nanotons!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(168)
  duration_hours?: number;
}

export class CreateGiftBidDto {
  @IsString()
  @Matches(NANOTONS_RE, { message: 'amount_nanotons must be an integer nanotons string' })
  amount_nanotons!: string;
}
