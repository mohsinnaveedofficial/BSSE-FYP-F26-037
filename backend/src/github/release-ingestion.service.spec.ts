import { ReleaseKind } from './enums/release-kind.enum';
import { OnboardingState } from '../projects/enums/onboarding-state.enum';
import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Remediation } from '../remediations/entities/remediation.entity';
import { QueryFailedError } from 'typeorm';
import { Project } from '../projects/entities/project.entity';
import { ProjectStack } from '../projects/enums/project-stack.enum';
import { Role } from '../users/enums/role.enum';
import { User } from '../users/entities/user.entity';
import { Release } from './entities/release.entity';
import { CommitIngestionService } from './commit-ingestion.service';
import { GithubAppService } from './github-app.service';
import { ProjectsService } from '../projects/projects.service';
import { ReleaseIngestionService } from './release-ingestion.service';

function makeUniqueViolationError(): QueryFailedError {
  const err = Object.create(QueryFailedError.prototype) as QueryFailedError & {
    driverError: { code: string };
  };
  err.message = 'duplicate key value';
  err.driverError = { code: '23505' };
  return err;
}

const owner: User = {
  id: 'user-1',
  email: 'dev@example.com',
  password: 'hashed',
  name: 'Dev',
  role: Role.TEAM_MEMBER,
  isEmailVerified: true,
  hashedRefreshToken: null,
  githubAccessTokenEncrypted: null,
  teamId: null,
  githubId: null,
  githubLogin: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const project: Project = {
  id: 'proj-1',
  name: 'opsintel',
  githubRepoId: '99',
  githubRepoFullName: 'acme/opsintel',
  defaultBranch: 'main',
  isPrivate: false,
  stack: ProjectStack.UNKNOWN,
  lokiLabels: null,
  prometheusJob: null,
  deployTargetType: null,
  rollbackWorkflowFile: null,
  healthUrl: null,
  stackDetection: null,
  onboardingState: OnboardingState.NOT_STARTED,
  onboardingBranch: null,
  onboardingPrNumber: null,
  onboardingPrUrl: null,
  onboardingStartedAt: null,
  onboardingFailureReason: null,
  ownerId: owner.id,
  owner,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function makeRelease(overrides: Partial<Release> = {}): Release {
  return {
    id: 'rel-1',
    projectId: project.id,
    project,
    githubDeploymentId: '55',
    githubStatusId: null,
    environment: 'prod',
    sha: 'abc123',
    ref: 'main',
    status: 'pending',
    statusOccurredAt: new Date('2026-01-01T10:00:00Z'),
    previousReleaseId: null,
    previousRelease: null,
    hasMigration: false,
    kind: ReleaseKind.DEPLOY,
    remediationId: null,
    description: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('ReleaseIngestionService', () => {
  let service: ReleaseIngestionService;
  let releasesRepo: {
    findOne: jest.Mock;
    find: jest.Mock;
    findAndCount: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
  let projectsRepo: { find: jest.Mock };
  let githubAppService: { fetchCompareFiles: jest.Mock };
  let commitIngestionService: { listFilesBetween: jest.Mock };
  let projectsService: { findOne: jest.Mock };

  beforeEach(async () => {
    releasesRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn((entity) => Promise.resolve({ ...entity, id: entity.id ?? 'rel-new' })),
    };
    projectsRepo = { find: jest.fn().mockResolvedValue([project]) };
    githubAppService = {
      fetchCompareFiles: jest.fn().mockResolvedValue([]),
    };
    commitIngestionService = { listFilesBetween: jest.fn().mockResolvedValue([]) };
    projectsService = { findOne: jest.fn().mockResolvedValue(project) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReleaseIngestionService,
        { provide: getRepositoryToken(Release), useValue: releasesRepo },
        { provide: getRepositoryToken(Project), useValue: projectsRepo },
      { provide: getRepositoryToken(Remediation), useValue: { find: jest.fn().mockResolvedValue([]), findOne: jest.fn() } },
        { provide: GithubAppService, useValue: githubAppService },
        { provide: CommitIngestionService, useValue: commitIngestionService },
        { provide: ProjectsService, useValue: projectsService },
      ],
    }).compile();

    service = module.get(ReleaseIngestionService);
  });

  // ─── ingestDeployment ─────────────────────────────────────────────────────

  describe('ingestDeployment', () => {
    it('creates a release for every project connected to the repo', async () => {
      const payload = {
        repository: { id: 99, full_name: 'acme/opsintel' },
        deployment: {
          id: 55,
          sha: 'abc123',
          ref: 'main',
          environment: 'prod',
          description: 'Deploy v1.0',
          created_at: '2026-01-01T10:00:00Z',
        },
      };

      await service.ingestDeployment(payload, 'install-1');

      expect(releasesRepo.save).toHaveBeenCalledTimes(1);
      const saved = releasesRepo.save.mock.calls[0][0] as Release;
      expect(saved.githubDeploymentId).toBe('55');
      expect(saved.status).toBe('pending');
      expect(saved.environment).toBe('prod');
    });

    it('skips when payload has no deployment.id', async () => {
      await service.ingestDeployment({ repository: { id: 99 }, deployment: {} }, null);

      expect(releasesRepo.save).not.toHaveBeenCalled();
    });
  });

  // ─── ingestDeploymentStatus ───────────────────────────────────────────────

  describe('ingestDeploymentStatus', () => {
    it('updates the release status when a deployment_status arrives', async () => {
      const existing = makeRelease({ status: 'pending', githubStatusId: null });
      releasesRepo.findOne.mockResolvedValue(existing);

      const payload = {
        repository: { id: 99, full_name: 'acme/opsintel' },
        deployment: { id: 55, sha: 'abc123', ref: 'main', environment: 'prod' },
        deployment_status: {
          id: 88,
          state: 'success',
          created_at: '2026-01-01T11:00:00Z',
          environment: 'prod',
        },
      };

      await service.ingestDeploymentStatus(payload, 'install-1');

      const lastSave = releasesRepo.save.mock.calls.at(-1)![0] as Release;
      expect(lastSave.status).toBe('success');
      expect(lastSave.githubStatusId).toBe('88');
    });
  });

  // ─── Out-of-order status protection ───────────────────────────────────────

  describe('isStaleStatus (out-of-order event protection)', () => {
    it('returns true (stale) when incoming event is earlier than the existing one', () => {
      const existing = makeRelease({
        statusOccurredAt: new Date('2026-01-01T12:00:00Z'),
        githubStatusId: '200',
      });
      const result = service.isStaleStatus(existing, {
        statusOccurredAt: new Date('2026-01-01T10:00:00Z'),
        githubStatusId: '100',
      });
      expect(result).toBe(true);
    });

    it('returns false (fresh) when incoming event is later', () => {
      const existing = makeRelease({
        statusOccurredAt: new Date('2026-01-01T10:00:00Z'),
        githubStatusId: '100',
      });
      const result = service.isStaleStatus(existing, {
        statusOccurredAt: new Date('2026-01-01T12:00:00Z'),
        githubStatusId: '200',
      });
      expect(result).toBe(false);
    });

    it('returns true (stale) on same timestamp when incoming statusId is lower', () => {
      const ts = new Date('2026-01-01T10:00:00Z');
      const existing = makeRelease({ statusOccurredAt: ts, githubStatusId: '200' });
      const result = service.isStaleStatus(existing, {
        statusOccurredAt: ts,
        githubStatusId: '100',
      });
      expect(result).toBe(true);
    });

    it('returns false (fresh) on same timestamp when incoming statusId is higher', () => {
      const ts = new Date('2026-01-01T10:00:00Z');
      const existing = makeRelease({ statusOccurredAt: ts, githubStatusId: '100' });
      const result = service.isStaleStatus(existing, {
        statusOccurredAt: ts,
        githubStatusId: '200',
      });
      expect(result).toBe(false);
    });

    it('handles out-of-order: does not let an older status overwrite a newer one', async () => {
      // Existing release is already "success" at 12:00
      const existing = makeRelease({
        status: 'success',
        statusOccurredAt: new Date('2026-01-01T12:00:00Z'),
        githubStatusId: '200',
      });
      releasesRepo.findOne.mockResolvedValue(existing);

      // Late-arriving "failure" status at 10:00 should be ignored
      const payload = {
        repository: { id: 99, full_name: 'acme/opsintel' },
        deployment: { id: 55, sha: 'abc123', ref: 'main', environment: 'prod' },
        deployment_status: {
          id: 50,
          state: 'failure',
          created_at: '2026-01-01T10:00:00Z',
          environment: 'prod',
        },
      };

      await service.ingestDeploymentStatus(payload, null);

      // The save must NOT be called because the status is stale
      expect(releasesRepo.save).not.toHaveBeenCalled();
    });
  });

  // ─── Migration detection ──────────────────────────────────────────────────

  describe('migration detection', () => {
    it('flags hasMigration=true when compared files include a migration path', async () => {
      // There is a previous successful release
      const previousRelease = makeRelease({
        id: 'rel-prev',
        status: 'success',
        sha: 'prev-sha',
        statusOccurredAt: new Date('2026-01-01T09:00:00Z'),
      });
      releasesRepo.findOne
        .mockResolvedValueOnce(null) // no existing release for this deployment
        .mockResolvedValueOnce(previousRelease); // findPreviousSuccessful

      githubAppService.fetchCompareFiles.mockResolvedValue([
        {
          filename: 'db/migrations/0001_create_users.sql',
          status: 'added',
          patch: null,
          truncated: false,
        },
      ]);

      const payload = {
        repository: { id: 99, full_name: 'acme/opsintel' },
        deployment: {
          id: 56,
          sha: 'newsha',
          ref: 'main',
          environment: 'prod',
          created_at: '2026-01-01T12:00:00Z',
        },
      };

      await service.ingestDeployment(payload, 'install-1');

      const saved = releasesRepo.save.mock.calls[0][0] as Release;
      expect(saved.hasMigration).toBe(true);
    });

    it('leaves hasMigration=false when no migration files are touched', async () => {
      releasesRepo.findOne.mockResolvedValue(null);
      githubAppService.fetchCompareFiles.mockResolvedValue([
        { filename: 'src/app.ts', status: 'modified', patch: null, truncated: false },
      ]);

      const payload = {
        repository: { id: 99, full_name: 'acme/opsintel' },
        deployment: {
          id: 57,
          sha: 'newsha',
          ref: 'main',
          environment: 'prod',
          created_at: '2026-01-01T12:00:00Z',
        },
      };

      await service.ingestDeployment(payload, 'install-1');

      const saved = releasesRepo.save.mock.calls[0][0] as Release;
      expect(saved.hasMigration).toBe(false);
    });
  });

  // ─── listForProject (ownership isolation) ─────────────────────────────────

  describe('listForProject', () => {
    it('returns 404 when the project belongs to another user', async () => {
      projectsService.findOne.mockRejectedValue(new NotFoundException('Project not found'));

      await expect(
        service.listForProject(project.id, 'other-user-id'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns paginated releases for the owner', async () => {
      const fakeRelease = makeRelease();
      releasesRepo.findAndCount.mockResolvedValue([[fakeRelease], 1]);

      const result = await service.listForProject(project.id, owner.id, 1, 10);

      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(projectsService.findOne).toHaveBeenCalledWith(project.id, owner.id);
    });
  });

  // ─── Unique-constraint race safety ────────────────────────────────────────

  describe('concurrent upsert safety', () => {
    it('swallows unique-constraint violations and returns the existing row', async () => {
      releasesRepo.findOne
        .mockResolvedValueOnce(null) // first lookup: no existing release
        .mockResolvedValueOnce(null) // findPreviousSuccessful
        .mockResolvedValueOnce(makeRelease()); // recovery lookup after violation

      releasesRepo.save.mockRejectedValueOnce(makeUniqueViolationError());

      const payload = {
        repository: { id: 99, full_name: 'acme/opsintel' },
        deployment: {
          id: 55,
          sha: 'abc123',
          ref: 'main',
          environment: 'prod',
          created_at: '2026-01-01T10:00:00Z',
        },
      };

      await expect(service.ingestDeployment(payload, null)).resolves.toBeUndefined();
    });
  });
});

