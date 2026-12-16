import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ErrorGroupingService } from '../incidents/analyzer/error-grouping.service';
import { MonitoringService, plainText } from './monitoring.service';
import { MatrixSeries } from '../incidents/telemetry/series';
import { LokiLogEntry } from '../incidents/telemetry/loki-client.service';
import {
  buildErrorCountQuery,
  buildPrometheusQueries,
  hasControlCharacter,
} from './telemetry-queries';

const NOW = new Date('2025-01-01T00:00:00Z'); // aligned to every step
const END_SEC = NOW.getTime() / 1000;

const PROJECT = {
  id: '11111111-1111-4111-8111-111111111111',
  ownerId: 'user-1',
  prometheusJob: 'orders',
  lokiLabels: { app: 'orders' },
};

function build(project: Record<string, unknown> | null = PROJECT) {
  const projects = {
    findOne: jest.fn().mockResolvedValue(project),
  };
  const prometheus = {
    queryRange: jest
      .fn<Promise<MatrixSeries[]>, [string, Date, Date, number]>()
      .mockResolvedValue([]),
  };
  const loki = {
    queryRange: jest
      .fn<Promise<LokiLogEntry[]>, [string, Date, Date, number, string?]>()
      .mockResolvedValue([]),
    queryMetricRange: jest
      .fn<Promise<MatrixSeries[]>, [string, Date, Date, number]>()
      .mockResolvedValue([]),
  };
  const releases = {
    find: jest
      .fn<Promise<unknown[]>, [{ where: { projectId: string } }]>()
      .mockResolvedValue([]),
  };
  const incidents = { find: jest.fn().mockResolvedValue([]) };
  const service = new MonitoringService(
    projects as never,
    prometheus as never,
    loki as never,
    new ErrorGroupingService(),
    releases as never,
    incidents as never,
  );
  return { service, projects, prometheus, loki, releases, incidents };
}

/** Answers each Prometheus template with a value at the last grid point. */
function promAnswers(values: {
  requestRate?: string;
  serverErrors?: string;
  p95?: string;
  up?: string;
}) {
  return (query: string, from: Date, to: Date): Promise<MatrixSeries[]> => {
    const at = to.getTime() / 1000;
    let value: string | undefined;
    if (query.includes('histogram_quantile')) value = values.p95;
    else if (query.includes('min(up')) value = values.up;
    else if (query.includes('status_code')) value = values.serverErrors;
    else value = values.requestRate;
    if (value === undefined) return Promise.resolve([]);
    return Promise.resolve([{ metric: {}, values: [[at, Number(value)]] }]);
  };
}

function logLine(message: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ level: 'error', message, ...extra });
}

