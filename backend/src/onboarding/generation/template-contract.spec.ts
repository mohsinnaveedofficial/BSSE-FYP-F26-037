import { readFileSync } from 'fs';
import { join } from 'path';
import {
  DEFAULT_QUERIES,
  QueryTemplates,
} from '../../incidents/detection/detector-config';
import {
  QueryContext,
  renderQuery,
} from '../../incidents/detection/signal-queries';
import { NoiseFilter } from '../../incidents/fingerprint/noise-filter';
import { buildPrometheusQueries } from '../../monitoring/telemetry-queries';
import { renderTemplate } from './render';
import { onboardingTelemetryScope } from './telemetry-scope';

/**
 * Contract between the generated observability code and the queries that read
 * it. The generated NestJS and FastAPI templates are rendered as generation
 * does, and their metric names, labels, buckets and log fields are compared with
 * the names the detector and the monitoring page query.
 */

const APP = 'orders-api';
const VERSION = '1.2.3';
const TEMPLATE_VALUES = { APP_NAME: APP, APP_VERSION: VERSION };

/** Series the runtime's default collectors provide without template code. */
const RUNTIME_METRICS = [
  // Written by the scraper, not by the app.
  'up',
  // prom-client collectDefaultMetrics and the prometheus_client process collector.
  'process_start_time_seconds',
];
/** Labels that the scrape config adds to every series. */
const SCRAPE_LABELS = ['job'];
/** Log JSON fields the queries filter or group on. Each stack must emit all of them. */
const LOG_FIELDS = ['app', 'level', 'statusCode', 'version'];

const nest = {
  metrics: renderTemplate(
    'nestjs/observability/metrics.ts.tmpl',
    TEMPLATE_VALUES,
  ),
  logger: renderTemplate(
    'nestjs/observability/logger.ts.tmpl',
    TEMPLATE_VALUES,
  ),
  index: renderTemplate('nestjs/observability/index.ts.tmpl', TEMPLATE_VALUES),
};
const fastapi = {
  metrics: renderTemplate(
    'fastapi/observability/metrics.py.tmpl',
    TEMPLATE_VALUES,
  ),
  json: renderTemplate(
    'fastapi/observability/json_logging.py.tmpl',
    TEMPLATE_VALUES,
  ),
  init: renderTemplate(
    'fastapi/observability/__init__.py.tmpl',
    TEMPLATE_VALUES,
  ),
};

function quoted(list: string): string[] {
  return [...list.matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
}

/** Metric names declared by the rendered NestJS metrics module. */
function nestMetricNames(src: string): string[] {
  return [...src.matchAll(/name: '([a-z_]+)'/g)].map((m) => m[1]);
}

/** Metric names declared by a rendered Python module (prometheus_client constructors). */
function pythonMetricNames(src: string): string[] {
  return [
    ...src.matchAll(/\b(?:Counter|Gauge|Histogram)\(\s*"([a-z_]+)"/g),
  ].map((m) => m[1]);
}

/** Label-name lists of the http request metrics in NestJS, in declaration order. */
function nestHttpLabels(src: string): string[][] {
  return [...src.matchAll(/labelNames: \[([^\]]*)\]/g)].map((m) =>
    quoted(m[1]),
  );
}

function nestBuckets(src: string): number[] {
  const m = src.match(/buckets: \[([^\]]*)\]/);
  return m ? m[1].split(',').map((n) => Number(n.trim())) : [];
}

function pythonBuckets(src: string): number[] {
  const m = src.match(/buckets=\[([^\]]*)\]/);
  return m ? m[1].split(',').map((n) => Number(n.trim())) : [];
}

function pythonHttpLabels(src: string): string[] {
  const m = src.match(/HTTP_LABELS = \[([^\]]*)\]/);
  return m ? quoted(m[1]) : [];
}

