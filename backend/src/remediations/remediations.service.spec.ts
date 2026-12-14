import { ConflictException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { AuditActorType, RemediationStatus, RemediationType } from './enums/remediation.enums';
import { IncidentState } from '../incidents/enums/incident-state.enum';
import { Role } from '../users/enums/role.enum';
import { User } from '../users/entities/user.entity';
import { RemediationsService } from './remediations.service';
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

const admin = { id: 'user-admin', role: Role.ADMIN } as User;
const member = { id: 'user-member', role: Role.TEAM_MEMBER } as User;

describe('RemediationsService', () => {
  let remediations: ReturnType<typeof mockRepo>;
  let incidents: ReturnType<typeof mockRepo>;
  let queue: { add: jest.Mock };
  let projects: { findOne: jest.Mock };
  let context: { buildRollbackContext: jest.Mock };
  let audit: { record: jest.Mock };
  let notifier: { approvalNeeded: jest.Mock; result: jest.Mock };
  let service: RemediationsService;

  beforeEach(() => {
    remediations = mockRepo();
    incidents = mockRepo();
    queue = { add: jest.fn().mockResolvedValue(undefined) };
    projects = { findOne: jest.fn().mockResolvedValue(makeProject()) };
    context = {
      buildRollbackContext: jest.fn().mockResolvedValue({
        ctx: safeSafetyContext(),
        rollbackTo: makeRelease({ id: 'rel-good', sha: 'goodsha7654321' }),
      }),
    };
    audit = { record: jest.fn().mockResolvedValue({}) };
    notifier = { approvalNeeded: jest.fn(), result: jest.fn() };
    service = new RemediationsService(
      remediations as never,
      incidents as never,
      queue as never,
      projects as never,
      context as never,
      audit as never,
      notifier as never,
      testConfig(),
    );
  });

  describe('recommendForIncident', () => {
    it('stores a PENDING ROLLBACK recommendation with reasons, confidence and the uncalibrated flag', async () => {
      incidents.findOne.mockResolvedValue(
        makeIncident({ project: makeProject(), release: makeRelease() }),
      );

      const outcome = await service.recommendForIncident('inc-1', NOW);

      expect(outcome.status).toBe('CREATED');
      const saved = remediations.save.mock.calls[0][0];
      expect(saved.type).toBe(RemediationType.ROLLBACK);
      expect(saved.status).toBe(RemediationStatus.PENDING);
      expect(saved.recommendedBy).toBe('system');
      expect(saved.confidenceUncalibrated).toBe(true);
      expect(saved.reasons.map((r: { rule: string }) => r.rule)).toContain('R4_CODE_CHANGE_ROLLBACK');
      expect(saved.idempotencyKey).toBe('system:inc-1:ROLLBACK:rel-good');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'remediation.recommended',
          actor: { type: AuditActorType.SYSTEM },
        }),
      );
      expect(notifier.approvalNeeded).toHaveBeenCalledTimes(1);
    });

    it('is idempotent: a repeat returns the stored row and sends no second alert', async () => {
      incidents.findOne.mockResolvedValue(makeIncident({ project: makeProject(), release: makeRelease() }));
      // A second run hits the unique key. isUniqueViolation needs a real QueryFailedError.
      const { QueryFailedError } = jest.requireActual('typeorm');
      remediations.save.mockRejectedValueOnce(
        new QueryFailedError('insert', [], Object.assign(new Error('dup'), { code: '23505' })),
      );
      remediations.findOne.mockResolvedValueOnce(makeRemediation({ id: 'existing' }));

      const outcome = await service.recommendForIncident('inc-1', NOW);

      expect(outcome).toEqual({ status: 'EXISTING', remediationId: 'existing' });
      expect(notifier.approvalNeeded).not.toHaveBeenCalled();
    });

    it('skips incidents that are not at SUSPECT_FOUND or NOTIFIED', async () => {
      incidents.findOne.mockResolvedValue(
        makeIncident({ state: IncidentState.ANALYZING, project: makeProject(), release: makeRelease() }),
      );
      const outcome = await service.recommendForIncident('inc-1', NOW);
      expect(outcome.status).toBe('SKIPPED');
      expect(remediations.save).not.toHaveBeenCalled();
    });

    it('records a migration block and stores NOTIFY_ONLY', async () => {
      context.buildRollbackContext.mockResolvedValue({
        ctx: safeSafetyContext({ badRelease: { id: 'rel-bad', hasMigration: true } }),
        rollbackTo: makeRelease({ id: 'rel-good' }),
      });
      incidents.findOne.mockResolvedValue(makeIncident({ project: makeProject(), release: makeRelease() }));

      await service.recommendForIncident('inc-1', NOW);

      const saved = remediations.save.mock.calls[0][0];
      expect(saved.type).toBe(RemediationType.NOTIFY_ONLY);
      expect(saved.safetyBlocks.map((b: { code: string }) => b.code)).toContain('MIGRATION_IN_RELEASE');
    });
  });

  describe('requestForIncident', () => {
    beforeEach(() => {
      incidents.findOne.mockResolvedValue(makeIncident({ project: makeProject(), release: makeRelease() }));
    });

    it('lets a member request a rollback: PENDING, flagged requestedByMember, with the request audited', async () => {
      const saved = await service.requestForIncident({
        incidentId: 'inc-1',
        user: member,
        dto: { type: RemediationType.ROLLBACK, comment: 'looks bad' },
        ip: '10.0.0.5',
        now: NOW,
      });

      expect(saved.status).toBe(RemediationStatus.PENDING);
      expect(saved.requestedByMember).toBe(true);
      expect(saved.recommendedBy).toBe('user-member');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'remediation.requested',
          actor: { type: AuditActorType.USER, id: 'user-member', ip: '10.0.0.5' },
        }),
      );
      expect(notifier.approvalNeeded).toHaveBeenCalled();
    });

    it('stores a rollback that fails a safety rule as REFUSED, with the reasons', async () => {
      context.buildRollbackContext.mockResolvedValue({
        ctx: safeSafetyContext({ rollbacksInWindow: 2 }),
        rollbackTo: makeRelease({ id: 'rel-good' }),
      });

      const saved = await service.requestForIncident({
        incidentId: 'inc-1',
        user: member,
        dto: { type: RemediationType.ROLLBACK },
        ip: null,
        now: NOW,
      });

      expect(saved.status).toBe(RemediationStatus.REFUSED);
      expect(saved.safetyBlocks.map((b) => b.code)).toContain('ROLLBACK_RATE_LIMITED');
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'remediation.refused' }));
      expect(notifier.result).toHaveBeenCalled();
    });

    it('records the UNCERTAIN warning on a manual rollback request', async () => {
      context.buildRollbackContext.mockResolvedValue({
        ctx: safeSafetyContext({ causeVerdict: 'UNCERTAIN' }),
        rollbackTo: makeRelease({ id: 'rel-good' }),
      });

      const saved = await service.requestForIncident({
        incidentId: 'inc-1',
        user: admin,
        dto: { type: RemediationType.ROLLBACK },
        ip: null,
        now: NOW,
      });

      expect(saved.status).toBe(RemediationStatus.PENDING);
      expect(saved.reasons.map((r: { rule: string }) => r.rule)).toContain('WARNING_UNCERTAIN');
    });

    it('refuses a PROPOSE_PR request when no fix-PR service is wired, and says why', async () => {
      await expect(
        service.requestForIncident({ incidentId: 'inc-1', user: admin, dto: { type: RemediationType.PROPOSE_PR }, ip: null }),
      ).rejects.toBeInstanceOf(UnprocessableEntityException);
    });

    it('returns 404 for an incident in another team\'s project', async () => {
      projects.findOne.mockRejectedValue(new NotFoundException('Project not found'));
      await expect(
        service.requestForIncident({ incidentId: 'inc-1', user: member, dto: { type: RemediationType.NOTIFY_ONLY }, ip: null }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns 409 when an open remediation of the same type exists', async () => {
      remediations.findOne.mockResolvedValue(makeRemediation({ id: 'open-one' }));
      await expect(
        service.requestForIncident({ incidentId: 'inc-1', user: admin, dto: { type: RemediationType.ROLLBACK }, ip: null }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('returns 409 for a closed incident', async () => {
      incidents.findOne.mockResolvedValue(
        makeIncident({ state: IncidentState.RESOLVED, project: makeProject(), release: makeRelease() }),
      );
      await expect(
        service.requestForIncident({ incidentId: 'inc-1', user: admin, dto: { type: RemediationType.NOTIFY_ONLY }, ip: null }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('approve', () => {
    function pendingRollback(overrides = {}) {
      return makeRemediation({
        project: makeProject(),
        incident: makeIncident(),
        targetRelease: makeRelease(),
        ...overrides,
      });
    }

    it('approves a rollback, audits it and queues execution once', async () => {
      remediations.findOne
        .mockResolvedValueOnce(pendingRollback())
        .mockResolvedValueOnce(pendingRollback({ status: RemediationStatus.APPROVED }));

      const result = await service.approve('rem-1', admin, { comment: 'go' }, '10.0.0.9', NOW);

      expect(result.status).toBe(RemediationStatus.APPROVED);
      expect(remediations.update).toHaveBeenCalledWith(
        { id: 'rem-1', status: RemediationStatus.PENDING },
        expect.objectContaining({ status: RemediationStatus.APPROVED, decidedBy: 'user-admin', decisionComment: 'go' }),
      );
      expect(queue.add).toHaveBeenCalledWith(
        'execute',
        { remediationId: 'rem-1' },
        expect.objectContaining({ jobId: 'remediation:rem-1', attempts: 1 }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'remediation.approved', actor: { type: AuditActorType.USER, id: 'user-admin', ip: '10.0.0.9' } }),
      );
    });

    it('returns 409 for an already approved remediation (double approve)', async () => {
      remediations.findOne.mockResolvedValue(pendingRollback({ status: RemediationStatus.APPROVED }));
      await expect(service.approve('rem-1', admin, {}, null, NOW)).rejects.toBeInstanceOf(ConflictException);
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('returns 409 when two approvals race: the conditional update matches no row', async () => {
      remediations.findOne.mockResolvedValue(pendingRollback());
      remediations.update.mockResolvedValue({ affected: 0 });
      await expect(service.approve('rem-1', admin, {}, null, NOW)).rejects.toBeInstanceOf(ConflictException);
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('returns 409 and marks EXPIRED for an expired remediation', async () => {
      remediations.findOne.mockResolvedValue(
        pendingRollback({ expiresAt: new Date(NOW.getTime() - 1000) }),
      );
      await expect(service.approve('rem-1', admin, {}, null, NOW)).rejects.toThrow(/expired/);
      expect(remediations.update).toHaveBeenCalledWith(
        { id: 'rem-1', status: RemediationStatus.PENDING },
        { status: RemediationStatus.EXPIRED },
      );
    });

    it('refuses approval of a PROPOSE_PR when no fix-PR service is wired, and never queues anything', async () => {
      remediations.findOne.mockResolvedValue(pendingRollback({ type: RemediationType.PROPOSE_PR }));
      await expect(service.approve('rem-1', admin, {}, null, NOW)).rejects.toBeInstanceOf(ConflictException);
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('re-checks safety at approval: a newer release refuses the rollback with a recorded reason', async () => {
      remediations.findOne.mockResolvedValue(pendingRollback());
      context.buildRollbackContext.mockResolvedValue({
        ctx: safeSafetyContext({ newerSuccessReleaseExists: true }),
        rollbackTo: makeRelease({ id: 'rel-good' }),
      });

      const error = await service.approve('rem-1', admin, {}, null, NOW).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({ code: 'SAFETY_REFUSED' });
      expect(remediations.update).toHaveBeenCalledWith(
        { id: 'rem-1', status: RemediationStatus.PENDING },
        expect.objectContaining({
          status: RemediationStatus.REFUSED,
          failureReason: 'Refused at approval: NEWER_RELEASE_EXISTS',
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'remediation.refused' }));
      expect(queue.add).not.toHaveBeenCalled();
    });

    it('approves a NOTIFY_ONLY remediation without touching production: it succeeds and notifies', async () => {
      remediations.findOne.mockResolvedValue(pendingRollback({ type: RemediationType.NOTIFY_ONLY }));
      await service.approve('rem-1', admin, {}, null, NOW);
      expect(remediations.update).toHaveBeenCalledWith(
        { id: 'rem-1', status: RemediationStatus.PENDING },
        expect.objectContaining({ status: RemediationStatus.SUCCEEDED }),
      );
      expect(queue.add).not.toHaveBeenCalled();
      expect(notifier.result).toHaveBeenCalled();
    });

    it('returns 404 for a remediation in another team\'s project', async () => {
      remediations.findOne.mockResolvedValue(pendingRollback());
      projects.findOne.mockRejectedValue(new NotFoundException('Project not found'));
      await expect(service.approve('rem-1', admin, {}, null, NOW)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('reject', () => {
    it('rejects a PENDING remediation and audits it', async () => {
      remediations.findOne.mockResolvedValue(
        makeRemediation({ project: makeProject(), incident: makeIncident(), targetRelease: makeRelease() }),
      );
      await service.reject('rem-1', admin, { comment: 'not convinced' }, null, NOW);
      expect(remediations.update).toHaveBeenCalledWith(
        { id: 'rem-1', status: RemediationStatus.PENDING },
        expect.objectContaining({ status: RemediationStatus.REJECTED, decisionComment: 'not convinced' }),
      );
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'remediation.rejected' }));
    });

    it('returns 409 for a remediation that is no longer pending', async () => {
      remediations.findOne.mockResolvedValue(
        makeRemediation({ status: RemediationStatus.SUCCEEDED, project: makeProject() }),
      );
      await expect(service.reject('rem-1', admin, {}, null, NOW)).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('expireDue', () => {
    it('expires overdue PENDING remediations and audits each one', async () => {
      remediations.find
        .mockResolvedValueOnce([makeRemediation({ id: 'old-1' }), makeRemediation({ id: 'old-2' })])
        .mockResolvedValueOnce([]);
      const result = await service.expireDue(NOW);
      expect(result.expired).toBe(2);
      expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'remediation.expired' }));
    });

    it('re-queues approved rollbacks that never started', async () => {
      remediations.find
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([makeRemediation({ id: 'stale', status: RemediationStatus.APPROVED })]);
      const result = await service.expireDue(NOW);
      expect(result.requeued).toBe(1);
      expect(queue.add).toHaveBeenCalledWith('execute', { remediationId: 'stale' }, expect.any(Object));
    });
  });
});
