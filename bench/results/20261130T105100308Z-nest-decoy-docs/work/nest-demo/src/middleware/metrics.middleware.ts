import { Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { InjectMetrics } from '../metrics/metrics.module';
import {
  Counter,
  Histogram,
} from 'prom-client';

export const HTTP_REQUEST_COUNT = 'http_requests_total';
export const HTTP_REQUEST_DURATION = 'http_request_duration_seconds';

@Injectable()
export class MetricsMiddleware implements NestMiddleware {
  constructor(
    @InjectMetrics(HTTP_REQUEST_COUNT)
    private readonly counter: Counter<string>,
    @InjectMetrics(HTTP_REQUEST_DURATION)
    private readonly histogram: Histogram<string>,
  ) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e9;
      const route = (req.route?.path as string | undefined) ?? req.path;
      const labels = {
        method: req.method,
        route,
        status_code: String(res.statusCode),
      };
      this.counter.inc(labels);
      this.histogram.observe(labels, durationMs);
    });
    next();
  }
}
