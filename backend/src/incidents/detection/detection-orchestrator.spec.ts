import { ConfigService } from '@nestjs/config';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ErrorGroupingService } from '../analyzer/error-grouping.service';
import {
  DetectionOrchestratorService,
  DetectionRequest,
  TelemetryUnavailableError,
} from './detection-orchestrator.service';
import { DetectorConfigService } from './detector-config.service';
import { TelemetryNotConfiguredError } from '../telemetry/telemetry-scope';
import { DEFAULT_QUERIES } from './detector-config';
import {
  buildSelector,
  escapeLabelValue,
  renderTemplate,
  validateTemplates,
} from './signal-queries';
import { TelemetryScenario, createTelemetryMocks } from './test-utils';

const DEPLOY = new Date('2026-01-01T12:00:00Z');

const configService = (values: Record<string, unknown> = {}) =>
  ({ get: jest.fn((k: string) => values[k]) }) as unknown as ConfigService;

const request = (over: Partial<DetectionRequest> = {}): DetectionRequest => ({
  project: {
    id: 'proj-1',
    githubRepoFullName: 'acme/shop',
    lokiLabels: { app: 'nest-demo', env: 'prod' },
    prometheusJob: 'nest-demo',
  },
  release: { id: 'rel-1', sha: 'abc1234def', ref: 'main', description: null, deployedAt: DEPLOY },
  mode: 'RELEASE_FAST',
  postStart: DEPLOY,
  postEnd: new Date(DEPLOY.getTime() + 3 * 60_000),
  previousPending: [],
  releaseCorrelation: { kind: 'RELEASE', releaseId: 'rel-1', minutesSinceDeploy: 3 },
  ...over,
});

const build = (
  scenario: Partial<TelemetryScenario> = {},
  env: Record<string, unknown> = {},
) => {
  const { loki, prom } = createTelemetryMocks({ postStartMs: DEPLOY.getTime(), ...scenario });
  const configs = new DetectorConfigService(configService(env));
  const orchestrator = new DetectionOrchestratorService(
    loki as never,
    prom as never,
    new ErrorGroupingService(),
    configs,
  );
  return { loki, prom, orchestrator, configs };
};

const errorLine = (message: string, fn = 'OrdersController.findOne', line = 32) =>
  JSON.stringify({
    level: 50,
    err: {
      message,
      stack: `TypeError: ${message}\n    at ${fn} (/app/dist/orders/orders.controller.js:${line}:15)`,
    },
  });

describe('telemetry scope gate', () => {
  const allLokiQueries = (loki: Record<string, jest.Mock>) =>
    ['queryRange', 'queryMetricRange', 'queryInstant', 'queryScalar'].flatMap((name) =>
      (loki[name]?.mock.calls ?? []).map((call) => String(call[0])),
    );
  const allPromQueries = (prom: Record<string, jest.Mock>) =>
    ['queryRange', 'queryScalar', 'queryVector'].flatMap((name) =>
      (prom[name]?.mock.calls ?? []).map((call) => String(call[0])),
    );

  it.each([
    ['neither field', { lokiLabels: null, prometheusJob: null }],
    ['no Prometheus job', { lokiLabels: { app: 'nest-demo' }, prometheusJob: null }],
    ['no Loki labels', { lokiLabels: null, prometheusJob: 'nest-demo' }],
    ['empty Loki labels', { lokiLabels: {}, prometheusJob: 'nest-demo' }],
  ])('refuses a project with %s before any query runs', async (_name, scope) => {
    const { orchestrator, loki, prom } = build();
    await expect(
      orchestrator.run(request({ project: { id: 'proj-1', ...scope } })),
    ).rejects.toThrow(TelemetryNotConfiguredError);
    expect(allLokiQueries(loki as never)).toEqual([]);
    expect(allPromQueries(prom as never)).toEqual([]);
  });

  it('refuses a stored job or label value that is unsafe in a query', async () => {
    const { orchestrator, loki, prom } = build();
    await expect(
      orchestrator.run(
        request({
          project: { id: 'proj-1', lokiLabels: { app: 'nest-demo' }, prometheusJob: 'x"} or vector(1) #' },
        }),
      ),
    ).rejects.toThrow('Telemetry configuration is not valid');
    expect(allLokiQueries(loki as never)).toEqual([]);
    expect(allPromQueries(prom as never)).toEqual([]);
  });

  it('scopes every query of a configured project to its own job and labels', async () => {
    const { orchestrator, loki, prom } = build();
    await orchestrator.run(request());

    const lokiQueries = allLokiQueries(loki as never);
    const promQueries = allPromQueries(prom as never);
    expect(lokiQueries.length).toBeGreaterThan(0);
    expect(promQueries.length).toBeGreaterThan(0);
    for (const query of lokiQueries) {
      expect(query).toContain('{app="nest-demo", env="prod"}');
    }
    for (const query of promQueries) {
      expect(query).toContain('job="nest-demo"');
    }
  });
});