/** Metric and label names referenced by a PromQL query. */
function promReferences(query: string): {
  metrics: string[];
  labels: string[];
} {
  const metrics = [...query.matchAll(/([a-zA-Z_:][a-zA-Z0-9_:]*)\s*\{/g)].map(
    (m) => m[1],
  );
  const selectorLabels = [...query.matchAll(/\{([^}]*)\}/g)].flatMap((m) =>
    [...m[1].matchAll(/([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:=~|!~|!=|=)/g)].map(
      (x) => x[1],
    ),
  );
  const groupLabels = [...query.matchAll(/\bby\s*\(([^)]*)\)/g)].flatMap((m) =>
    m[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  return {
    metrics: metrics.map((name) => name.replace(/_(bucket|sum|count)$/, '')),
    labels: [...selectorLabels, ...groupLabels],
  };
}

/** Field names a LogQL query filters or groups on. */
function logReferences(query: string): string[] {
  const filters = [
    ...query.matchAll(
      /([A-Za-z_][A-Za-z0-9_]*)\s*(?:!~|=~|!=|>=|<=|==|=|>|<)/g,
    ),
  ].map((m) => m[1]);
  const groups = [...query.matchAll(/\bby\s*\(([^)]*)\)/g)].flatMap((m) =>
    m[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  return [...filters, ...groups];
}

const ctx: QueryContext = {
  lokiLabels: { app: APP },
  prometheusJob: APP,
  stepSeconds: 30,
  rangeSeconds: 60,
  windowSeconds: 180,
  noise: new NoiseFilter(),
};

const PROM_KEYS = [
  'http.errors5xx',
  'http.requests',
  'latency.p95',
  'crashes.processRestarts',
  'crashes.targetDown',
  'hints.errors5xxByRoute',
] as const;
const LOKI_KEYS = [
  'errorLogs.count',
  'errorLogs.lines',
  'crashes.logExits',
  'hints.oomLogs',
  'hints.dependencyLogs',
  'hints.resourceLogs',
  'hints.errorsByVersion',
] as const;

function renderedQueries(
  keys: readonly string[],
  templates: QueryTemplates = DEFAULT_QUERIES,
): string[] {
  return keys
    .map((key) =>
      renderQuery(templates, key as Parameters<typeof renderQuery>[1], ctx),
    )
    .filter((q): q is string => q !== null);
}

describe('generated observability templates', () => {
  it('render every template with no unfilled placeholders', () => {
    for (const text of [...Object.values(nest), ...Object.values(fastapi)]) {
      expect(text).not.toMatch(/__[A-Z][A-Z0-9_]*__/);
    }
  });

  describe('metric names and labels', () => {
    const httpNames = ['http_requests_total', 'http_request_duration_seconds'];

    it('NestJS declares the request metrics with the full status_code label', () => {
      const names = nestMetricNames(nest.metrics);
      for (const name of [...httpNames, 'app_info'])
        expect(names).toContain(name);
      expect(nestHttpLabels(nest.metrics)).toEqual([
        ['method', 'route', 'status_code'],
        ['method', 'route', 'status_code'],
      ]);
    });

    it('FastAPI declares the same request metrics with the same labels', () => {
      const names = pythonMetricNames(fastapi.metrics);
      for (const name of [...httpNames, 'app_info'])
        expect(names).toContain(name);
      expect(pythonHttpLabels(fastapi.metrics)).toEqual([
        'method',
        'route',
        'status_code',
      ]);
    });

    it('both stacks use the same histogram buckets', () => {
      expect(pythonBuckets(fastapi.metrics)).toEqual(nestBuckets(nest.metrics));
      expect(nestBuckets(nest.metrics)).toEqual([
        0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5,
      ]);
    });

    it('FastAPI records the full status code, never the instrumentator class label', () => {
      expect(fastapi.metrics).toContain('str(status_code)');
      expect(fastapi.init).not.toContain('prometheus_fastapi_instrumentator');
      expect(fastapi.init).not.toContain('Instrumentator');
      // Default registry, so the runtime's process collector is served alongside the request metrics.
      expect(fastapi.metrics).not.toContain('CollectorRegistry');
    });

    it('NestJS keeps the runtime default collectors on the same registry', () => {
      expect(nest.metrics).toContain(
        'collectDefaultMetrics({ register: registry })',
      );
    });

    it('the FastAPI /metrics endpoint serves the default registry', () => {
      expect(fastapi.init).toContain('generate_latest()');
      expect(fastapi.init).toContain('@app.get("/metrics"');
    });
  });

  describe('log fields', () => {
    it.each([
      ['level', [nest.logger], [fastapi.json]],
      ['statusCode', [nest.index], [fastapi.init]],
      ['version', [nest.logger], [fastapi.json]],
      ['app', [nest.logger], [fastapi.json]],
    ])('%s is emitted by both stacks', (field, nestSources, pythonSources) => {
      for (const src of nestSources) expect(src).toContain(field);
      for (const src of pythonSources) expect(src).toContain(`"${field}"`);
    });

    it('errors carry err.stack on both stacks', () => {
      expect(nest.logger).toContain('err: { message: String(message), stack }');
      expect(fastapi.init).toContain('"stack":');
    });
  });
});

describe('query allow-list', () => {
  const exposedMetrics = [
    ...nestMetricNames(nest.metrics),
    ...pythonMetricNames(fastapi.metrics),
    ...RUNTIME_METRICS,
  ];
  const exposedLabels = [
    ...nestHttpLabels(nest.metrics).flat(),
    ...pythonHttpLabels(fastapi.metrics),
    // Histogram bucket boundary, and the identity labels on app_info and the default labels.
    'le',
    'version',
    'git_sha',
    'app',
    ...SCRAPE_LABELS,
  ];

  it('every Prometheus query the detector renders reads only exposed metrics and labels', () => {
    const queries = [
      ...renderedQueries(PROM_KEYS),
      ...Object.values(buildPrometheusQueries(APP, 240)),
    ];
    expect(queries.length).toBeGreaterThan(0);
    for (const query of queries) {
      const { metrics, labels } = promReferences(query);
      for (const metric of metrics) {
        expect({ query, metric: exposedMetrics.includes(metric) }).toEqual({
          query,
          metric: true,
        });
      }
      for (const label of labels) {
        expect({ query, label: exposedLabels.includes(label) }).toEqual({
          query,
          label: true,
        });
      }
    }
  });

  it('every LogQL query the detector renders filters only fields the logs emit', () => {
    const queries = renderedQueries(LOKI_KEYS);
    expect(queries.length).toBeGreaterThan(0);
    for (const query of queries) {
      for (const field of logReferences(query)) {
        expect({ query, field: LOG_FIELDS.includes(field) }).toEqual({
          query,
          field: true,
        });
      }
    }
  });

  it('the 5xx queries keep both the status_code label and the job filter', () => {
    // A template that drops status_code would make these queries silently return 0.
    const errors = renderedQueries([
      'http.errors5xx',
      'hints.errors5xxByRoute',
    ]);
    for (const query of errors) {
      expect(query).toContain('status_code=~"5.."');
      expect(query).toContain(`job="${APP}"`);
    }
  });
});

describe('app identity', () => {
  const dockerfile = (path: string) =>
    readFileSync(join(__dirname, '..', 'templates', path), 'utf8').replace(
      /__APP_NAME__/g,
      APP,
    );

  it('the scope the onboarding writes uses the same app value the templates emit', () => {
    const scope = onboardingTelemetryScope(APP);
    expect(scope.lokiLabels.app).toBe(APP);
    expect(scope.prometheusJob).toBe(APP);
    expect(nest.logger).toContain(`APP_NAME = '${APP}'`);
    expect(fastapi.json).toContain(`APP_NAME = "${APP}"`);
  });

  it.each(['nestjs/Dockerfile.tmpl', 'fastapi/Dockerfile.tmpl'])(
    '%s labels the container so promtail can select it and read app and version',
    (path) => {
      const text = dockerfile(path);
      expect(text).toContain(`LABEL app="${APP}"`);
      expect(text).toContain('logging="promtail"');
      expect(text).toContain('version="${APP_VERSION}"');
    },
  );
});
