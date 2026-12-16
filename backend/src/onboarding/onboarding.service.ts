import {
  BadGatewayException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, IsNull, Repository } from 'typeorm';
import { GithubInstallation } from '../github/entities/github-installation.entity';
import { GithubAppService } from '../github/github-app.service';
import { Project } from '../projects/entities/project.entity';
import { OnboardingState } from '../projects/enums/onboarding-state.enum';
import { ProjectsService } from '../projects/projects.service';
import { User } from '../users/entities/user.entity';
import { ProjectStack } from '../projects/enums/project-stack.enum';
import {
  ONBOARDING_BRANCH_PREFIX,
  SNAPSHOT_PATHS,
} from './onboarding.constants';
import { detectStack } from './detection/stack-detection';
import {
  OnboardingPlan,
  PlannedFile,
  buildOnboardingPlan,
  pullRequestBody,
  pullRequestTitle,
  sanitizeAppName,
} from './generation/onboarding-plan';
import { applyOnboardingTelemetry } from './generation/telemetry-scope';
import { OnboardingValidationService } from './onboarding-validation.service';
import { RepoSnapshot, StackDetection } from './onboarding.types';

/** States from which a pull request may be opened. VALIDATING and PR_OPENED already have one. */
const OPENABLE_STATES = [
  OnboardingState.NOT_STARTED,
  OnboardingState.PREVIEWED,
  OnboardingState.FAILED,
];

export type OnboardingPreview = {
  state: OnboardingState;
  stack: ProjectStack;
  reason: string | null;
  settings: StackDetection['settings'];
  files: PlannedFile[];
  manualSteps: string[];
  blockers: string[];
};

export type OnboardingPullRequest = {
  state: OnboardingState;
  branch: string;
  pullRequestNumber: number;
  pullRequestUrl: string;
};

type Prepared = {
  installationId: string;
  repoFullName: string;
  defaultBranch: string;
  detection: StackDetection;
  plan: OnboardingPlan;
};

@Injectable()
export class OnboardingService {
  private readonly logger = new Logger(OnboardingService.name);

  constructor(
    @InjectRepository(Project)
    private readonly projectsRepository: Repository<Project>,
    @InjectRepository(GithubInstallation)
    private readonly installationsRepository: Repository<GithubInstallation>,
    private readonly projectsService: ProjectsService,
    private readonly githubAppService: GithubAppService,
    private readonly validationService: OnboardingValidationService,
  ) { }

  /**
   * Detects the stack, saves it on the project, and returns the files that
   * would go into the PR. Writes nothing to GitHub.
   */
  async preview(user: User, projectId: string): Promise<OnboardingPreview> {
    const project = await this.projectsService.findOne(projectId, user.id);
    const prepared = await this.prepare(project);
    this.saveDetection(project, prepared.detection);
    if (
      project.onboardingState === OnboardingState.NOT_STARTED &&
      prepared.plan.blockers.length === 0
    ) {
      project.onboardingState = OnboardingState.PREVIEWED;
    }
    await this.projectsRepository.save(project);
    return {
      state: project.onboardingState,
      stack: prepared.detection.stack,
      reason: prepared.detection.reason,
      settings: prepared.detection.settings,
      files: prepared.plan.files,
      manualSteps: prepared.plan.manualSteps,
      blockers: prepared.plan.blockers,
    };
  }

