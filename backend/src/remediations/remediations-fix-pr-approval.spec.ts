import { ConflictException } from '@nestjs/common';
import { ROLES_KEY } from '../auth/auth.constants';
import { Role } from '../users/enums/role.enum';
import { User } from '../users/entities/user.entity';
import { RemediationsController } from './remediations.controller';
import { RemediationsService } from './remediations.service';
import { RemediationStatus, RemediationType } from './enums/remediation.enums';

const NOW = new Date('2026-01-03T10:00:00Z');
const admin = { id: 'admin-1', role: Role.ADMIN } as User;

function prRemediation(status: RemediationStatus) {
  return {
    id: 'rem-1',
    incidentId: 'inc-1',
    projectId: 'proj-1',
    type: RemediationType.PROPOSE_PR,
    status,
    expiresAt: new Date('2030-01-01T00:00:00Z'),
    incident: { id: 'inc-1', projectId: 'proj-1', state: 'SUSPECT_FOUND', suspects: [{ sha: 'b'.repeat(40) }] },
    project: { id: 'proj-1', fixPrEnabled: true },
    targetRelease: null,
    rollbackToRelease: null,
  };
}

/** Builds the service with the same positional order as remediations.service.spec.ts, plus the fix-PR service last. */
function build(fixPr: Record<string, jest.Mock> | undefined) {
  const remediations = {
    findOne: jest.fn(),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const queue = { add: jest.fn().mockResolvedValue({}) };
  const projects = { findOne: jest.fn().mockResolvedValue({ id: 'proj-1' }) };
  const audit = { record: jest.fn().mockResolvedValue({}) };
  const notifier = { result: jest.fn(), approvalNeeded: jest.fn() };
  const service = new RemediationsService(
    remediations as never,
    { findOne: jest.fn() } as never,
    queue as never,
    projects as never,
    {} as never,
    audit as never,
    notifier as never,
    { rollbackMinSuspectScore: 40, ttlMinutes: 120 } as never,
    fixPr as never,
  );
  return { service, remediations, queue };
}

describe('approving a PROPOSE_PR remediation', () => {
  it('starts the fix attempt through the fix-PR service and does not run the rollback executor', async () => {
    const fixPr = {
      startForApproval: jest.fn(async (params: { moveToApproved: () => Promise<boolean> }) => {
        await params.moveToApproved();
        return { id: 'att-1' };
      }),
    };
    const { service, remediations, queue } = build(fixPr);
    remediations.findOne
      .mockResolvedValueOnce(prRemediation(RemediationStatus.PENDING))
      .mockResolvedValueOnce({ ...prRemediation(RemediationStatus.APPROVED) });

    const result = await service.approve('rem-1', admin, {}, null, NOW);

    expect(fixPr.startForApproval).toHaveBeenCalledTimes(1);
    expect(remediations.update).toHaveBeenCalledWith(
      { id: 'rem-1', status: RemediationStatus.PENDING },
      expect.objectContaining({ status: RemediationStatus.APPROVED, decidedBy: 'admin-1' }),
    );
    expect(queue.add).not.toHaveBeenCalled();
    expect(result.status).toBe(RemediationStatus.APPROVED);
  });

  it('answers 409 to a second approval of the same remediation, and starts nothing twice', async () => {
    const fixPr = {
      startForApproval: jest.fn(async (params: { moveToApproved: () => Promise<boolean> }) => {
        await params.moveToApproved();
        return { id: 'att-1' };
      }),
    };
    const { service, remediations } = build(fixPr);
    remediations.findOne
      .mockResolvedValueOnce(prRemediation(RemediationStatus.PENDING))
      .mockResolvedValueOnce(prRemediation(RemediationStatus.APPROVED));
    await service.approve('rem-1', admin, {}, null, NOW);

    remediations.findOne.mockResolvedValueOnce(prRemediation(RemediationStatus.APPROVED));
    await expect(service.approve('rem-1', admin, {}, null, NOW)).rejects.toBeInstanceOf(ConflictException);
    expect(fixPr.startForApproval).toHaveBeenCalledTimes(1);
  });

  it('answers 409 and leaves the remediation pending when the fix attempt cannot start', async () => {
    const fixPr = {
      startForApproval: jest.fn().mockRejectedValue(new ConflictException('Fix PR cannot start: Fix PRs are turned off for this project.')),
    };
    const { service, remediations } = build(fixPr);
    remediations.findOne.mockResolvedValueOnce(prRemediation(RemediationStatus.PENDING));
    await expect(service.approve('rem-1', admin, {}, null, NOW)).rejects.toThrow(/turned off for this project/);
    expect(remediations.update).not.toHaveBeenCalled();
  });

  it('is limited to admins and super admins by the controller', () => {
    expect(Reflect.getMetadata(ROLES_KEY, RemediationsController.prototype.approve)).toEqual([Role.ADMIN]);
  });
});
