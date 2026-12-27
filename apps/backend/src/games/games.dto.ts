import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsString, Matches, Max, Min } from 'class-validator';

const NANOTONS_RE = /^(0|[1-9][0-9]*)$/;

export class RocketStakeDto {
  @IsString()
  @Matches(NANOTONS_RE, { message: 'stake_nanotons must be an integer nanotons string' })
  stake_nanotons!: string;
}

export class BallStakeDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(6)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(6, { each: true })
  sectors!: number[];

  @IsString()
  @Matches(NANOTONS_RE, { message: 'stake_per_sector_nanotons must be an integer nanotons string' })
  stake_per_sector_nanotons!: string;
}
