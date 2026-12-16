import { readFileSync } from 'fs';
import { join } from 'path';
import { resolveTelemetryScope } from './telemetry-scope';

// js-yaml ships with the dev toolchain (no @types package), so load it untyped.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const yaml = require('js-yaml') as { load: (s: string) => unknown };

/**
 * The bench and demo project setups must name their telemetry explicitly. The
 * detector no longer falls back to a demo label, so a bench app without its job
 * and labels would be skipped as NOT_CONFIGURED.
 */

const REPO = join(__dirname, '..', '..', '..', '..');
const BENCH = join(REPO, 'bench');

interface ManifestApp {
  id: string;
  loki_labels?: Record<string, string>;
  prometheus_job?: string;
}

function readManifestApps(): ManifestApp[] {
  const manifest = JSON.parse(
    readFileSync(join(BENCH, 'manifest.json'), 'utf8'),
  ) as {
    apps: Record<string, ManifestApp>;
  };
  return Object.values(manifest.apps);
}

describe('bench project setup', () => {
  const apps = readManifestApps();

  it('declares at least the NestJS and FastAPI demo apps', () => {
    expect(apps.map((app) => app.id).sort()).toEqual([
      'fastapi-demo',
      'nest-demo',
    ]);
  });

  it.each(apps.map((app) => [app.id, app] as const))(
    '%s sets a Prometheus job and Loki labels that resolve to a valid scope',
    (_id, app) => {
      const result = resolveTelemetryScope({
        prometheusJob: app.prometheus_job ?? null,
        lokiLabels: app.loki_labels ?? null,
      });
      expect(result.ok).toBe(true);
    },
  );

  it.each(apps.map((app) => [app.id, app] as const))(
    '%s has its scrape job in the bench Prometheus config',
    (_id, app) => {
      const config = yaml.load(
        readFileSync(join(BENCH, 'infra', 'prometheus.bench.yml'), 'utf8'),
      ) as {
        scrape_configs: Array<{ job_name: string }>;
      };
      const jobs = config.scrape_configs.map((job) => job.job_name);
      expect(jobs).toContain(app.prometheus_job);
    },
  );

  it.each(apps.map((app) => [app.id, app] as const))(
    '%s container carries the app label that promtail reads',
    (_id, app) => {
      const compose = yaml.load(
        readFileSync(join(BENCH, 'docker-compose.bench.yml'), 'utf8'),
      ) as {
        services: Record<string, { labels?: Record<string, string> }>;
      };
      const service = compose.services[app.id];
      expect(service).toBeDefined();
      expect(service.labels?.app).toBe(app.loki_labels?.app);
      expect(service.labels?.logging).toBe('promtail');
    },
  );
});

describe('bench demo metric contract', () => {
  // The demos are the reference the detector was built against. Both must emit
  // the request metrics with the full status_code label.
  it('the FastAPI demo records http_requests_total and the histogram with status_code', () => {
    const src = readFileSync(
      join(BENCH, 'demo-apps', 'fastapi-demo', 'app', 'main.py'),
      'utf8',
    );
    expect(src).toContain('"http_requests_total"');
    expect(src).toContain('"http_request_duration_seconds"');
    expect(src).toContain('["method", "route", "status_code"]');
    expect(src).toContain('str(status_code)');
  });

  it('the NestJS demo records the same metric names with status_code', () => {
    const src = readFileSync(
      join(
        BENCH,
        'demo-apps',
        'nest-demo',
        'src',
        'middleware',
        'metrics.middleware.ts',
      ),
      'utf8',
    );
    expect(src).toContain("'http_requests_total'");
    expect(src).toContain("'http_request_duration_seconds'");
    expect(src).toContain('status_code: String(res.statusCode)');
  });
});