describe('MonitoringService.getMetrics', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('rejects a range outside the allow-list before any lookup', async () => {
    const { service, projects, prometheus } = build();
    await expect(
      service.getMetrics('user-1', PROJECT.id, '7d'),
    ).rejects.toThrow(BadRequestException);
    expect(projects.findOne).not.toHaveBeenCalled();
    expect(prometheus.queryRange).not.toHaveBeenCalled();
  });

  it('returns 404 for a project the caller cannot access and queries no telemetry', async () => {
    const { service, projects, prometheus, loki } = build();
    projects.findOne.mockRejectedValue(
      new NotFoundException('Project not found'),
    );
    await expect(
      service.getMetrics('stranger', PROJECT.id, '1h'),
    ).rejects.toThrow(NotFoundException);
    expect(projects.findOne).toHaveBeenCalledWith(PROJECT.id, 'stranger');
    expect(prometheus.queryRange).not.toHaveBeenCalled();
    expect(loki.queryMetricRange).not.toHaveBeenCalled();
  });

  it('issues only the allow-listed templates, scoped to the project job and labels', async () => {
    const { service, prometheus, loki } = build();
    await service.getMetrics('user-1', PROJECT.id, '1h');

    const promQueries = prometheus.queryRange.mock.calls
      .map((call) => call[0])
      .sort();
    const expected = Object.values(
      buildPrometheusQueries('orders', 240),
    ).sort();
    expect(promQueries).toEqual(expected);

    expect(loki.queryMetricRange).toHaveBeenCalledTimes(1);
    expect(loki.queryMetricRange.mock.calls[0][0]).toBe(
      buildErrorCountQuery('{app="orders"}', 60),
    );
  });

  it('reports telemetry unavailable, not an error, when Prometheus is down', async () => {
    const { service, prometheus } = build();
    prometheus.queryRange.mockRejectedValue(
      new Error('Prometheus returned HTTP 503'),
    );

    const response = await service.getMetrics('user-1', PROJECT.id, '1h');

    expect(response.prometheus).toEqual({
      status: 'unavailable',
      message:
        'Prometheus could not be reached. Telemetry is unavailable right now.',
    });
    expect(response.points).toHaveLength(61);
    expect(response.points.every((p) => p.requestRate === null)).toBe(true);
    // The upstream error text must not reach the response.
    expect(JSON.stringify(response)).not.toContain('HTTP 503');
  });

  it('reports no data, not unavailable, when the queries succeed with no samples', async () => {
    const { service } = build();
    const response = await service.getMetrics('user-1', PROJECT.id, '1h');
    expect(response.prometheus.status).toBe('no_data');
    expect(response.loki.status).toBe('no_data');
  });

  it('does not query Prometheus when no job is set', async () => {
    const { service, prometheus } = build({ ...PROJECT, prometheusJob: null });
    const response = await service.getMetrics('user-1', PROJECT.id, '1h');
    expect(response.prometheus.status).toBe('not_configured');
    expect(prometheus.queryRange).not.toHaveBeenCalled();
  });

  it('refuses a stored job name that could break out of the selector', async () => {
    const { service, prometheus } = build({
      ...PROJECT,
      prometheusJob: 'x"} or vector(1) #',
    });
    const response = await service.getMetrics('user-1', PROJECT.id, '1h');
    expect(response.prometheus.status).toBe('not_configured');
    expect(response.prometheus.message).toContain('not valid');
    expect(prometheus.queryRange).not.toHaveBeenCalled();
  });

  it('keeps the other charts when one Prometheus query fails', async () => {
    const { service, prometheus } = build();
    const answer = promAnswers({
      requestRate: '10',
      serverErrors: '2',
      p95: '0.25',
      up: '1',
    });
    prometheus.queryRange.mockImplementation(
      (query: string, from: Date, to: Date) => {
        if (query.includes('status_code'))
          return Promise.reject(new Error('boom'));
        return answer(query, from, to);
      },
    );

    const response = await service.getMetrics('user-1', PROJECT.id, '1h');
    const last = response.points[response.points.length - 1];

    expect(response.prometheus.status).toBe('ok');
    expect(response.prometheus.message).toBe(
      'Some Prometheus queries failed. Charts may be incomplete.',
    );
    expect(last.requestRate).toBe(10);
    expect(last.p95Ms).toBe(250);
    // Without the error series the share would be a false 0%, so it is null.
    expect(last.serverErrorShare).toBeNull();
  });

  it('maps the query results onto the grid: 5xx share, p95 in ms, up, error lines', async () => {
    const { service, prometheus, loki } = build();
    prometheus.queryRange.mockImplementation(
      promAnswers({
        requestRate: '10',
        serverErrors: '2',
        p95: '0.25',
        up: '1',
      }),
    );
    loki.queryMetricRange.mockResolvedValue([
      { metric: {}, values: [[END_SEC, 3]] },
    ]);

    const response = await service.getMetrics('user-1', PROJECT.id, '1h');
    const last = response.points[response.points.length - 1];

    expect(response.points[0].t).toBe(
      new Date((END_SEC - 3600) * 1000).toISOString(),
    );
    expect(last).toMatchObject({
      t: NOW.toISOString(),
      requestRate: 10,
      serverErrorShare: 0.2,
      p95Ms: 250,
      targetUp: 1,
      errorLogs: 3,
    });
    expect(response.prometheus.status).toBe('ok');
    expect(response.loki.status).toBe('ok');
  });

  it('returns deploy markers in range with the incidents linked to each release', async () => {
    const { service, releases, incidents } = build();
    const at = new Date(END_SEC * 1000 - 60_000);
    releases.find.mockResolvedValue([
      {
        id: 'rel-1',
        sha: 'abc1234def',
        environment: 'production',
        status: 'success',
        statusOccurredAt: at,
        hasMigration: true,
        kind: 'DEPLOY',
      },
    ]);
    incidents.find.mockResolvedValue([{ id: 'inc-9', releaseId: 'rel-1' }]);

    const response = await service.getMetrics('user-1', PROJECT.id, '1h');

    expect(releases.find.mock.calls[0][0].where.projectId).toBe(PROJECT.id);
    expect(response.deployMarkers).toEqual([
      {
        id: 'rel-1',
        sha: 'abc1234def',
        environment: 'production',
        at: at.toISOString(),
        status: 'success',
        hasMigration: true,
        kind: 'DEPLOY',
        incidentIds: ['inc-9'],
      },
    ]);
  });

  it('serves a repeat request within five seconds from memory, then refreshes', async () => {
    const { service, prometheus } = build();

    await service.getMetrics('user-1', PROJECT.id, '1h');
    await service.getMetrics('user-1', PROJECT.id, '1h');
    expect(prometheus.queryRange).toHaveBeenCalledTimes(4);

    jest.advanceTimersByTime(6_000);
    await service.getMetrics('user-1', PROJECT.id, '1h');
    expect(prometheus.queryRange).toHaveBeenCalledTimes(8);
  });
});

