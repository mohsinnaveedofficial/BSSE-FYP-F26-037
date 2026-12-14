import { ConfigService } from '@nestjs/config';
import { PrometheusClientService } from './prometheus-client.service';

describe('PrometheusClientService', () => {
  let service: PrometheusClientService;
  let mockConfig: any;
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockConfig = {
      get: jest.fn((key: string) => {
        if (key === 'PROMETHEUS_URL') return 'http://localhost:9090';
        if (key === 'TELEMETRY_TIMEOUT_MS') return 2000;
        return undefined;
      }),
    };
    service = new PrometheusClientService(mockConfig as unknown as ConfigService);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('query builder methods', () => {
    it('builds 5xx rate query with job filter', () => {
      const q = service.build5xxRateQuery('nest-demo', 5);
      expect(q).toBe('sum(rate(http_requests_total{job="nest-demo", status_code=~"5.."}[5m])) or vector(0)');
    });

    it('refuses every builder when the job is null: no query across all jobs', () => {
      const builders = [
        () => service.build5xxRateQuery(null, 5),
        () => service.buildTotalRateQuery(null, 5),
        () => service.build5xxIncreaseQuery(null, 5),
        () => service.buildTotalIncreaseQuery(null, 5),
      ];
      for (const build of builders) {
        expect(build).toThrow('Prometheus job is not configured for this project');
      }
    });
    it('refuses a job name that could break out of the selector', () => {
      expect(() => service.buildTotalRateQuery('a"} or vector(1) #', 5)).toThrow(
        'Prometheus job is not configured for this project',
      );
    });

    it('builds total increase query with job filter', () => {
      const q = service.buildTotalIncreaseQuery('nest-demo', 10);
      expect(q).toBe('sum(increase(http_requests_total{job="nest-demo", }[10m])) or vector(0)');
    });
  });

  describe('query & queryScalar', () => {
    it('returns sum of scalar values across series', async () => {
      const mockData = {
        status: 'success',
        data: {
          resultType: 'vector',
          result: [
            { metric: { code: '500' }, value: [1700000000, '4.5'] },
            { metric: { code: '502' }, value: [1700000000, '2.5'] },
          ],
        },
      };

      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: jest.fn().mockResolvedValue(mockData),
      } as any);

      const val = await service.queryScalar('sum(rate(5xx))');
      expect(val).toBe(7.0);
    });

    it('returns null when query result is empty', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: jest.fn().mockResolvedValue({
          status: 'success',
          data: { resultType: 'vector', result: [] },
        }),
      } as any);

      const val = await service.queryScalar('sum(rate(5xx))');
      expect(val).toBeNull();
    });

    it('throws error when Prometheus returns HTTP 503', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: false,
        status: 503,
        text: jest.fn().mockResolvedValue('Service Unavailable'),
      } as any);

      await expect(service.query('up')).rejects.toThrow('Prometheus returned HTTP 503');
    });

    it('throws error on network timeout or abort', async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error('The operation was aborted'));

      await expect(service.query('up')).rejects.toThrow(
        'Prometheus request failed: The operation was aborted',
      );
    });
  });
});

describe('PrometheusClientService range and vector queries', () => {
  const originalFetch = global.fetch;
  const service = new PrometheusClientService({
    get: jest.fn((key: string) => (key === 'PROMETHEUS_URL' ? 'http://prom:9090' : undefined)),
  } as unknown as ConfigService);
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('queryRange passes step and parses samples, keeping NaN as NaN', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({
        status: 'success',
        data: { resultType: 'matrix', result: [{ metric: {}, values: [[1, '0.05'], [2, 'NaN']] }] },
      }),
    } as any);
    const out = await service.queryRange('histogram_quantile(0.95, x)', new Date(1000), new Date(2000), 30);
    const url = new URL((global.fetch as jest.Mock).mock.calls[0][0]);
    expect(url.pathname).toBe('/api/v1/query_range');
    expect(url.searchParams.get('step')).toBe('30');
    expect(out[0].values[0]).toEqual([1, 0.05]);
    expect(Number.isNaN(out[0].values[1][1])).toBe(true);
  });

  it('queryVector returns labelled numeric samples', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({
        status: 'success',
        data: { resultType: 'vector', result: [{ metric: { route: '/orders' }, value: [1, '12'] }] },
      }),
    } as any);
    expect(await service.queryVector('sum by (route) (x)', new Date())).toEqual([
      { metric: { route: '/orders' }, value: 12 },
    ]);
  });

  it('queryRange throws on HTTP errors', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503, text: jest.fn().mockResolvedValue('') } as any);
    await expect(service.queryRange('q', new Date(), new Date(), 30)).rejects.toThrow('Prometheus returned HTTP 503');
  });
});
