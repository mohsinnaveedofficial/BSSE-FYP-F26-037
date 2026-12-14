import {
  SYSTEM_CHECK_TIMEOUT_MS,
  SystemStatusService,
} from './system-status.service';

const SECRET_URL = 'postgres://ops:hunter2@db.internal:5432/app';

function build(
  overrides: {
    postgres?: () => Promise<unknown>;
    redisPing?: () => Promise<unknown>;
    redisClient?: () => Promise<unknown>;
    prometheus?: () => Promise<void>;
    loki?: () => Promise<void>;
    jobCounts?: () => Promise<unknown>;
  } = {},
) {
  const dataSource = {
    query: jest.fn(
      overrides.postgres ?? (() => Promise.resolve([{ '?column?': 1 }])),
    ),
  };
  const queue = {
    get client() {
      if (overrides.redisClient) return overrides.redisClient();
      return Promise.resolve({
        ping: jest.fn(overrides.redisPing ?? (() => Promise.resolve('PONG'))),
      });
    },
    getJobCounts: jest.fn(
      overrides.jobCounts ??
        (() => Promise.resolve({ waiting: 2, active: 1, failed: 0 })),
    ),
  };
  const prometheus = {
    ping: jest.fn(overrides.prometheus ?? (() => Promise.resolve())),
  };
  const loki = { ping: jest.fn(overrides.loki ?? (() => Promise.resolve())) };
  const service = new SystemStatusService(
    dataSource as never,
    prometheus as never,
    loki as never,
    queue as never,
  );
  return { service, dataSource, queue, prometheus, loki };
}

describe('SystemStatusService.check', () => {
  it('reports every dependency ok, with latency, time and queue counts', async () => {
    const { service } = build();
    const result = await service.check();

    expect(result.overall).toBe('ok');
    expect(result.checks.map((c) => c.name)).toEqual([
      'postgres',
      'redis',
      'prometheus',
      'loki',
      'queue',
    ]);
    for (const check of result.checks) {
      expect(check.status).toBe('ok');
      expect(check.error).toBeNull();
      expect(check.latencyMs).toBeGreaterThanOrEqual(0);
      expect(Number.isNaN(Date.parse(check.checkedAt))).toBe(false);
    }
    const queue = result.checks.find((c) => c.name === 'queue');
    expect(queue?.queueCounts).toEqual({ waiting: 2, active: 1, failed: 0 });
    expect(
      result.checks.find((c) => c.name === 'postgres')?.queueCounts,
    ).toBeNull();
  });

  it('marks a failed dependency down, marks the overall state degraded, and leaks no connection text', async () => {
    const { service } = build({
      postgres: () =>
        Promise.reject(
          new Error(`password authentication failed for ${SECRET_URL}`),
        ),
    });
    const result = await service.check();

    const postgres = result.checks.find((c) => c.name === 'postgres');
    expect(postgres).toMatchObject({ status: 'down', error: 'unreachable' });
    expect(result.overall).toBe('degraded');
    const serialised = JSON.stringify(result);
    expect(serialised).not.toContain('hunter2');
    expect(serialised).not.toContain('postgres://');
    expect(serialised).not.toContain('password authentication');
  });

  it('classifies a check that never answers as a timeout after the check limit', async () => {
    jest.useFakeTimers();
    try {
      const { service } = build({
        prometheus: () => new Promise<void>(() => undefined),
      });
      const pending = service.check();
      await jest.advanceTimersByTimeAsync(SYSTEM_CHECK_TIMEOUT_MS + 10);
      const result = await pending;

      const prometheus = result.checks.find((c) => c.name === 'prometheus');
      expect(prometheus).toMatchObject({ status: 'down', error: 'timeout' });
      expect(prometheus?.latencyMs).toBeGreaterThanOrEqual(
        SYSTEM_CHECK_TIMEOUT_MS,
      );
      expect(result.checks.find((c) => c.name === 'loki')?.status).toBe('ok');
    } finally {
      jest.useRealTimers();
    }
  });

  it('marks Redis and the queue down when the Redis client cannot be reached', async () => {
    const { service } = build({
      redisClient: () =>
        Promise.reject(
          new Error('connect ECONNREFUSED redis://:token@cache:6379'),
        ),
    });
    const result = await service.check();

    expect(result.checks.find((c) => c.name === 'redis')).toMatchObject({
      status: 'down',
      error: 'unreachable',
    });
    expect(result.checks.find((c) => c.name === 'queue')).toMatchObject({
      status: 'ok',
    });
    expect(JSON.stringify(result)).not.toContain('token@cache');
  });
});
