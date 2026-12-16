import { OnboardingState } from '../projects/enums/onboarding-state.enum';
import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { Commit } from './entities/commit.entity';
import { Project } from '../projects/entities/project.entity';
import { ProjectStack } from '../projects/enums/project-stack.enum';
import { Role } from '../users/enums/role.enum';
import { User } from '../users/entities/user.entity';
import { CommitIngestionService } from './commit-ingestion.service';
import { GithubAppService } from './github-app.service';
import { ProjectsService } from '../projects/projects.service';
import { UnrecoverableError } from 'bullmq';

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

const pushPayload = {
  repository: { id: 99, full_name: 'acme/opsintel' },
  commits: [
    {
      id: 'sha-aaa',
      message: 'feat: add thing',
      timestamp: '2026-01-01T00:00:00Z',
      url: 'https://github.com/acme/opsintel/commit/sha-aaa',
      author: { name: 'Dev', email: 'dev@example.com' },
      added: ['src/index.ts'],
      removed: [],
      modified: [],
    },
  ],
};

describe('CommitIngestionService', () => {
  let service: CommitIngestionService;
  let commitsRepo: {
    findOne: jest.Mock;
    find: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
  let projectsRepo: { find: jest.Mock };
  let githubAppService: { fetchCommitFiles: jest.Mock };
  let projectsService: { findOne: jest.Mock };

  beforeEach(async () => {
    commitsRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn((entity) => Promise.resolve({ ...entity, id: 'commit-id' })),
    };
    projectsRepo = { find: jest.fn().mockResolvedValue([project]) };
    githubAppService = {
      fetchCommitFiles: jest.fn().mockResolvedValue([
        { filename: 'src/index.ts', status: 'added', patch: '+hello', truncated: false },
      ]),
    };
    projectsService = { findOne: jest.fn().mockResolvedValue(project) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CommitIngestionService,
        { provide: getRepositoryToken(Commit), useValue: commitsRepo },
        { provide: getRepositoryToken(Project), useValue: projectsRepo },
        { provide: GithubAppService, useValue: githubAppService },
        { provide: ProjectsService, useValue: projectsService },
      ],
    }).compile();

    service = module.get(CommitIngestionService);
  });

  // ─── ingestPush ───────────────────────────────────────────────────────────

  describe('ingestPush', () => {
    it('stores commits for every project connected to the pushed repo', async () => {
      await service.ingestPush(pushPayload, 'install-1');

      expect(githubAppService.fetchCommitFiles).toHaveBeenCalledWith(
        'install-1',
        'acme/opsintel',
        'sha-aaa',
      );
      expect(commitsRepo.save).toHaveBeenCalledTimes(1);
      const saved = commitsRepo.save.mock.calls[0][0] as Commit;
      expect(saved.sha).toBe('sha-aaa');
      expect(saved.projectId).toBe(project.id);
    });

    it('skips repos that have no connected projects', async () => {
      projectsRepo.find.mockResolvedValue([]);

      await service.ingestPush(pushPayload, 'install-1');

      expect(commitsRepo.save).not.toHaveBeenCalled();
    });

    it('falls back to path-only files when installationId is null', async () => {
      await service.ingestPush(pushPayload, null);

      expect(githubAppService.fetchCommitFiles).not.toHaveBeenCalled();
      const saved = commitsRepo.save.mock.calls[0][0] as Commit;
      expect(saved.files[0].patch).toBeNull();
      expect(saved.files[0].filename).toBe('src/index.ts');
    });

    it('falls back to path-only files when GitHub API returns UnrecoverableError', async () => {
      githubAppService.fetchCommitFiles.mockRejectedValue(
        new UnrecoverableError('GitHub resource not found'),
      );

      await service.ingestPush(pushPayload, 'install-1');

      // Should not throw; should have saved with path-only files
      expect(commitsRepo.save).toHaveBeenCalled();
      const saved = commitsRepo.save.mock.calls[0][0] as Commit;
      expect(saved.files[0].patch).toBeNull();
    });

    it('rethrows non-UnrecoverableError from GitHub API (retriable)', async () => {
      githubAppService.fetchCommitFiles.mockRejectedValue(
        new Error('GitHub API rate limit exceeded'),
      );

      await expect(service.ingestPush(pushPayload, 'install-1')).rejects.toThrow(
        'GitHub API rate limit exceeded',
      );
    });

    it('skips existing commits that already have files (idempotent)', async () => {
      commitsRepo.findOne.mockResolvedValue({
        projectId: project.id,
        sha: 'sha-aaa',
        files: [{ filename: 'src/index.ts', status: 'added', patch: '+x', truncated: false }],
      });

      await service.ingestPush(pushPayload, 'install-1');

      expect(commitsRepo.save).not.toHaveBeenCalled();
    });

    it('swallows unique-constraint violations (concurrent ingestion safety)', async () => {
      commitsRepo.save.mockRejectedValue(makeUniqueViolationError());

      await expect(service.ingestPush(pushPayload, null)).resolves.toBeUndefined();
    });

    it('handles head_commit when commits array is empty', async () => {
      const payload = {
        repository: { id: 99, full_name: 'acme/opsintel' },
        commits: [],
        head_commit: {
          id: 'sha-head',
          message: 'fix: oops',
          timestamp: '2026-01-01T12:00:00Z',
          url: 'https://github.com/acme/opsintel/commit/sha-head',
          author: { name: 'Dev', email: 'dev@example.com' },
          added: [],
          removed: [],
          modified: ['README.md'],
        },
      };

      await service.ingestPush(payload, null);

      const saved = commitsRepo.save.mock.calls[0][0] as Commit;
      expect(saved.sha).toBe('sha-head');
    });
  });

  // ─── listForProject (ownership isolation) ─────────────────────────────────

  describe('listForProject', () => {
    it('returns paginated commits for the project owner', async () => {
      const fakeCommit = { id: 'c1', sha: 'sha-aaa', projectId: project.id };
      commitsRepo.find = jest.fn();
      commitsRepo.findAndCount = jest.fn().mockResolvedValue([[fakeCommit], 1]) as jest.Mock;
      // Re-create service so findAndCount is on the mock
      const freshModule = await Test.createTestingModule({
        providers: [
          CommitIngestionService,
          {
            provide: getRepositoryToken(Commit),
            useValue: { ...commitsRepo, findAndCount: jest.fn().mockResolvedValue([[fakeCommit], 1]) },
          },
          { provide: getRepositoryToken(Project), useValue: projectsRepo },
          { provide: GithubAppService, useValue: githubAppService },
          { provide: ProjectsService, useValue: projectsService },
        ],
      }).compile();
      const freshService = freshModule.get(CommitIngestionService);

      const result = await freshService.listForProject(project.id, owner.id, 1, 10);

      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(projectsService.findOne).toHaveBeenCalledWith(project.id, owner.id);
    });

    it('returns 404 when the project does not belong to the requesting user', async () => {
      projectsService.findOne.mockRejectedValue(new NotFoundException('Project not found'));

      await expect(
        service.listForProject(project.id, 'other-user-id', 1, 10),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});

