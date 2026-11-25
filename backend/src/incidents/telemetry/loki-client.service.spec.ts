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

    it('falls back to app="nest-demo" when labels are null', () => {
      const q = service.buildLogQuery(null, false);
      expect(q).toBe('{app="nest-demo"}');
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
