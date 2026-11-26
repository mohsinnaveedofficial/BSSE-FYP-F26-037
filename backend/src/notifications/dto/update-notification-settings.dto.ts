import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { IncidentSeverity } from '../../incidents/enums/incident-severity.enum';

export class UpdateNotificationSettingsDto {
  @IsOptional()
  @IsBoolean()
  telegramEnabled?: boolean;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  )
  @IsString()
  @Matches(/^-?\d+$/, {
    message: 'telegramChatId must be a valid numeric Telegram chat ID',
  })
  telegramChatId?: string | null;

  @IsOptional()
  @IsBoolean()
  emailEnabled?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsEmail({}, { each: true })
  extraEmailRecipients?: string[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(10080)
  cooldownMinutes?: number;

  @IsOptional()
  @IsEnum(IncidentSeverity)
  minSeverity?: IncidentSeverity;
}