describe('query templates', () => {
  it('renders the default query set for a project', () => {
    expect(
      renderTemplate(DEFAULT_QUERIES.http.errors5xx, {
        jobMatcher: 'job="nest-demo", ',
        step: '30s',
      }),
    ).toBe('sum(increase(http_requests_total{job="nest-demo", status_code=~"5.."}[30s]))');
    expect(validateTemplates(DEFAULT_QUERIES)).toEqual([]);
  });

  it('escapes label values and drops invalid label names', () => {
    expect(escapeLabelValue('a"b\\c')).toBe('a\\"b\\\\c');
    expect(buildSelector({ app: 'x"} or {y="1' })).toBe('{app="x\\"} or {y=\\"1"}');
    expect(() => buildSelector(null)).toThrow('Loki labels are not configured');
  });
  it('refuses to build a selector that would drop an unsafe label', () => {
    expect(() => buildSelector({ app: 'x', 'bad-name': 'z' })).toThrow(
      'Loki labels are not configured',
    );
  });

  it('rejects unknown placeholders', () => {
    expect(() => renderTemplate('{{nope}}', {})).toThrow('Unknown query placeholder');
    expect(
      validateTemplates({ ...DEFAULT_QUERIES, latency: { p95: 'x {{nope}}' } }),
    ).toHaveLength(1);
  });
});

