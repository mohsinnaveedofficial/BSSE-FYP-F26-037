import {
  MAX_POINTS,
  MAX_STEP_SECONDS,
  MIN_STEP_SECONDS,
  buildErrorCountQuery,
  buildErrorLogQuery,
  buildPrometheusQueries,
  clampLimit,
  clampStep,
  escapeLabelValue,
  gridFor,
  isValidPrometheusJob,
  lokiSelector,
  planRange,
  seriesOnGrid,
  serverErrorShare,
  timeAt,
} from './telemetry-queries';

describe('planRange (range allow-list and clamping)', () => {
  it('accepts only the four documented ranges', () => {
    for (const value of ['15m', '1h', '6h', '24h']) {
      expect(planRange(value)).not.toBeNull();
    }
    for (const value of [
      '7d',
      '1H',
      '60m',
      '',
      '1h ',
      '__proto__',
      'constructor',
      'toString',
    ]) {
      expect(planRange(value)).toBeNull();
    }
  });

  it('keeps every range within the point limit and step bounds', () => {
    for (const value of ['15m', '1h', '6h', '24h']) {
      const plan = planRange(value)!;
      expect(plan.stepSeconds).toBeGreaterThanOrEqual(MIN_STEP_SECONDS);
      expect(plan.stepSeconds).toBeLessThanOrEqual(MAX_STEP_SECONDS);
      expect(plan.rangeSeconds / plan.stepSeconds).toBeLessThanOrEqual(
        MAX_POINTS,
      );
    }
  });

  it('uses fixed steps for the documented ranges', () => {
    expect(planRange('15m')).toMatchObject({
      rangeSeconds: 900,
      stepSeconds: 15,
      windowSeconds: 120,
    });
    expect(planRange('1h')).toMatchObject({
      rangeSeconds: 3600,
      stepSeconds: 60,
      windowSeconds: 240,
    });
    expect(planRange('6h')).toMatchObject({
      rangeSeconds: 21600,
      stepSeconds: 300,
      windowSeconds: 1200,
    });
    expect(planRange('24h')).toMatchObject({
      rangeSeconds: 86400,
      stepSeconds: 900,
      windowSeconds: 3600,
    });
  });

  it('raises a requested step until the range fits the point limit', () => {
    expect(clampStep(86400, 60)).toBe(360);
    expect(clampStep(3600, 1)).toBe(MIN_STEP_SECONDS);
    expect(clampStep(10 * 86400, 900)).toBe(MAX_STEP_SECONDS);
  });
});

describe('buildPrometheusQueries (fixed templates)', () => {
  it('builds the four allow-listed queries for one job and window', () => {
    expect(buildPrometheusQueries('nest-demo', 240)).toEqual({
      requestRate: 'sum(rate(http_requests_total{job="nest-demo"}[240s]))',
      serverErrorRate:
        'sum(rate(http_requests_total{job="nest-demo", status_code=~"5.."}[240s]))',
      p95Seconds:
        'histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{job="nest-demo"}[240s])))',
      targetUp: 'min(up{job="nest-demo"})',
    });
  });

  it('never builds a query without a job selector', () => {
    const queries = Object.values(buildPrometheusQueries('orders', 120));
    for (const query of queries) {
      expect(query).toContain('job="orders"');
    }
  });
});

describe('job and label validation', () => {
  it('accepts ordinary job names and rejects anything that could break out of the selector', () => {
    expect(isValidPrometheusJob('orders-api')).toBe(true);
    expect(isValidPrometheusJob('svc.v1:prod/edge_2')).toBe(true);
    expect(isValidPrometheusJob('x"} or vector(1) #')).toBe(false);
    expect(isValidPrometheusJob('')).toBe(false);
    expect(isValidPrometheusJob(null)).toBe(false);
    expect(isValidPrometheusJob('a'.repeat(129))).toBe(false);
  });

  it('escapes backslashes and double quotes in label values', () => {
    expect(escapeLabelValue('a"b\\c')).toBe('a\\"b\\\\c');
  });

  it('builds a LogQL selector from valid labels and rejects invalid ones', () => {
    expect(lokiSelector({ app: 'orders-api', namespace: 'prod' })).toBe(
      '{app="orders-api", namespace="prod"}',
    );
    expect(lokiSelector({ app: 'a"b' })).toBe('{app="a\\"b"}');
    expect(lokiSelector(null)).toBeNull();
    expect(lokiSelector({})).toBeNull();
    expect(lokiSelector({ 'bad-name': 'x' })).toBeNull();
    expect(lokiSelector({ app: '' })).toBeNull();
    expect(lokiSelector({ app: 'line\nbreak' })).toBeNull();
    expect(lokiSelector({ app: 42 as unknown as string })).toBeNull();
    expect(
      lokiSelector(['app'] as unknown as Record<string, string>),
    ).toBeNull();
    const tooMany = Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [`l${i}`, 'v']),
    );
    expect(lokiSelector(tooMany)).toBeNull();
  });

  it('builds the error-log and error-count queries from the selector', () => {
    expect(buildErrorLogQuery('{app="orders"}')).toBe(
      '{app="orders"} | json | level="error"',
    );
    expect(buildErrorCountQuery('{app="orders"}', 60)).toBe(
      'sum(count_over_time({app="orders"} | json | level="error" [60s]))',
    );
  });
});

describe('grid and series mapping', () => {
  it('aligns the grid to the step and includes both ends', () => {
    const plan = planRange('1h')!;
    const grid = gridFor(1_700_000_123_456, plan);
    expect(grid.endSec % 60).toBe(0);
    expect(grid.endSec).toBe(Math.floor(1_700_000_123 / 60) * 60);
    expect(grid.length).toBe(61);
    expect(grid.endSec - grid.startSec).toBe(3600);
    expect(timeAt(grid, 0)).toBe(grid.startSec);
    expect(timeAt(grid, 60)).toBe(grid.endSec);
  });

  it('places samples on the nearest grid point and drops non-finite values', () => {
    const grid = { startSec: 1000, endSec: 1060, stepSeconds: 30, length: 3 };
    const series = [
      {
        metric: {},
        values: [
          [1000, 1],
          [1030, Number.NaN],
          [1200, 9],
          [1059, 4],
        ] as Array<[number, number]>,
      },
    ];
    expect(seriesOnGrid(series, grid)).toEqual([1, null, 4]);
  });

  it('takes the largest value when several series share a point', () => {
    const grid = { startSec: 0, endSec: 60, stepSeconds: 60, length: 2 };
    const series = [
      { metric: { a: '1' }, values: [[0, 2]] as Array<[number, number]> },
      { metric: { a: '2' }, values: [[0, 5]] as Array<[number, number]> },
    ];
    expect(seriesOnGrid(series, grid)).toEqual([5, null]);
  });

  it('computes the 5xx share, and returns null when there was no traffic', () => {
    expect(serverErrorShare([10, 0, null], [2, 0, null])).toEqual([
      0.2,
      null,
      null,
    ]);
    // No 5xx series at a point with traffic means no 5xx responses.
    expect(serverErrorShare([4], [null])).toEqual([0]);
  });

  it('clamps limits into range and falls back for junk input', () => {
    expect(clampLimit(undefined, 50, 200)).toBe(50);
    expect(clampLimit('abc', 50, 200)).toBe(50);
    expect(clampLimit(0, 50, 200)).toBe(1);
    expect(clampLimit(5000, 50, 200)).toBe(200);
    expect(clampLimit('25', 50, 200)).toBe(25);
  });
});