  /**
   * Commits the planned files to a new branch and opens a pull request against
   * the default branch. The default branch is never written to.
   */
  async openPullRequest(user: User, projectId: string): Promise<OnboardingPullRequest> {
    const project = await this.projectsService.findOne(projectId, user.id);
    if (!OPENABLE_STATES.includes(project.onboardingState)) {
      throw new ConflictException(
        `Onboarding is ${project.onboardingState}. A pull request can only be opened from NOT_STARTED, PREVIEWED or FAILED.`,
      );
    }
    const prepared = await this.prepare(project);
    this.saveDetection(project, prepared.detection);
    if (prepared.plan.blockers.length > 0) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        message: 'Onboarding cannot open a pull request yet.',
        blockers: prepared.plan.blockers,
      });
    }
    if (prepared.plan.files.length === 0) {
      throw new ConflictException(
        'The repository already has the OpsIntel onboarding files. Nothing to add.',
      );
    }

    const branch = `${ONBOARDING_BRANCH_PREFIX}${timestampSuffix(new Date())}`;
    const title = pullRequestTitle(prepared.detection);
    const pullRequest = await this.github(() =>
      this.githubAppService.openPullRequest(prepared.installationId, prepared.repoFullName, {
        baseBranch: prepared.defaultBranch,
        headBranch: branch,
        title,
        body: pullRequestBody(prepared.plan, prepared.detection, sanitizeAppName(project.name)),
        commitMessage: title,
        files: prepared.plan.files.map((file) => ({ path: file.path, content: file.content })),
      }),
    );

    // The generated code emits these labels, so the project can be monitored
    // as soon as the PR is open. Values an admin already set are kept.
    applyOnboardingTelemetry(project);
    project.onboardingState = OnboardingState.PR_OPENED;
    project.onboardingBranch = branch;
    project.onboardingPrNumber = pullRequest.number;
    project.onboardingPrUrl = pullRequest.htmlUrl;
    project.onboardingStartedAt = new Date();
    project.onboardingFailureReason = null;
    const saved = await this.projectsRepository.save(project);
    try {
      await this.validationService.scheduleTimeout(saved);
    } catch (error) {
      // The PR is open. Without the timeout job the project waits for a run
      // report, which the webhook still delivers.
      this.logger.error(
        `Could not schedule the onboarding timeout for project ${saved.id}: ${errorMessage(error)}`,
      );
    }
    return {
      state: saved.onboardingState,
      branch,
      pullRequestNumber: pullRequest.number,
      pullRequestUrl: pullRequest.htmlUrl,
    };
  }

  private async prepare(project: Project): Promise<Prepared> {
    const installationId = await this.resolveInstallationId(project);
    const repoFullName = project.githubRepoFullName;
    const repo = await this.github(() =>
      this.githubAppService.fetchRepo(installationId, repoFullName),
    );
    const snapshot = await this.github(() => this.readSnapshot(installationId, repoFullName, repo.defaultBranch));
    const detection = detectStack(snapshot);
    const plan = buildOnboardingPlan({
      appName: project.name,
      defaultBranch: repo.defaultBranch,
      detection,
      snapshot,
    });
    return {
      installationId,
      repoFullName,
      defaultBranch: repo.defaultBranch,
      detection,
      plan,
    };
  }

  private async readSnapshot(
    installationId: string,
    repoFullName: string,
    ref: string,
  ): Promise<RepoSnapshot> {
    const [entries, rootFiles] = await Promise.all([
      Promise.all(
        SNAPSHOT_PATHS.map(async (path) => [
          path,
          await this.githubAppService.fetchRepoFile(installationId, repoFullName, path, ref),
        ] as const),
      ),
      this.githubAppService.fetchRepoRootFiles(installationId, repoFullName, ref),
    ]);
    return { files: Object.fromEntries(entries), rootFiles };
  }

  /** The owner's GitHub App installation for the repository's account. */
  private async resolveInstallationId(project: Project): Promise<string> {
    const owner = project.githubRepoFullName.split('/')[0];
    const installation = await this.installationsRepository.findOne({
      where: { accountLogin: ILike(owner), deletedAt: IsNull(), suspendedAt: IsNull() },
    });
    if (!installation) {
      throw new UnprocessableEntityException(
        `The OpsIntel GitHub App is not installed on ${owner}, or the installation is suspended. Install it, then try again.`,
      );
    }
    return installation.installationId;
  }

  private saveDetection(project: Project, detection: StackDetection): void {
    project.stack = detection.stack;
    project.stackDetection = { ...detection, detectedAt: new Date().toISOString() };
  }

  /** Maps GitHub failures to HTTP errors without leaking tokens or response bodies. */
  private async github<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      const message = errorMessage(error);
      this.logger.error(`GitHub call failed during onboarding: ${message}`);
      if (message.includes('GitHub resource not found')) {
        throw new UnprocessableEntityException(
          'The OpsIntel GitHub App cannot access this repository. Check its repository access in GitHub.',
        );
      }
      if (message.includes('forbidden') || message.includes('401') || message.includes('403')) {
        throw new UnprocessableEntityException(
          `GitHub App authentication failed. Check GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY in your .env. Detail: ${message}`,
        );
      }
      throw new BadGatewayException(`GitHub request failed: ${message}`);
    }
  }
}

/** yyyymmddhhmmss in UTC. Keeps branch names unique and sortable. */
export function timestampSuffix(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, '').replace(/[-:T]/g, '');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
