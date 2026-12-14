import { IncidentState } from '../incidents/enums/incident-state.enum';
import { ReleaseKind } from '../github/enums/release-kind.enum';
import { RemediationStatus, RemediationType } from './enums/remediation.enums';
import { RollbackExecutorService } from './rollback-executor.service';
import {
  makeIncident,
  makeProject,
  makeRelease,
  makeRemediation,
  mockRepo,
  NOW,
  safeSafetyContext,
  testConfig,
} from './remediation-test-utils';

/** No real waiting: sleeps are recorded instead of slept. */
class TestExecutor extends RollbackExecutorService {
  sleeps: number[] = [];
  protected sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    return Promise.resolve();
  }
}

describe('RollbackExecutorService', () => {
  let remediations: ReturnType<typeof mockRepo>;
  let releases: ReturnType<typeof mockRepo>;
  let incidents: ReturnType<typeof mockRepo>;
  let incidentsService: { transitionState: jest.Mock; addTimelineNote: jest.Mock };
  let context: { buildRollbackContext: jest.Mock };
  let target: { rollback: jest.Mock };
  let targets: { resolve: jest.Mock };
  let lockRelease: jest.Mock;
  let locks: { acquire: jest.Mock };
  let verifier: { checkHealth: jest.Mock; checkRecovery: jest.Mock };
  let audit: { record: jest.Mock };
  let notifier: { result: jest.Mock };
  let executor: TestExecutor;
  let approved: ReturnType<typeof makeRemediation>;

  beforeEach(() => {
    approved = makeRemediation({
      status: RemediationStatus.APPROVED,
      project: makeProject(),
      incident: makeIncident(),
      targetRelease: makeRelease(),
      rollbackToRelease: makeRelease({ id: 'rel-good', sha: 'goodsha7654321' }),
    });

    remediations = mockRepo();
    remediations.findOne.mockResolvedValue(approved);
    releases = mockRepo();
    releases.findOne.mockResolvedValue(
      makeRelease({ id: 'rel-rollback', kind: ReleaseKind.ROLLBACK, status: 'success', remediationId: 'rem-1' }),
    );
    releases.save.mockImplementation(async (value: object) => ({ id: 'rel-local-rollback', ...value }));
    incidents = mockRepo();
    incidents.findOne.mockResolvedValue(makeIncident({ state: IncidentState.SUSPECT_FOUND }));
    incidentsService = {
      transitionState: jest.fn().mockResolvedValue({}),
      addTimelineNote: jest.fn().mockResolvedValue(undefined),
    };
    context = {
      buildRollbackContext: jest.fn().mockResolvedValue({
        ctx: safeSafetyContext(),
        rollbackTo: makeRelease({ id: 'rel-good', sha: 'goodsha7654321', environment: 'production' }),
      }),
    };
    target = { rollback: jest.fn().mockResolvedValue({ mode: 'ASYNC_RELEASE' }) };
    targets = { resolve: jest.fn().mockReturnValue(target) };
    lockRelease = jest.fn().mockResolvedValue(undefined);
    locks = { acquire: jest.fn().mockResolvedValue({ token: 't', release: lockRelease }) };
    verifier = {
      checkHealth: jest.fn().mockResolvedValue({ ok: true, attempts: 1, lastStatus: 200, error: null }),
      checkRecovery: jest.fn().mockResolvedValue({ recovered: true, reasons: [], measurements: {} }),
    };
    audit = { record: jest.fn().mockResolvedValue({}) };
    notifier = { result: jest.fn() };

    executor = new TestExecutor(
      remediations as never,
      releases as never,
      incidents as never,
      incidentsService as never,
      context as never,
      targets as never,
      locks as never,
      verifier as never,
      audit as never,
      notifier as never,
      testConfig(),
    );
  });

  const actions = () => audit.record.mock.calls.map((c) => c[0].action);

  describe('safety refusals (checked again at execution)', () => {
    it.each<[string, Record<string, unknown>, string]>([
      ['a migration release', { badRelease: { id: 'rel-bad', hasMigration: true } }, 'MIGRATION_IN_RELEASE'],
      ['no previous successful release', { rollbackTo: null }, 'NO_PREVIOUS_SUCCESS'],
      ['a second rollback for the incident', { secondRollbackForIncident: true }, 'SECOND_ROLLBACK_FOR_INCIDENT'],
      ['the flap limit', { rollbacksInWindow: 2 }, 'ROLLBACK_RATE_LIMITED'],
    ])('refuses %s without dispatching anything', async (_label, overrides, code) => {
      context.buildRollbackContext.mockResolvedValue({
        ctx: safeSafetyContext(overrides),
        rollbackTo: overrides.rollbackTo === null ? null : makeRelease({ id: 'rel-good' }),
      });

      const outcome = await executor.execute('rem-1', NOW);

      expect(outcome).toBe('REFUSED');
      expect(target.rollback).not.toHaveBeenCalled();
      const refusal = remediations.update.mock.calls.find((c) => c[1].status === RemediationStatus.REFUSED);
      expect(refusal?.[1].safetyBlocks.map((b: { code: string }) => b.code)).toContain(code);
      expect(actions()).toEqual(['remediation.execution_started', 'remediation.refused']);
      expect(incidentsService.addTimelineNote).toHaveBeenCalled();
      expect(lockRelease).toHaveBeenCalled();
    });
  });

  describe('lock and claim', () => {
    it('returns LOCK_BUSY and changes nothing when another rollout holds the project lock', async () => {
      locks.acquire.mockResolvedValue(null);
      expect(await executor.execute('rem-1', NOW)).toBe('LOCK_BUSY');
      expect(remediations.update).not.toHaveBeenCalled();
      expect(target.rollback).not.toHaveBeenCalled();
    });

    it('does nothing for a remediation that is not APPROVED (retry-safe)', async () => {
      remediations.findOne.mockResolvedValue({ ...approved, status: RemediationStatus.SUCCEEDED });
      expect(await executor.execute('rem-1', NOW)).toBe('SKIPPED');
      expect(target.rollback).not.toHaveBeenCalled();
    });

    it('does nothing when another worker already claimed the row', async () => {
      remediations.update.mockResolvedValueOnce({ affected: 0 });
      expect(await executor.execute('rem-1', NOW)).toBe('SKIPPED');
      expect(target.rollback).not.toHaveBeenCalled();
      expect(lockRelease).toHaveBeenCalled();
    });

    it('always releases the lock, even when the rollback fails', async () => {
      target.rollback.mockRejectedValue(new Error('boom'));
      await executor.execute('rem-1', NOW);
      expect(lockRelease).toHaveBeenCalledTimes(1);
    });
  });

  describe('success', () => {
    it('marks SUCCEEDED, resolves the incident with a timeline event, and notifies', async () => {
      const outcome = await executor.execute('rem-1', NOW);

      expect(outcome).toBe('SUCCEEDED');
      expect(target.rollback).toHaveBeenCalledWith(
        expect.objectContaining({ remediationId: 'rem-1', rollbackTo: expect.objectContaining({ sha: 'goodsha7654321' }) }),
      );
      expect(verifier.checkHealth).toHaveBeenCalledTimes(1);
      expect(executor.sleeps).toEqual([5 * 60 * 1000]);
      expect(verifier.checkRecovery).toHaveBeenCalledTimes(1);
      expect(incidentsService.transitionState).toHaveBeenCalledWith(
        expect.anything(),
        IncidentState.RESOLVED,
        expect.stringContaining('Auto-resolved'),
        'system:remediation',
      );
      const success = remediations.update.mock.calls.find((c) => c[1].status === RemediationStatus.SUCCEEDED);
      expect(success?.[1].verification).toMatchObject({ rollbackReleaseId: 'rel-rollback' });
      expect(actions()).toEqual(['remediation.execution_started', 'remediation.succeeded']);
      expect(notifier.result).toHaveBeenCalledWith('rem-1');
    });

    it('records a SYNC (local compose) rollback as a ROLLBACK release and then succeeds', async () => {
      target.rollback.mockResolvedValue({ mode: 'SYNC' });
      const outcome = await executor.execute('rem-1', NOW);
      expect(outcome).toBe('SUCCEEDED');
      expect(releases.save).toHaveBeenCalledWith(
        expect.objectContaining({ kind: ReleaseKind.ROLLBACK, remediationId: 'rem-1', sha: 'goodsha7654321' }),
      );
    });
  });

  describe('failures keep the incident open and are never retried', () => {
    it('a failed health check ends FAILED, skips recovery, and leaves the incident open', async () => {
      verifier.checkHealth.mockResolvedValue({ ok: false, attempts: 3, lastStatus: 503, error: null });

      const outcome = await executor.execute('rem-1', NOW);

      expect(outcome).toBe('FAILED');
      expect(verifier.checkRecovery).not.toHaveBeenCalled();
      expect(incidentsService.transitionState).not.toHaveBeenCalled();
      expect(incidentsService.addTimelineNote).toHaveBeenCalledWith(
        'inc-1',
        expect.stringMatching(/Rollback failed: Health check failed.*incident stays open/),
        'system:remediation',
      );
      const failure = remediations.update.mock.calls.find((c) => c[1].status === RemediationStatus.FAILED);
      expect(failure?.[1].failureReason).toMatch(/HTTP 503/);
      expect(actions()).toContain('remediation.failed');
      expect(notifier.result).toHaveBeenCalled();
    });

    it('a failed recovery check ends FAILED and leaves the incident open', async () => {
      verifier.checkRecovery.mockResolvedValue({
        recovered: false,
        reasons: ['5xx share 9.00% is above the limit 2.00%'],
        measurements: {},
      });
      expect(await executor.execute('rem-1', NOW)).toBe('FAILED');
      expect(incidentsService.transitionState).not.toHaveBeenCalled();
      const failure = remediations.update.mock.calls.find((c) => c[1].status === RemediationStatus.FAILED);
      expect(failure?.[1].failureReason).toMatch(/Recovery not confirmed/);
    });

    it('a recovery check that throws ends FAILED instead of hanging the row in EXECUTING', async () => {
      verifier.checkRecovery.mockRejectedValue(new Error('Prometheus unreachable'));
      expect(await executor.execute('rem-1', NOW)).toBe('FAILED');
      const failure = remediations.update.mock.calls.find((c) => c[1].status === RemediationStatus.FAILED);
      expect(failure?.[1].failureReason).toMatch(/Prometheus unreachable/);
    });

    it('a dispatch error ends FAILED after exactly one attempt (no retry loop)', async () => {
      target.rollback.mockRejectedValue(new Error('workflow not found'));
      expect(await executor.execute('rem-1', NOW)).toBe('FAILED');
      expect(target.rollback).toHaveBeenCalledTimes(1);
      expect(verifier.checkHealth).not.toHaveBeenCalled();
    });

    it('a rollback deployment that never succeeds in time ends FAILED after bounded polling', async () => {
      releases.findOne.mockResolvedValue(null);
      expect(await executor.execute('rem-1', NOW)).toBe('FAILED');
      const failure = remediations.update.mock.calls.find((c) => c[1].status === RemediationStatus.FAILED);
      expect(failure?.[1].failureReason).toMatch(/No successful rollback deployment arrived/);
      // timeout 1 minute / poll 1 s: 60 polls, 59 sleeps between them.
      expect(releases.findOne.mock.calls.length).toBe(60);
    });

    it('an unexpected error after the claim does not leave the row EXECUTING', async () => {
      context.buildRollbackContext.mockRejectedValue(new Error('db connection lost'));
      expect(await executor.execute('rem-1', NOW)).toBe('FAILED');
      const failure = remediations.update.mock.calls.find((c) => c[1].status === RemediationStatus.FAILED);
      expect(failure?.[1].failureReason).toMatch(/Unexpected error: db connection lost/);
    });
  });
});
