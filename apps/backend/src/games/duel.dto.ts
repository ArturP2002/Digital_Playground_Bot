import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const NANOTONS_RE = /^(0|[1-9][0-9]*)$/;

export class CreateDuelDto {
  @IsString()
  @Matches(NANOTONS_RE, { message: 'amount_nanotons must be an integer nanotons string' })
  stake_nanotons!: string;

  @IsIn(['public', 'private'])
  visibility!: 'public' | 'private';
}

export class JoinDuelDto {
  @IsString()
  @Matches(NANOTONS_RE, { message: 'amount_nanotons must be an integer nanotons string' })
  stake_nanotons!: string;

  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  invitation_token?: string;
}
