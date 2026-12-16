import { Type } from 'class-transformer';
import { IsInt, IsOptional } from 'class-validator';

/** The service clamps `limit` into [1, 200], so out-of-range integers are not rejected. */
export class ErrorLogsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  limit?: number;
}
