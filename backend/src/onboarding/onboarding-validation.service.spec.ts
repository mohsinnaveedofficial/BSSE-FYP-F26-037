import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { getQueueToken } from '@nestjs/bullmq';
import { Project } from '../projects/entities/project.entity';
import { OnboardingState } from '../projects/enums/onboarding-state.enum';
import { ProjectStack } from '../projects/enums/project-stack.enum';
import { GithubAppService } from '../github/github-app.service';
import { ONBOARDING_QUEUE } from './onboarding.constants';
import { OnboardingValidationService } from './onboarding-validation.service';

const BRANCH = 'opsintel/onboarding-20260102100000';
const STARTED_AT = new Date('2026-01-02T10:00:00.000Z');

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'project-1',
    name: 'shop-api',
    githubRepoId: '555',
    githubRepoFullName: 'acme/shop-api',
    defaultBranch: 'main',
    isPrivate: true,
    stack: ProjectStack.NESTJS,
    stackDetection: null,
    onboardingState: OnboardingState.PR_OPENED,
    onboardingBranch: BRANCH,
    onboardingPrNumber: 12,
    onboardingPrUrl: 'https://github.com/acme/shop-api/pull/12',
    onboardingStartedAt: STARTED_AT,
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

function workflowRun(overrides: Record<string, unknown> = {}, runOverrides: Record<string, unknown> = {}) {
  return {
    action: 'completed',
    repository: { id: 555, full_name: 'acme/shop-api' },
    installation: { id: 900 },
    workflow_run: {
      id: 7001,
      name: 'OpsIntel CI',
      head_branch: BRANCH,
      conclusion: 'success',
      ...runOverrides,
    },
    ...overrides,
  };
}