describe('MonitoringService.getErrorLogs', () => {
  const SECRET_NAME = 'MONITORING_SPEC_PASSWORD';
  const SECRET_VALUE = 'correct-horse-battery-9';
  const originalSecret = process.env[SECRET_NAME];

  beforeEach(() => {
    process.env[SECRET_NAME] = SECRET_VALUE;
  });
  afterEach(() => {
    if (originalSecret === undefined) delete process.env[SECRET_NAME];
    else process.env[SECRET_NAME] = originalSecret;
  });

  it('returns 404 for another team and reads no logs', async () => {
    const { service, projects, loki } = build();
    projects.findOne.mockRejectedValue(
      new NotFoundException('Project not found'),
    );
    await expect(
      service.getErrorLogs('stranger', PROJECT.id, 50),
    ).rejects.toThrow(NotFoundException);
    expect(loki.queryRange).not.toHaveBeenCalled();
  });

  it('redacts tokens, emails and environment secrets before anything is returned', async () => {
    const { service, loki } = build();
    loki.queryRange.mockResolvedValue([
      {
        timestamp: '1700000000000000000',
        stream: { app: 'orders' },
        line: logLine(
          `Payment failed for ops@example.com token ghp_abcdefghijklmnopqrstuvwxyz0123456789 password=${SECRET_VALUE}`,
          { stack: 'Error: boom\n    at handler (/app/src/orders.ts:10:5)' },
        ),
      },
    ]);

    const result = await service.getErrorLogs('user-1', PROJECT.id, 50);
    const serialised = JSON.stringify(result);

    expect(result.status).toBe('ok');
    expect(serialised).not.toContain('ghp_abcdef');
    expect(serialised).not.toContain('ops@example.com');
    expect(serialised).not.toContain(SECRET_VALUE);
    expect(serialised).toContain('[REDACTED_');
  });

  it('groups identical lines by fingerprint and sorts by count', async () => {
    const { service, loki } = build();
    const a = logLine('Order 42 not found');
    const b = logLine('Payment provider timeout');
    loki.queryRange.mockResolvedValue([
      { timestamp: '1700000003000000000', stream: {}, line: a },
      { timestamp: '1700000002000000000', stream: {}, line: b },
      { timestamp: '1700000001000000000', stream: {}, line: a },
    ]);

    const result = await service.getErrorLogs('user-1', PROJECT.id, 50);

    expect(result.linesRead).toBe(3);
    expect(result.groups).toHaveLength(2);
    expect(result.groups[0]).toMatchObject({
      count: 2,
      message: 'Order 42 not found',
    });
    expect(result.groups[1]).toMatchObject({
      count: 1,
      message: 'Payment provider timeout',
    });
    expect(result.groups[0].firstSeen).toBe(
      new Date(1_700_000_001_000).toISOString(),
    );
    expect(result.groups[0].lastSeen).toBe(
      new Date(1_700_000_003_000).toISOString(),
    );
  });

  it('removes control characters from the returned text', async () => {
    const { service, loki } = build();
    loki.queryRange.mockResolvedValue([
      {
        timestamp: '1700000000000000000',
        stream: {},
        line: '{"level":"error","message":"bad\\u0007bell"}',
      },
    ]);
    const result = await service.getErrorLogs('user-1', PROJECT.id, 50);
    expect(result.groups[0].message).toBe('badbell');
    expect(hasControlCharacter(result.groups[0].sample)).toBe(false);
  });

  it('reports telemetry unavailable when Loki is down', async () => {
    const { service, loki } = build();
    loki.queryRange.mockRejectedValue(new Error('Loki returned HTTP 500'));
    const result = await service.getErrorLogs('user-1', PROJECT.id, 50);
    expect(result).toMatchObject({
      status: 'unavailable',
      message: 'Loki could not be reached. Telemetry is unavailable right now.',
      groups: [],
    });
    expect(JSON.stringify(result)).not.toContain('HTTP 500');
  });

  it('reports no data when Loki returns no error lines', async () => {
    const { service } = build();
    const result = await service.getErrorLogs('user-1', PROJECT.id, 50);
    expect(result).toMatchObject({
      status: 'no_data',
      groups: [],
      linesRead: 0,
    });
  });

  it('reports not configured, without a query, when no Loki labels are set', async () => {
    const { service, loki } = build({ ...PROJECT, lokiLabels: null });
    const result = await service.getErrorLogs('user-1', PROJECT.id, 50);
    expect(result.status).toBe('not_configured');
    expect(loki.queryRange).not.toHaveBeenCalled();
  });

  it('clamps the requested limit into [1, 200] and defaults to 50', async () => {
    const { service, loki } = build();
    await service.getErrorLogs('user-1', PROJECT.id, undefined);
    await service.getErrorLogs('user-1', PROJECT.id, 0);
    await service.getErrorLogs('user-1', PROJECT.id, 5000);
    expect(loki.queryRange.mock.calls.map((call) => call[3])).toEqual([
      50, 1, 200,
    ]);
    // Every call asks for the error level only, newest first.
    expect(loki.queryRange.mock.calls[0][0]).toBe(
      '{app="orders"} | json | level="error"',
    );
    expect(loki.queryRange.mock.calls[0][4]).toBe('BACKWARD');
  });
});

describe('plainText', () => {
  it('collapses whitespace, drops control characters and shortens long text', () => {
    expect(plainText('a\tb\n c\u0000 d', 100)).toBe('a b c d');
    expect(plainText('x'.repeat(20), 10)).toBe('xxxxxxx...');
  });
});
