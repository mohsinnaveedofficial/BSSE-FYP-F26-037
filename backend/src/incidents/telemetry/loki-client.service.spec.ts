import { ConfigService } from '@nestjs/config';
import { LokiClientService } from './loki-client.service';

describe('LokiClientService', () => {
  let service: LokiClientService;
  let mockConfig: any;
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockConfig = {
      get: jest.fn((key: string) => {
        if (key === 'LOKI_URL') return 'http://localhost:3100';
        if (key === 'TELEMETRY_TIMEOUT_MS') return 2000;
        return undefined;
      }),
    };
    service = new LokiClientService(mockConfig as unknown as ConfigService);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('buildLogQuery', () => {
    it('constructs query with error filters by default', () => {
      const q = service.buildLogQuery({ app: 'nest-demo', env: 'production' }, true);
      expect(q).toBe('{app="nest-demo", env="production"} | json | level="error" or statusCode >= 500');
    });

    it('constructs query without error filters when filterError is false', () => {
      const q = service.buildLogQuery({ app: 'nest-demo' }, false);
      expect(q).toBe('{app="nest-demo"}');
    });

    it('refuses to build a query without labels: no fallback app label', () => {
      expect(() => service.buildLogQuery(null, false)).toThrow(
        'Loki labels are not configured for this project',
      );
      expect(() => service.buildLogQuery({}, true)).toThrow('not configured');
      expect(() => service.buildLogQuery({ 'bad-name': 'x' }, false)).toThrow('not configured');
    });
  });

  describe('queryRange', () => {
    it('returns parsed log entries on successful HTTP 200 response', async () => {
      const mockResponseData = {
        status: 'success',
        data: {
          resultType: 'streams',
          result: [
            {
              stream: { app: 'nest-demo' },
              values: [
                ['1700000000000000000', '{"level":"error","message":"crash"}'],
              ],
            },
          ],
        },
      };

      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: jest.fn().mockResolvedValue(mockResponseData),
      } as any);

      const start = new Date('2026-01-01T00:00:00Z');
      const end = new Date('2026-01-01T00:05:00Z');
      const results = await service.queryRange('{app="nest-demo"}', start, end);

      expect(results).toHaveLength(1);
      expect(results[0].line).toContain('crash');
      expect(results[0].stream.app).toBe('nest-demo');
    });

    it('throws error when Loki returns non-200 HTTP status', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 502,
        text: jest.fn().mockResolvedValue('Bad Gateway'),
      } as any);

      const start = new Date();
      const end = new Date();

      await expect(service.queryRange('{app="nest-demo"}', start, end)).rejects.toThrow(
        'Loki returned HTTP 502',
      );
    });

    it('throws error when fetch throws network error or timeout', async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error('Connection timed out'));

      const start = new Date();
      const end = new Date();

      await expect(service.queryRange('{app="nest-demo"}', start, end)).rejects.toThrow(
        'Loki request failed: Connection timed out',
      );
    });
  });
});

describe('LokiClientService metric queries', () => {
  const originalFetch = global.fetch;
  const service = new LokiClientService({
    get: jest.fn((key: string) => (key === 'LOKI_URL' ? 'http://loki:3100/' : undefined)),
  } as unknown as ConfigService);
  afterEach(() => {
    global.fetch = originalFetch;
  });
  const respond = (result: unknown) => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({ status: 'success', data: { result } }),
    } as any);
  };

  it('queryMetricRange sends step and returns numeric series', async () => {
    respond([{ metric: { version: '1.0' }, values: [[1700000030, '4'], [1700000060, '0']] }]);
    const out = await service.queryMetricRange(
      'sum(count_over_time({app="x"}[30s]))',
      new Date(1700000000_000),
      new Date(1700000060_000),
      30,
    );
    const url = new URL((global.fetch as jest.Mock).mock.calls[0][0]);
    expect(url.pathname).toBe('/loki/api/v1/query_range');
    expect(url.searchParams.get('step')).toBe('30');
    expect(url.searchParams.get('start')).toBe('1700000000');
    expect(out).toEqual([{ metric: { version: '1.0' }, values: [[1700000030, 4], [1700000060, 0]] }]);
  });

  it('queryInstant and queryScalar read vectors', async () => {
    respond([
      { metric: { version: 'a' }, value: [1700000060, '3'] },
      { metric: { version: 'b' }, value: [1700000060, '2'] },
    ]);
    expect(await service.queryInstant('q', new Date(1700000060_000))).toEqual([
      { metric: { version: 'a' }, value: 3 },
      { metric: { version: 'b' }, value: 2 },
    ]);
    respond([{ metric: {}, value: [1, '3'] }, { metric: {}, value: [1, 'NaN'] }, { metric: {}, value: [1, '2'] }]);
    expect(await service.queryScalar('q', new Date())).toBe(5);
    respond([]);
    expect(await service.queryScalar('q', new Date())).toBe(0);
  });

  it('metric queries throw on HTTP errors', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500, text: jest.fn().mockResolvedValue('boom') } as any);
    await expect(service.queryMetricRange('q', new Date(), new Date(), 30)).rejects.toThrow('Loki returned HTTP 500');
  });

  it('queryRange can read the most recent lines first', async () => {
    respond([]);
    await service.queryRange('{app="x"}', new Date(), new Date(), 500, 'BACKWARD');
    const url = new URL((global.fetch as jest.Mock).mock.calls[0][0]);
    expect(url.searchParams.get('direction')).toBe('BACKWARD');
    expect(url.searchParams.get('limit')).toBe('500');
  });
});