describe('OnboardingValidationService', () => {
  let service: OnboardingValidationService;
  let projectsRepo: { findOne: jest.Mock; save: jest.Mock };
  let githubApp: { fetchRunJobs: jest.Mock; fetchJobLogText: jest.Mock };
  let queue: { add: jest.Mock };
  let config: { get: jest.Mock };

  beforeEach(async () => {
    projectsRepo = {
      findOne: jest.fn(),
      save: jest.fn((entity) => Promise.resolve(entity)),
    };
    githubApp = {
      fetchRunJobs: jest.fn().mockResolvedValue([]),
      fetchJobLogText: jest.fn().mockResolvedValue(''),
    };
    queue = { add: jest.fn().mockResolvedValue(undefined) };
    config = { get: jest.fn().mockReturnValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OnboardingValidationService,
        { provide: getRepositoryToken(Project), useValue: projectsRepo },
        { provide: GithubAppService, useValue: githubApp },
        { provide: ConfigService, useValue: config },
        { provide: getQueueToken(ONBOARDING_QUEUE), useValue: queue },
      ],
    }).compile();
    service = module.get(OnboardingValidationService);
  });

  describe('handleWorkflowRun', () => {
    it('moves the project to VALIDATED when the onboarding run succeeds', async () => {
      const project = makeProject({ onboardingFailureReason: 'old failure' });
      projectsRepo.findOne.mockResolvedValue(project);

      await service.handleWorkflowRun(workflowRun(), '900');

      expect(projectsRepo.findOne).toHaveBeenCalledWith({
        where: { githubRepoId: '555', onboardingBranch: BRANCH },
      });
      const saved = projectsRepo.save.mock.calls.at(-1)![0] as Project;
      expect(saved.onboardingState).toBe(OnboardingState.VALIDATED);
      expect(saved.onboardingFailureReason).toBeNull();
    });

    it('moves the project to FAILED with the failing job name and last error lines', async () => {
      const project = makeProject();
      projectsRepo.findOne.mockResolvedValue(project);
      githubApp.fetchRunJobs.mockResolvedValue([
        { id: '31', name: 'lint', conclusion: 'success' },
        { id: '32', name: 'build-and-deploy', conclusion: 'failure' },
      ]);
      githubApp.fetchJobLogText.mockResolvedValue(
        [
          '2026-01-02T10:01:00.0000000Z Step 1 ok',
          '2026-01-02T10:01:05.0000000Z ##[error]Cannot find module "@nestjs/terminus"',
          '2026-01-02T10:01:06.0000000Z Process completed with exit code 1.',
          '2026-01-02T10:01:07.0000000Z Post job cleanup.',
        ].join('\n'),
      );

      await service.handleWorkflowRun(
        workflowRun({}, { conclusion: 'failure' }),
        '900',
      );

      expect(githubApp.fetchRunJobs).toHaveBeenCalledWith('900', 'acme/shop-api', '7001');
      expect(githubApp.fetchJobLogText).toHaveBeenCalledWith('900', 'acme/shop-api', '32');
      const saved = projectsRepo.save.mock.calls.at(-1)![0] as Project;
      expect(saved.onboardingState).toBe(OnboardingState.FAILED);
      expect(saved.onboardingFailureReason).toContain('Job "build-and-deploy" ended with failure.');
      expect(saved.onboardingFailureReason).toContain('Cannot find module "@nestjs/terminus"');
      expect(saved.onboardingFailureReason).toContain('Process completed with exit code 1.');
      expect(saved.onboardingFailureReason).not.toContain('Post job cleanup');
    });

    it('never stores a token or secret from the job log in the failure reason', async () => {
      const project = makeProject();
      projectsRepo.findOne.mockResolvedValue(project);
      githubApp.fetchRunJobs.mockResolvedValue([{ id: '32', name: 'build-and-deploy', conclusion: 'failure' }]);
      githubApp.fetchJobLogText.mockResolvedValue(
        [
          '##[group]Run npm ci',
          '2026-01-02T10:01:05.0000000Z ##[error]npm ERR! Bearer ghp_abcdefghijklmnopqrstuvwxyz0123456789 rejected',
          '2026-01-02T10:01:06.0000000Z error: DATABASE_PASSWORD=hunter2-secret',
        ].join('\n'),
      );
      await service.handleWorkflowRun(workflowRun({}, { conclusion: 'failure' }), '900');
      const saved = projectsRepo.save.mock.calls.at(-1)![0] as Project;
      expect(saved.onboardingFailureReason).toContain('npm ERR!');
      expect(saved.onboardingFailureReason).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789');
      expect(saved.onboardingFailureReason).not.toContain('hunter2-secret');
    });

    it('still records FAILED when the job log cannot be fetched', async () => {
      const project = makeProject();
      projectsRepo.findOne.mockResolvedValue(project);
      githubApp.fetchRunJobs.mockRejectedValue(new Error('GitHub API request failed (500)'));

      await service.handleWorkflowRun(workflowRun({}, { conclusion: 'failure' }), '900');

      const saved = projectsRepo.save.mock.calls.at(-1)![0] as Project;
      expect(saved.onboardingState).toBe(OnboardingState.FAILED);
      expect(saved.onboardingFailureReason).toBe(
        'The "OpsIntel CI" run ended with failure. The job log could not be fetched.',
      );
    });

    it('moves the project to VALIDATING when the run starts', async () => {
      const project = makeProject();
      projectsRepo.findOne.mockResolvedValue(project);

      await service.handleWorkflowRun(workflowRun({ action: 'in_progress' }, { status: 'in_progress' }), '900');

      const saved = projectsRepo.save.mock.calls.at(-1)![0] as Project;
      expect(saved.onboardingState).toBe(OnboardingState.VALIDATING);
    });

    it('ignores runs from other workflows', async () => {
      await service.handleWorkflowRun(workflowRun({}, { name: 'nest-demo' }), '900');
      expect(projectsRepo.findOne).not.toHaveBeenCalled();
      expect(projectsRepo.save).not.toHaveBeenCalled();
    });

    it('ignores runs on branches that are not onboarding branches', async () => {
      await service.handleWorkflowRun(workflowRun({}, { head_branch: 'main' }), '900');
      expect(projectsRepo.findOne).not.toHaveBeenCalled();
    });

    it('does nothing when no project is waiting on that branch', async () => {
      projectsRepo.findOne.mockResolvedValue(null);
      await service.handleWorkflowRun(workflowRun(), '900');
      expect(projectsRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('expireIfNoRun', () => {
    it('marks a PR that never got a run as FAILED with a timeout reason', async () => {
      projectsRepo.findOne.mockResolvedValue(makeProject());

      await service.expireIfNoRun('project-1', STARTED_AT.toISOString());

      const saved = projectsRepo.save.mock.calls.at(-1)![0] as Project;
      expect(saved.onboardingState).toBe(OnboardingState.FAILED);
      expect(saved.onboardingFailureReason).toContain('within 30 minutes');
    });

    it('leaves the project alone once a run has reported', async () => {
      projectsRepo.findOne.mockResolvedValue(makeProject({ onboardingState: OnboardingState.VALIDATING }));
      await service.expireIfNoRun('project-1', STARTED_AT.toISOString());
      expect(projectsRepo.save).not.toHaveBeenCalled();
    });

    it('ignores a timeout queued for an earlier PR', async () => {
      projectsRepo.findOne.mockResolvedValue(makeProject());
      await service.expireIfNoRun('project-1', '2025-12-01T00:00:00.000Z');
      expect(projectsRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('scheduleTimeout', () => {
    it('queues a delayed job using the configured minutes', async () => {
      config.get.mockReturnValue('5');
      await service.scheduleTimeout(makeProject());

      expect(queue.add).toHaveBeenCalledWith(
        'validation-timeout',
        { projectId: 'project-1', startedAt: STARTED_AT.toISOString() },
        expect.objectContaining({
          delay: 5 * 60_000,
          jobId: `onboarding-timeout:project-1:${STARTED_AT.getTime()}`,
        }),
      );
    });

    it('falls back to 30 minutes when the setting is missing or invalid', async () => {
      config.get.mockReturnValue('nope');
      await service.scheduleTimeout(makeProject());
      expect(queue.add.mock.calls[0][2].delay).toBe(30 * 60_000);
    });
  });
});