describe('DetectionOrchestratorService', () => {
  it('queries every signal for the post window and each baseline, and records the queries', async () => {
    const { orchestrator, loki, prom } = build({ baseErrors: 0, postErrors: 0 });
    const out = await orchestrator.run(request());
    const { record } = out;

    expect(record.decision.fired).toBe(false);
    expect(record.windows.baselines.map((b) => b.label)).toEqual(['pre-deploy', 'seasonal-24h']);
    expect(record.windows.post.minutes).toBe(3);
    const names = new Set(record.queries.map((q) => `${q.source}:${q.name}`));
    for (const expected of [
      'loki:errorLogs.count',
      'loki:errorLines',
      'prometheus:http.requests',
      'prometheus:http.errors5xx',
      'prometheus:latency.histogramBuckets',
      'prometheus:crashes.processRestarts',
      'loki:crashes.logExits',
      'loki:hints.oomLogs',
      'prometheus:hints.errors5xxByRoute',
    ]) {
      expect(names).toContain(expected);
    }
    expect(record.queries.every((q) => q.ok)).toBe(true);
    expect(record.queries.find((q) => q.name === 'http.errors5xx')?.query).toContain(
      'job="nest-demo"',
    );
    // seasonal baseline is the same clock window one day earlier
    const seasonal = record.windows.baselines[1];
    expect(Date.parse(seasonal.start)).toBe(DEPLOY.getTime() - 24 * 3600_000);
    expect(loki.queryMetricRange).toHaveBeenCalled();
    expect(prom.queryRange).toHaveBeenCalled();
    expect(record.config).toMatchObject({ guards: expect.any(Object), configHash: expect.any(String) });
  });

  it('turns telemetry into a fired decision with new fingerprints and cause hints', async () => {
    const lines = Array.from({ length: 12 }, (_, i) => errorLine(`Cannot read properties of null (reading 'notes')`, 'OrdersController.findOne', 30 + (i % 2)));
    const { orchestrator } = build({
      baseErrors: 0,
      postErrors: 3,
      baseRequests: 600,
      postRequests: 600,
      base5xx: 0,
      post5xx: 120,
      postLines: lines,
      baseLines: [],
      routes5xxPost: { '/orders/:id': 700, '/users': 20 },
      versions: { abc1234: 12 },
    });
    const out = await orchestrator.run(request());
    const { decision, causeHints } = out.record;
    expect(decision.fired).toBe(true);
    expect(decision.newFingerprint.status).toBe('FIRING');
    expect(out.errorGroups).toHaveLength(1);
    expect(out.errorGroups[0]).toMatchObject({ count: 12, isNew: true });
    expect(decision.signals.find((s) => s.signal === 'http5xx')?.status).toBe('FIRING');
    expect(causeHints.features.newFingerprint.direction).toBe('CODE');
    expect(causeHints.features.endpointConcentration.detail.topRoute).toBe('/orders/:id');
    expect(causeHints.verdict).toBe('LIKELY_CODE_CHANGE');
    expect(out.legacy.postErrorLogs).toBe(18);
    expect(out.legacy.post5xxShare).toBeCloseTo(0.2, 5);
  });

  it('crash fast path from Prometheus restarts', async () => {
    const { orchestrator } = build({ crashes: 3, baseRequests: 600, postRequests: 600 });
    const { record } = await orchestrator.run(request());
    expect(record.decision.path).toBe('CRASH_FAST_PATH');
    expect(record.decision.severity).toBe('CRITICAL');
  });

  it('ignores noise: health-check errors are excluded from fingerprints and from the LogQL', async () => {
    const health = JSON.stringify({ level: 50, url: '/healthz', err: { message: 'Redis ping timed out', stack: 'Error: Redis ping timed out\n    at H.check (/app/dist/h.js:1:1)' } });
    const { orchestrator, loki } = build({ postLines: [health, health, errorLine('real bug')] });
    const out = await orchestrator.run(request());
    expect(out.errorGroups).toHaveLength(1);
    expect(out.record.noise.ignored).toEqual({ 'health-check': 2 });
    expect(out.record.noise.rules).toEqual(
      expect.arrayContaining(['health-check', 'client-disconnect', 'third-party-timeout']),
    );
    const logql = loki.queryMetricRange.mock.calls[0][0];
    expect(logql).toContain('!~');
    expect(logql).toContain('healthz?');
  });

  it('uses project-specific queries, labels and thresholds from configuration', async () => {
    const custom = {
      '*': { guards: { minRequests: 7 } },
      'acme/shop': {
        queries: {
          http: { errors5xx: 'sum(increase(my_errors_total{svc="{{job}}"}[{{step}}]))' },
          latency: { p95: '' },
          hints: { oomLogs: '' },
        },
        noise: { rules: [{ id: 'bots', messagePattern: 'wp-login' }] },
      },
    };
    const { orchestrator, prom } = build({}, { DETECTOR_PROJECT_CONFIG_JSON: JSON.stringify(custom) });
    const out = await orchestrator.run(request());
    const issued = prom.queryRange.mock.calls.map((c) => c[0]);
    expect(issued).toContain('sum(increase(my_errors_total{svc="nest-demo"}[30s]))');
    expect(issued.some((q) => q.includes('http_request_duration_seconds_bucket'))).toBe(false);
    expect(out.record.queries.some((q) => q.name === 'hints.oomLogs')).toBe(false);
    expect((out.record.config as { guards: { minRequests: number } }).guards.minRequests).toBe(7);
    expect(out.record.noise.rules).toContain('bots');
    expect(out.record.decision.signals.find((s) => s.signal === 'latencyTail')?.status).toBe('INSUFFICIENT_DATA');
  });

  it('an optional query failing does not fail the check', async () => {
    const { orchestrator, prom } = build({});
    prom.queryRange.mockRejectedValue(new Error('Prometheus returned HTTP 503'));
    const out = await orchestrator.run(request());
    const failed = out.record.queries.filter((q) => !q.ok);
    expect(failed.length).toBeGreaterThan(0);
    expect(failed[0].error).toContain('503');
    expect(out.record.decision.signals.find((s) => s.signal === 'http5xx')?.status).toBe('INSUFFICIENT_DATA');
  });

  it('a required Loki query failing aborts the check', async () => {
    const { orchestrator, loki } = build({});
    loki.queryMetricRange.mockRejectedValue(new Error('Loki request failed: refused'));
    await expect(orchestrator.run(request())).rejects.toBeInstanceOf(TelemetryUnavailableError);
  });

  it('a failing seasonal baseline degrades to the pre-deploy baseline', async () => {
    const { orchestrator, loki } = build({ baseRequests: 600, postRequests: 600, post5xx: 120 });
    const original = loki.queryMetricRange.getMockImplementation()!;
    loki.queryMetricRange.mockImplementation(async (q, start, end, step) => {
      if (start.getTime() < DEPLOY.getTime() - 3600_000) throw new Error('retention exceeded');
      return original(q, start, end, step);
    });
    const out = await orchestrator.run(request());
    expect(out.record.queries.some((q) => q.window === 'seasonal-24h' && !q.ok)).toBe(true);
    expect(out.record.decision.signals.find((s) => s.signal === 'http5xx')?.chosenBaseline).toBe('pre-deploy');
  });

  it('same inputs give the same decision (repeated checks are idempotent)', async () => {
    const scenario = { baseRequests: 600, postRequests: 600, post5xx: 90, postErrors: 5 };
    const a = await build(scenario).orchestrator.run(request());
    const b = await build(scenario).orchestrator.run(request());
    const strip = (r: typeof a.record) => ({ ...r, evaluatedAt: '' });
    expect(JSON.stringify(strip(a.record))).toBe(JSON.stringify(strip(b.record)));
  });

  it('monitor mode without a release reports no release correlation', async () => {
    const { orchestrator } = build({ crashes: 3 });
    const out = await orchestrator.run(
      request({
        mode: 'MONITOR',
        release: null,
        releaseCorrelation: { kind: 'NONE', lastReleaseId: 'rel-1', minutesSinceDeploy: 300 },
      }),
    );
    expect(out.record.releaseCorrelation.kind).toBe('NONE');
    expect(out.record.causeHints.features.onsetAtDeploy.direction).toBe('UNKNOWN');
    expect(out.record.decision.fired).toBe(true);
  });
});

