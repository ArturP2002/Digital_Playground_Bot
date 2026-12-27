import { Type } from 'class-transformer';
import {
  Allow,
  IsBoolean,
  IsDefined,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { COSMETIC_SLOTS } from '../spk/spk.constants';

export class AdminLoginDto {
  @IsEmail()
  @MaxLength(180)
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(200)
  password!: string;
}

export class AdminTotpDto {
  @IsString()
  @MinLength(16)
  @MaxLength(512)
  challenge_token!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(8)
  code!: string;
}

export class AdminUserRestrictDto {
  @IsIn(['active', 'restricted'])
  status!: 'active' | 'restricted';

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AdminGameMaintenanceDto {
  @IsBoolean()
  enabled!: boolean;

  @IsBoolean()
  stop_new_rounds!: boolean;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class AdminSpkAdjustDto {
  @IsUUID()
  user_id!: string;

  @IsIn(['credit', 'debit'])
  direction!: 'credit' | 'debit';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  amount!: number;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @IsBoolean()
  confirm!: boolean;
}

export class AdminSpkConfirmDto {
  @IsBoolean()
  confirm!: boolean;
}

export class AdminPackageUpsertDto {
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  sku!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  spk_amount!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  stars_price!: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  image_url?: string;

  @IsOptional()
  @IsBoolean()
  is_featured?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sort_order?: number;
}

export class AdminCosmeticUpsertDto {
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  slug!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsIn([...COSMETIC_SLOTS])
  slot!: (typeof COSMETIC_SLOTS)[number];

  @Type(() => Number)
  @IsInt()
  @Min(0)
  price_spk!: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  asset_url?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sort_order?: number;
}

export class AdminCatalogStatusDto {
  @IsIn(['draft', 'published', 'archived'])
  status!: 'draft' | 'published' | 'archived';
}

export class AdminRefundDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @IsBoolean()
  confirm!: boolean;
}

export class AdminTicketUpdateDto {
  @IsIn(['open', 'pending', 'closed'])
  status!: 'open' | 'pending' | 'closed';
}

export class AdminSettingUpdateDto {
  @Allow()
  @IsDefined()
  value!: unknown;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class AdminCreateDto {
  @IsEmail()
  @MaxLength(180)
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(200)
  password!: string;

  @IsIn(['super_admin', 'finance_admin', 'moderator', 'support'])
  role!: 'super_admin' | 'finance_admin' | 'moderator' | 'support';
}

export class AdminDisableDto {
  @IsBoolean()
  disabled!: boolean;
}

export class AdminTonUnmatchedCreditDto {
  @IsUUID()
  user_id!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @IsBoolean()
  confirm!: boolean;
}

export class AdminTonUnmatchedRefundDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @IsBoolean()
  confirm!: boolean;
}
