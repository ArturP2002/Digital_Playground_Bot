import { IsString, MaxLength, MinLength } from 'class-validator';
import { MAX_INIT_DATA_LENGTH } from './telegram-init-data';

export class TelegramAuthDto {
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_INIT_DATA_LENGTH)
  initData!: string;
}
