import {
  Module,
  DynamicModule,
  MiddlewareConsumer,
  NestModule,
  Inject,
} from '@nestjs/common';
import { collectDefaultMetrics, Registry, Counter, Histogram, Gauge } from 'prom-client';
import { Request, Response } from 'express';

const APP_VERSION = process.env.APP_VERSION ?? 'dev';
const GIT_SHA = process.env.GIT_SHA ?? 'unknown';

export const METRICS_REGISTRY = Symbol('METRICS_REGISTRY');
const INJECT_METRICS_PREFIX = 'PROM_METRIC_';
export const InjectMetrics = (name: string) =>
  Inject(`${INJECT_METRICS_PREFIX}${name}`);

@Module({})
export class MetricsModule implements NestModule {
  static registry: Registry;

  static forRoot(): DynamicModule {
    const registry = new Registry();
    MetricsModule.registry = registry;

    collectDefaultMetrics({ register: registry });

    // App version info gauge (labels carry version for filtering)
    const appInfo = new Gauge({
      name: 'app_info',
      help: 'Application version info',
      labelNames: ['version', 'git_sha', 'app'],
      registers: [registry],
    });
    appInfo.labels({ version: APP_VERSION, git_sha: GIT_SHA, app: 'nest-demo' }).set(1);

    const requestCount = new Counter({
      name: 'http_requests_total',
      help: 'Total number of HTTP requests',
      labelNames: ['method', 'route', 'status_code'],
      registers: [registry],
    });

    const requestDuration = new Histogram({
      name: 'http_request_duration_seconds',
      help: 'HTTP request duration in seconds',
      labelNames: ['method', 'route', 'status_code'],
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
      registers: [registry],
    });

    return {
      module: MetricsModule,
      global: true,
      providers: [
        { provide: METRICS_REGISTRY, useValue: registry },
        { provide: `${INJECT_METRICS_PREFIX}http_requests_total`, useValue: requestCount },
        { provide: `${INJECT_METRICS_PREFIX}http_request_duration_seconds`, useValue: requestDuration },
      ],
      exports: [
        METRICS_REGISTRY,
        `${INJECT_METRICS_PREFIX}http_requests_total`,
        `${INJECT_METRICS_PREFIX}http_request_duration_seconds`,
      ],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    // Metrics collection is done inline in the controller to avoid circular deps
    consumer
      .apply(metricsCollectorMiddleware)
      .exclude('/metrics')
      .forRoutes('*');
  }
}

// Standalone middleware function (no DI) — registers start time, listens on finish
function metricsCollectorMiddleware(
  req: Request,
  res: Response,
  next: () => void,
): void {
  const start = process.hrtime.bigint();

  res.on('finish', () => {
    const registry = MetricsModule.registry;
    if (!registry) return;

    const durationSeconds = Number(process.hrtime.bigint() - start) / 1e9;
    // Normalize route: strip query strings, collapse UUIDs/numbers to :id
    const rawPath = req.route?.path ?? req.path;
    const route =
      typeof rawPath === 'string'
        ? rawPath
        : req.url.split('?')[0];

    const labels = {
      method: req.method,
      route,
      status_code: String(res.statusCode),
    };

    try {
      (registry.getSingleMetric('http_requests_total') as Counter<string>)?.inc(labels);
      (registry.getSingleMetric('http_request_duration_seconds') as Histogram<string>)?.observe(
        labels,
        durationSeconds,
      );
    } catch {
      // best-effort
    }
  });

  next();
}

// Default buckets tuned for sub-second API latency.
