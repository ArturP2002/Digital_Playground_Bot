import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const NANOTONS_RE = /^(0|[1-9][0-9]*)$/;

export class CreateDepositDto {
  @IsString()
  @Matches(NANOTONS_RE, { message: 'amount_nanotons must be an integer nanotons string' })
  amount_nanotons!: string;

  @IsOptional()
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  from_address?: string;
}

export class CreateWithdrawalDto {
  @IsString()
  @Matches(NANOTONS_RE, { message: 'amount_nanotons must be an integer nanotons string' })
  amount_nanotons!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  destination_address!: string;
}

export class LinkTonConnectDto {
  @IsString()
  @MinLength(10)
  @MaxLength(128)
  address!: string;
}
