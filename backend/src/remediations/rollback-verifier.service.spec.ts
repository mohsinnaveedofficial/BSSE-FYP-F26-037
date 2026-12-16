import { Incident } from '../incidents/entities/incident.entity';
import { RollbackVerifierService } from './rollback-verifier.service';
import { makeIncident, makeProject, testConfig } from './remediation-test-utils';

class TestVerifier extends RollbackVerifierService {
  sleeps: number[] = [];
  protected sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    return Promise.resolve();
  }
}

describe('RollbackVerifierService', () => {
  const originalFetch = global.fetch;
  let prometheus: Record<string, jest.Mock>;
  let loki: Record<string, jest.Mock>;
  let verifier: TestVerifier;

  beforeEach(() => {
    prometheus = {
      queryScalar: jest.fn(),
      build5xxIncreaseQuery: jest.fn().mockReturnValue('5xx'),
      buildTotalIncreaseQuery: jest.fn().mockReturnValue('total'),
    };
    loki = {
      queryScalar: jest.fn(),
      buildLogQuery: jest.fn().mockReturnValue('{app="checkout-api"} | json'),
    };
    verifier = new TestVerifier(prometheus as never, loki as never, testConfig());
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  describe('checkHealth', () => {
    it('succeeds on a later attempt after a 503', async () => {
      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 503 })
        .mockResolvedValueOnce({ ok: true, status: 200 }) as never;

      const result = await verifier.checkHealth('https://checkout.example.test/health');

      expect(result).toEqual({ ok: true, attempts: 2, lastStatus: 200, error: null });
      expect(verifier.sleeps).toEqual([10]);
    });

    it('gives up after retries + 1 attempts with the last error', async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error('ECONNREFUSED')) as never;

      const result = await verifier.checkHealth('https://checkout.example.test/health');

      expect(result.ok).toBe(false);
      expect(result.attempts).toBe(3);
      expect(result.error).toMatch(/ECONNREFUSED/);
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });
  });

  describe('checkRecovery', () => {
    const incident: Incident = makeIncident();

    it('is not recovery when the project has no telemetry configured', async () => {
      const result = await verifier.checkRecovery({
        project: makeProject({ prometheusJob: null, lokiLabels: null }),
        incident,
        now: new Date(),
      });
      expect(result.recovered).toBe(false);
      expect(prometheus.queryScalar).not.toHaveBeenCalled();
    });

    it('is not recovery without request traffic in the window', async () => {
      prometheus.queryScalar.mockResolvedValueOnce(0).mockResolvedValueOnce(0);
      loki.queryScalar.mockResolvedValue(0);
      const result = await verifier.checkRecovery({ project: makeProject(), incident, now: new Date() });
      expect(result.recovered).toBe(false);
      expect(result.reasons.join(' ')).toMatch(/No request traffic/);
    });

    it('is recovery when the 5xx share and error-log rate are within the baseline limits', async () => {
      // Baseline 5xx share 0.01 -> limit 0.01 * 1.5 + 0.005 = 0.02. Current 5 / 500 = 0.01.
      prometheus.queryScalar.mockResolvedValueOnce(5).mockResolvedValueOnce(500);
      // Baseline 2 errors over 5 minutes = 0.4/min -> limit 0.4 * 1.5 + 0.5 = 1.1/min. Current 5 over 5 minutes = 1/min.
      loki.queryScalar.mockResolvedValue(5);

      const result = await verifier.checkRecovery({ project: makeProject(), incident, now: new Date() });

      expect(result.recovered).toBe(true);
      expect(result.reasons).toEqual([]);
      expect(loki.queryScalar.mock.calls[0][0]).toContain('count_over_time');
    });

    it('is not recovery when the 5xx share is still above the limit', async () => {
      prometheus.queryScalar.mockResolvedValueOnce(50).mockResolvedValueOnce(500);
      loki.queryScalar.mockResolvedValue(5);
      const result = await verifier.checkRecovery({ project: makeProject(), incident, now: new Date() });
      expect(result.recovered).toBe(false);
      expect(result.reasons.join(' ')).toMatch(/5xx share 10\.00%/);
    });

    it('is not recovery when error logs are still above the limit', async () => {
      prometheus.queryScalar.mockResolvedValueOnce(5).mockResolvedValueOnce(500);
      loki.queryScalar.mockResolvedValue(20);
      const result = await verifier.checkRecovery({ project: makeProject(), incident, now: new Date() });
      expect(result.recovered).toBe(false);
      expect(result.reasons.join(' ')).toMatch(/Error logs/);
    });
  });
});
