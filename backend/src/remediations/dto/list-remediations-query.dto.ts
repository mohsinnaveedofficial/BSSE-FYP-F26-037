import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { RemediationStatus } from '../enums/remediation.enums';

export class ListRemediationsQueryDto {
  @IsOptional()
  @IsEnum(RemediationStatus)
  status?: RemediationStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  perPage?: number;
}
