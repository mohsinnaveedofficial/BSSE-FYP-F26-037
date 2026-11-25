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

    it('builds 5xx rate query without job filter when job is null', () => {
      const q = service.build5xxRateQuery(null, 5);
      expect(q).toBe('sum(rate(http_requests_total{status_code=~"5.."}[5m])) or vector(0)');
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