describe('DetectorConfigService', () => {
  it('maps the legacy environment variables', () => {
    const svc = new DetectorConfigService(
      configService({
        DETECTOR_MIN_TRAFFIC: '5',
        DETECTOR_MIN_ABSOLUTE_INCREASE: 3,
        DETECTOR_RATE_RATIO_THRESHOLD: '2.5',
        INCIDENT_INITIAL_WINDOW_MINUTES: '1',
        DETECTOR_MONITOR_ENABLED: 'true',
      }),
    );
    const { config } = svc.forProject({ id: 'p' });
    expect(config.guards.minRequests).toBe(5);
    expect(config.guards.minAbsoluteIncrease).toBe(3);
    expect(config.guards.minRelativeIncrease).toBe(2.5);
    expect(config.windows.fastMinutes).toBe(1);
    expect(config.windows.slowMinutes).toBe(15);
    expect(config.monitor.enabled).toBe(true);
  });

  it('layers global JSON, "*", repository and project id overrides in that order', () => {
    const svc = new DetectorConfigService(
      configService({
        DETECTOR_CONFIG_JSON: JSON.stringify({ stats: { alpha: 0.02 } }),
        DETECTOR_PROJECT_CONFIG_JSON: JSON.stringify({
          '*': { guards: { minRequests: 50 } },
          'acme/shop': { guards: { minRequests: 60 }, stats: { alpha: 0.005 } },
          'proj-9': { guards: { minRequests: 70 } },
        }),
      }),
    );
    expect(svc.forProject({ id: 'other' }).config.guards.minRequests).toBe(50);
    expect(svc.forProject({ id: 'other' }).config.stats.alpha).toBe(0.02);
    const shop = svc.forProject({ id: 'x', githubRepoFullName: 'acme/shop' }).config;
    expect(shop.guards.minRequests).toBe(60);
    expect(shop.stats.alpha).toBe(0.005);
    expect(svc.forProject({ id: 'proj-9', githubRepoFullName: 'acme/shop' }).config.guards.minRequests).toBe(70);
  });

  it('reads project overrides from a file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'detcfg-'));
    const file = join(dir, 'projects.json');
    writeFileSync(file, JSON.stringify({ 'proj-1': { windows: { fastMinutes: 2 } } }));
    const svc = new DetectorConfigService(configService({ DETECTOR_PROJECT_CONFIG_FILE: file }));
    expect(svc.forProject({ id: 'proj-1' }).config.windows.fastMinutes).toBe(2);
    expect(svc.forProject({ id: 'proj-2' }).config.windows.fastMinutes).toBe(3);
  });

  it('rejects invalid overrides as a whole and says why', () => {
    const svc = new DetectorConfigService(
      configService({
        DETECTOR_PROJECT_CONFIG_JSON: JSON.stringify({
          'proj-1': { stats: { alpha: 5 }, queries: { latency: { p95: '{{bogus}}' } } },
        }),
      }),
    );
    const { config, warnings } = svc.forProject({ id: 'proj-1' });
    expect(config.stats.alpha).toBe(0.01);
    expect(warnings.join(' ')).toContain('invalid detector overrides ignored');
    expect(warnings.join(' ')).toContain('stats.alpha');
    expect(warnings.join(' ')).toContain('bogus');
  });

  it('survives malformed JSON and missing files', () => {
    const svc = new DetectorConfigService(
      configService({ DETECTOR_CONFIG_JSON: '{nope', DETECTOR_PROJECT_CONFIG_FILE: '/definitely/missing.json' }),
    );
    const { config, warnings } = svc.forProject({ id: 'p' });
    expect(config.stats.alpha).toBe(0.01);
    expect(warnings.length).toBe(2);
  });
});
