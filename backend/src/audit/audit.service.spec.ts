import { NotFoundException } from '@nestjs/common';
import { AuditActorType } from '../remediations/enums/remediation.enums';
import { AuditService } from './audit.service';

describe('AuditService', () => {
  function build() {
    const repo = {
      create: jest.fn((value: object) => ({ ...value })),
      save: jest.fn(async (value: object) => ({ id: 'audit-1', ...value })),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
    };
    const projects = { findOne: jest.fn().mockResolvedValue({ id: 'proj-1' }) };
    return { repo, projects, service: new AuditService(repo as never, projects as never) };
  }

  it('records a user action with the actor id and IP', async () => {
    const { repo, service } = build();
    await service.record({
      projectId: 'proj-1',
      actor: { type: AuditActorType.USER, id: 'user-1', ip: '10.1.2.3' },
      action: 'remediation.approved',
      entityType: 'remediation',
      entityId: 'rem-1',
      before: { status: 'PENDING' },
      after: { status: 'APPROVED' },
    });
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        actorType: 'user',
        actorId: 'user-1',
        ip: '10.1.2.3',
        action: 'remediation.approved',
        before: { status: 'PENDING' },
        after: { status: 'APPROVED' },
      }),
    );
  });

  it('records a system action with no actor id, even if one is passed', async () => {
    const { repo, service } = build();
    await service.record({
      projectId: 'proj-1',
      actor: { type: AuditActorType.SYSTEM, id: 'should-not-appear' },
      action: 'remediation.failed',
      entityType: 'remediation',
      entityId: 'rem-1',
    });
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ actorType: 'system', actorId: null, before: null, after: null }),
    );
  });

  it('lists a project log only for an owner; other teams get 404', async () => {
    const { repo, projects, service } = build();
    await service.listForProject('proj-1', 'user-1', 1, 10);
    expect(projects.findOne).toHaveBeenCalledWith('proj-1', 'user-1');
    expect(repo.findAndCount).toHaveBeenCalledWith(expect.objectContaining({ where: { projectId: 'proj-1' }, take: 10 }));

    projects.findOne.mockRejectedValue(new NotFoundException('Project not found'));
    await expect(service.listForProject('proj-1', 'intruder')).rejects.toBeInstanceOf(NotFoundException);
  });
});
