import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateStarsOrderDto {
  @IsUUID()
  package_id!: string;
}

export class PreCheckoutDto {
  @Type(() => Number)
  @IsInt()
  telegram_user_id!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(8)
  currency!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  total_amount!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  invoice_payload!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  pre_checkout_query_id?: string;
}

export class SuccessfulPaymentDto {
  @Type(() => Number)
  @IsInt()
  telegram_user_id!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(8)
  currency!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  total_amount!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  invoice_payload!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(256)
  telegram_payment_charge_id!: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  provider_payment_charge_id?: string;

  @IsOptional()
  @IsObject()
  raw_payload?: Record<string, unknown>;
}

export class PaysupportDto {
  @Type(() => Number)
  @IsInt()
  telegram_user_id!: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  username?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  first_name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  message?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  order_ref?: string;
}

export class RefundStarsOrderDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @IsString()
  @IsIn(['finance_admin', 'super_admin'])
  actor?: string;
}
