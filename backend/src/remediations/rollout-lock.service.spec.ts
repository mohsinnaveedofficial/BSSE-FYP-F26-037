import { RolloutLockService } from './rollout-lock.service';
import { mockRepo, NOW, testConfig } from './remediation-test-utils';

describe('RolloutLockService', () => {
  it('acquires the lock when the upsert returns a row, and releases it with the same token', async () => {
    const locks = mockRepo();
    locks.query.mockResolvedValueOnce([{ token: 'x' }]).mockResolvedValueOnce([]);
    const service = new RolloutLockService(locks as never, testConfig({ lockTtlMinutes: 30 }));

    const handle = await service.acquire('proj-1', 'rem-1', NOW);

    expect(handle).not.toBeNull();
    const [sql, params] = locks.query.mock.calls[0];
    expect(sql).toMatch(/ON CONFLICT \("projectId"\)/);
    expect(sql).toMatch(/WHERE "project_rollout_lock"\."expiresAt" < \$5/);
    expect(params[0]).toBe('proj-1');
    expect(params[1]).toBe(handle!.token);
    expect(params[3].getTime()).toBe(NOW.getTime() + 30 * 60_000);

    await handle!.release();
    const [releaseSql, releaseParams] = locks.query.mock.calls[1];
    expect(releaseSql).toMatch(/DELETE FROM "project_rollout_lock"/);
    expect(releaseParams).toEqual(['proj-1', handle!.token]);
  });

  it('returns null when another rollout holds an unexpired lock', async () => {
    const locks = mockRepo();
    locks.query.mockResolvedValue([]);
    const service = new RolloutLockService(locks as never, testConfig());
    expect(await service.acquire('proj-1', 'rem-2', NOW)).toBeNull();
  });
});
