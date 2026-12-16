import { IsIn, IsOptional } from 'class-validator';
import { METRIC_RANGE_VALUES } from '../telemetry-queries';
import type { MetricRange } from '../telemetry-queries';

export class MetricsQueryDto {
  @IsOptional()
  @IsIn(METRIC_RANGE_VALUES)
  range?: MetricRange;
}
