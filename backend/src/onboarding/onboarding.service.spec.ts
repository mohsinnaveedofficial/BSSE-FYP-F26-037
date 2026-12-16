import { ConflictException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { GithubInstallation } from '../github/entities/github-installation.entity';
import { GithubAppService } from '../github/github-app.service';
import { GithubService } from '../github/github.service';
import { ProjectMember } from '../projects/entities/project-member.entity';
import { Project } from '../projects/entities/project.entity';
import { OnboardingState } from '../projects/enums/onboarding-state.enum';
import { ProjectsService } from '../projects/projects.service';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { ONBOARDING_BRANCH_PREFIX, SNAPSHOT_PATHS } from './onboarding.constants';
import { OnboardingService, timestampSuffix } from './onboarding.service';
import { OnboardingValidationService } from './onboarding-validation.service';

const NEST_PACKAGE = JSON.stringify({
  name: 'shop-api',
  version: '1.0.0',
  engines: { node: '>=20' },
  scripts: { build: 'nest build', test: 'jest' },
  dependencies: { '@nestjs/core': '^11.0.0' },
});
const NEST_MAIN = 'const app = await NestFactory.create(AppModule);\nawait app.listen(3000);\n';

function user(id: string): User {
  return {
    id,
    email: `${id}@example.com`,
    password: 'hashed',
    name: id,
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
}

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: '2f1e2d3c-0000-4000-8000-000000000001',
    name: 'shop-api',
    githubRepoId: '555',
    githubRepoFullName: 'acme/shop-api',
    defaultBranch: 'main',
    isPrivate: true,
    stack: 'UNKNOWN' as Project['stack'],
    stackDetection: null,
    onboardingState: OnboardingState.NOT_STARTED,
    onboardingBranch: null,
    onboardingPrNumber: null,
    onboardingPrUrl: null,
    onboardingStartedAt: null,
    onboardingFailureReason: null,
    lokiLabels: null,
    prometheusJob: null,
    deployTargetType: null,
    rollbackWorkflowFile: null,
    healthUrl: null,
    ownerId: 'owner-1',
    owner: undefined as never,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

/** A repository whose default branch has a NestJS app and nothing else. */
function nestRepoFiles(): Record<string, string> {
  return {
    'package.json': NEST_PACKAGE,
    'package-lock.json': '{}',
    'src/main.ts': NEST_MAIN,
  };
}

describe('OnboardingService', () => {
  let service: OnboardingService;
  let projectsRepo: { findOne: jest.Mock; save: jest.Mock };
  let installationsRepo: { findOne: jest.Mock };
  let githubService: { getRepo: jest.Mock; listUserRepos: jest.Mock };
  let githubApp: {
    fetchRepo: jest.Mock;
    fetchRepoFile: jest.Mock;
    fetchRepoRootFiles: jest.Mock;
    openPullRequest: jest.Mock;
  };
  let validation: { scheduleTimeout: jest.Mock };
  let files: Record<string, string>;

  beforeEach(async () => {
    files = nestRepoFiles();
    projectsRepo = {
      findOne: jest.fn(),
      save: jest.fn((entity) => Promise.resolve(entity)),
    };
    installationsRepo = {
      findOne: jest.fn().mockResolvedValue({ installationId: '900', accountLogin: 'acme' }),
    };
    githubService = {
      getRepo: jest.fn(),
      listUserRepos: jest.fn(),
    };
    githubApp = {
      fetchRepo: jest.fn().mockResolvedValue({
        fullName: 'acme/shop-api',
        defaultBranch: 'main',
      }),
      fetchRepoFile: jest.fn(async (_id: string, _name: string, path: string) =>
        path in files ? files[path] : null,
      ),
      fetchRepoRootFiles: jest.fn(async () => Object.keys(files)),
      openPullRequest: jest.fn().mockResolvedValue({
        number: 12,
        htmlUrl: 'https://github.com/acme/shop-api/pull/12',
      }),
    };
    validation = { scheduleTimeout: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OnboardingService,
        // The real ProjectsService, so ownership is enforced by the code that ships.
        ProjectsService,
        { provide: getRepositoryToken(Project), useValue: projectsRepo },
        { provide: getRepositoryToken(ProjectMember), useValue: { findOne: jest.fn().mockResolvedValue(null) } },
        { provide: getRepositoryToken(User), useValue: { findOne: jest.fn().mockResolvedValue(null) } },
        { provide: getRepositoryToken(GithubInstallation), useValue: installationsRepo },
        { provide: GithubService, useValue: githubService },
        { provide: GithubAppService, useValue: githubApp },
        { provide: OnboardingValidationService, useValue: validation },
      ],
    }).compile();
    service = module.get(OnboardingService);
  });

  describe('ownership isolation', () => {
    it('returns 404 from preview for a project owned by someone else, and touches GitHub not at all', async () => {
      projectsRepo.findOne.mockResolvedValue(makeProject({ ownerId: 'owner-1' }));

      await expect(service.preview(user('intruder'), 'project-id')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(githubApp.fetchRepoFile).not.toHaveBeenCalled();
      expect(projectsRepo.save).not.toHaveBeenCalled();
    });

    it('returns 404 from the PR endpoint for a project owned by someone else', async () => {
      projectsRepo.findOne.mockResolvedValue(makeProject({ ownerId: 'owner-1' }));

      await expect(
        service.openPullRequest(user('intruder'), 'project-id'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(githubApp.openPullRequest).not.toHaveBeenCalled();
    });
  });

  describe('preview', () => {
    it('detects the stack, saves it on the project, and moves NOT_STARTED to PREVIEWED', async () => {
      projectsRepo.findOne.mockResolvedValue(makeProject());

      const result = await service.preview(user('owner-1'), makeProject().id);

      expect(result.stack).toBe('NESTJS');
      expect(result.files.map((file) => file.path)).toContain('Dockerfile');
      expect(result.blockers).toEqual([]);
      expect(result.state).toBe(OnboardingState.PREVIEWED);
      const saved = projectsRepo.save.mock.calls.at(-1)![0] as Project;
      expect(saved.stack).toBe('NESTJS');
      expect(saved.stackDetection?.settings?.framework).toBe('nestjs');
      expect(saved.stackDetection?.detectedAt).toEqual(expect.any(String));
    });

    it('reads every snapshot path from the default branch and nothing from other refs', async () => {
      projectsRepo.findOne.mockResolvedValue(makeProject());
      await service.preview(user('owner-1'), makeProject().id);
      const readPaths = githubApp.fetchRepoFile.mock.calls.map((call) => call[2]);
      expect(readPaths.sort()).toEqual([...SNAPSHOT_PATHS].sort());
      for (const call of githubApp.fetchRepoFile.mock.calls) {
        expect(call[3]).toBe('main');
      }
    });

    it('returns UNKNOWN with the reason and does not advance the state', async () => {
      files = { 'README.md': '# hello' };
      projectsRepo.findOne.mockResolvedValue(makeProject());

      const result = await service.preview(user('owner-1'), makeProject().id);

      expect(result.stack).toBe('UNKNOWN');
      expect(result.reason).toContain('No supported manifest');
      expect(result.blockers.join(' ')).toContain('No supported manifest');
      expect(result.state).toBe(OnboardingState.NOT_STARTED);
    });

    it('previews a stack other than NestJS and FastAPI and moves to PREVIEWED', async () => {
      files = {
        'package.json': JSON.stringify({
          scripts: { start: 'node server.js' },
          dependencies: { express: '^4' },
        }),
        'server.js': 'app.listen(3000);',
      };
      projectsRepo.findOne.mockResolvedValue(makeProject());

      const result = await service.preview(user('owner-1'), makeProject().id);

      expect(result.stack).toBe('NODEJS');
      expect(result.blockers).toEqual([]);
      expect(result.files.map((file) => file.path)).toEqual([
        'Dockerfile',
        '.github/workflows/opsintel-ci.yml',
      ]);
      expect(result.state).toBe(OnboardingState.PREVIEWED);
      const saved = projectsRepo.save.mock.calls.at(-1)![0] as Project;
      expect(saved.stack).toBe('NODEJS');
      expect(saved.stackDetection?.settings?.framework).toBe('express');
    });

    it('lists the repository root once, on the default branch, so .NET projects are found', async () => {
      files = { 'global.json': '{"sdk":{"version":"8.0.100"}}' };
      githubApp.fetchRepoRootFiles.mockResolvedValue(['Shop.csproj', 'global.json']);
      projectsRepo.findOne.mockResolvedValue(makeProject());

      const result = await service.preview(user('owner-1'), makeProject().id);

      expect(githubApp.fetchRepoRootFiles).toHaveBeenCalledTimes(1);
      expect(githubApp.fetchRepoRootFiles).toHaveBeenCalledWith('900', 'acme/shop-api', 'main');
      expect(result.stack).toBe('DOTNET');
      expect(result.blockers).toEqual([]);
    });

    it('fails with 422 when the GitHub App is not installed on the owner account', async () => {
      installationsRepo.findOne.mockResolvedValue(null);
      projectsRepo.findOne.mockResolvedValue(makeProject());

      await expect(service.preview(user('owner-1'), makeProject().id)).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
    });
  });

  describe('openPullRequest', () => {
    it('commits to a new onboarding branch and never to the default branch', async () => {
      projectsRepo.findOne.mockResolvedValue(makeProject());

      await service.openPullRequest(user('owner-1'), makeProject().id);

      expect(githubApp.openPullRequest).toHaveBeenCalledTimes(1);
      const [installationId, fullName, input] = githubApp.openPullRequest.mock.calls[0];
      expect(installationId).toBe('900');
      expect(fullName).toBe('acme/shop-api');
      expect(input.baseBranch).toBe('main');
      expect(input.headBranch).toMatch(new RegExp(`^${ONBOARDING_BRANCH_PREFIX}\\d{14}$`));
      expect(input.headBranch).not.toBe(input.baseBranch);
      expect(input.files.map((file: { path: string }) => file.path)).toEqual(
        expect.arrayContaining(['Dockerfile', '.github/workflows/opsintel-ci.yml']),
      );
      expect(input.title).toContain('NestJS');
      expect(input.body).toContain('`Dockerfile`');
    });

    it('opens a PR for a Django repository with a title and body that name Django', async () => {
      files = { 'requirements.txt': 'django==5.0\n', 'manage.py': '' };
      projectsRepo.findOne.mockResolvedValue(makeProject());
      await service.openPullRequest(user('owner-1'), makeProject().id);
      const input = githubApp.openPullRequest.mock.calls[0][2];
      expect(input.title).toBe('Add OpsIntel onboarding for Django (Dockerfile and CI)');
      expect(input.body).toContain('- Stack: Django');
      expect(input.files.map((file: { path: string }) => file.path)).toEqual([
        'Dockerfile',
        '.github/workflows/opsintel-ci.yml',
      ]);
    });

    it('opens a PR for a Django repository with a title and body that name Django', async () => {
      files = { 'requirements.txt': 'django==5.0\n', 'manage.py': '' };
      projectsRepo.findOne.mockResolvedValue(makeProject());

      await service.openPullRequest(user('owner-1'), makeProject().id);

      const input = githubApp.openPullRequest.mock.calls[0][2];
      expect(input.title).toBe('Add OpsIntel onboarding for Django (Dockerfile and CI)');
      expect(input.body).toContain('- Stack: Django');
      expect(input.files.map((file: { path: string }) => file.path)).toEqual([
        'Dockerfile',
        '.github/workflows/opsintel-ci.yml',
      ]);
    });

    it('stores the PR, moves to PR_OPENED, starts the timer and schedules the timeout', async () => {
      projectsRepo.findOne.mockResolvedValue(makeProject({ onboardingFailureReason: 'old' }));

      const result = await service.openPullRequest(user('owner-1'), makeProject().id);

      expect(result.state).toBe(OnboardingState.PR_OPENED);
      expect(result.pullRequestUrl).toBe('https://github.com/acme/shop-api/pull/12');
      const saved = projectsRepo.save.mock.calls.at(-1)![0] as Project;
      expect(saved.onboardingState).toBe(OnboardingState.PR_OPENED);
      expect(saved.onboardingBranch).toBe(result.branch);
      expect(saved.onboardingPrNumber).toBe(12);
      expect(saved.onboardingPrUrl).toBe('https://github.com/acme/shop-api/pull/12');
      expect(saved.onboardingStartedAt).toBeInstanceOf(Date);
      expect(saved.onboardingFailureReason).toBeNull();
      expect(validation.scheduleTimeout).toHaveBeenCalledWith(expect.objectContaining({ onboardingState: OnboardingState.PR_OPENED }));
    });

    it('refuses to open a PR while a run is pending or validated', async () => {
      for (const state of [
        OnboardingState.PR_OPENED,
        OnboardingState.VALIDATING,
        OnboardingState.VALIDATED,
      ]) {
        projectsRepo.findOne.mockResolvedValue(makeProject({ onboardingState: state }));
        await expect(service.openPullRequest(user('owner-1'), makeProject().id)).rejects.toBeInstanceOf(
          ConflictException,
        );
      }
      expect(githubApp.openPullRequest).not.toHaveBeenCalled();
    });

    it('allows a retry from FAILED', async () => {
      projectsRepo.findOne.mockResolvedValue(makeProject({ onboardingState: OnboardingState.FAILED }));
      await service.openPullRequest(user('owner-1'), makeProject().id);
      expect(githubApp.openPullRequest).toHaveBeenCalledTimes(1);
    });

    it('returns 422 with the blockers and opens nothing when the plan is blocked', async () => {
      files = { ...files, 'src/observability/logger.ts': '// mine' };
      projectsRepo.findOne.mockResolvedValue(makeProject());

      await expect(service.openPullRequest(user('owner-1'), makeProject().id)).rejects.toBeInstanceOf(
        UnprocessableEntityException,
      );
      expect(githubApp.openPullRequest).not.toHaveBeenCalled();
    });

    it('refuses when the repository already has the planned files', async () => {
      // Apply the plan to the repo, as a merged PR would, then ask again.
      projectsRepo.findOne.mockResolvedValue(makeProject());
      const first = await service.preview(user('owner-1'), makeProject().id);
      for (const file of first.files) {
        files[file.path] = file.content;
      }
      projectsRepo.findOne.mockResolvedValue(
        makeProject({ onboardingState: OnboardingState.PREVIEWED }),
      );

      await expect(service.openPullRequest(user('owner-1'), makeProject().id)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(githubApp.openPullRequest).not.toHaveBeenCalled();
    });

    it('maps a GitHub 404 to 422 with a clear message', async () => {
      githubApp.fetchRepo.mockRejectedValue(new Error('GitHub resource not found'));
      projectsRepo.findOne.mockResolvedValue(makeProject());

      await expect(service.openPullRequest(user('owner-1'), makeProject().id)).rejects.toThrow(
        'cannot access this repository',
      );
    });
  });

  describe('timestampSuffix', () => {
    it('formats a UTC timestamp as yyyymmddhhmmss', () => {
      expect(timestampSuffix(new Date('2026-01-02T03:04:05.678Z'))).toBe('20260102030405');
    });
  });
});
