import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { Repository } from 'typeorm';
import { GithubAppService } from '../github/github-app.service';
import { Project } from '../projects/entities/project.entity';
import { OnboardingState } from '../projects/enums/onboarding-state.enum';
import { applyOnboardingTelemetry } from './generation/telemetry-scope';
import { redactSecrets, summarizeJobLog } from './failure-summary';
import {
  DEFAULT_VALIDATION_TIMEOUT_MINUTES,
  ONBOARDING_BRANCH_PREFIX,
  ONBOARDING_QUEUE,
  ONBOARDING_WORKFLOW_NAME,
} from './onboarding.constants';

export const VALIDATION_TIMEOUT_JOB = 'validation-timeout';
const MAX_FAILURE_REASON_CHARS = 2500;
const PASSING_JOB_CONCLUSIONS = new Set(['success', 'skipped', 'neutral']);

type WorkflowRunPayload = {
  id: number | string;
  name?: string;
  head_branch?: string | null;
  conclusion?: string | null;
};

/**
 * Tracks the onboarding PR's "OpsIntel CI" run. Webhooks move the project to
 * VALIDATING, then VALIDATED or FAILED. A timeout job marks the project FAILED
 * when no run reports within ONBOARDING_VALIDATION_TIMEOUT_MINUTES.
 */
@Injectable()
export class OnboardingValidationService {
  private readonly logger = new Logger(OnboardingValidationService.name);

  constructor(
    @InjectRepository(Project)
    private readonly projectsRepository: Repository<Project>,
    private readonly githubAppService: GithubAppService,
    private readonly configService: ConfigService,
    @InjectQueue(ONBOARDING_QUEUE)
    private readonly queue: Queue,
  ) { }

  timeoutMinutes(): number {
    const raw = Number(this.configService.get('ONBOARDING_VALIDATION_TIMEOUT_MINUTES'));
    return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_VALIDATION_TIMEOUT_MINUTES;
  }

  /** Queues the no-run timeout. The delayed job is a no-op once a run has reported. */
  async scheduleTimeout(project: Project): Promise<void> {
    if (!project.onboardingStartedAt) {
      return;
    }
    const startedAt = project.onboardingStartedAt;
    await this.queue.add(
      VALIDATION_TIMEOUT_JOB,
      { projectId: project.id, startedAt: startedAt.toISOString() },
      {
        delay: this.timeoutMinutes() * 60_000,
        jobId: `onboarding-timeout:${project.id}:${startedAt.getTime()}`,
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }

  /** Marks the project FAILED when its PR still has no run. Other states are left alone. */
  async expireIfNoRun(projectId: string, startedAt: string): Promise<void> {
    const project = await this.projectsRepository.findOne({ where: { id: projectId } });
    if (!project || project.onboardingState !== OnboardingState.PR_OPENED) {
      return;
    }
    if (!project.onboardingStartedAt || project.onboardingStartedAt.toISOString() !== startedAt) {
      // A newer onboarding PR replaced the one this timeout was queued for.
      return;
    }
    project.onboardingState = OnboardingState.FAILED;
    project.onboardingFailureReason =
      `No "${ONBOARDING_WORKFLOW_NAME}" workflow run reported for the onboarding pull request within ` +
      `${this.timeoutMinutes()} minutes. Check that GitHub Actions is enabled for the repository, then retry.`;
    await this.projectsRepository.save(project);
  }

  /**
   * Handles a workflow_run webhook for the onboarding PR's branch. Runs from
   * other workflows and other branches are ignored.
   */
  async handleWorkflowRun(
    payload: Record<string, unknown>,
    installationId: string | null,
  ): Promise<void> {
    const run = payload.workflow_run as WorkflowRunPayload | undefined;
    const repository = payload.repository as
      | { id?: number | string; full_name?: string }
      | undefined;
    const action = typeof payload.action === 'string' ? payload.action : '';
    const branch = run?.head_branch;
    if (
      !run ||
      !repository?.id ||
      run.name !== ONBOARDING_WORKFLOW_NAME ||
      !branch ||
      !branch.startsWith(ONBOARDING_BRANCH_PREFIX)
    ) {
      return;
    }
    const project = await this.projectsRepository.findOne({
      where: {
        githubRepoId: String(repository.id),
        onboardingBranch: branch,
      },
    });
    if (!project) {
      return;
    }

    if (action === 'requested' || action === 'in_progress') {
      if (project.onboardingState !== OnboardingState.VALIDATING) {
        project.onboardingState = OnboardingState.VALIDATING;
        await this.projectsRepository.save(project);
      }
      return;
    }
    if (action !== 'completed') {
      return;
    }

    if (run.conclusion === 'success') {
      project.onboardingState = OnboardingState.VALIDATED;
      // Set again once the generated code has built and tested. Keeps the scope
      // in place if an earlier write was skipped or cleared.
      applyOnboardingTelemetry(project);
      project.onboardingFailureReason = null;
    } else {
      project.onboardingState = OnboardingState.FAILED;
      project.onboardingFailureReason = await this.describeFailure(
        run,
        repository.full_name ?? null,
        installationId,
      );
    }
    await this.projectsRepository.save(project);
  }

  /** The failing job's name and its last error lines. Falls back to the conclusion alone. */
  private async describeFailure(
    run: WorkflowRunPayload,
    fullName: string | null,
    installationId: string | null,
  ): Promise<string> {
    const conclusion = run.conclusion ?? 'failure';
    const base = `The "${ONBOARDING_WORKFLOW_NAME}" run ended with ${conclusion}.`;
    if (!installationId || !fullName) {
      return base;
    }
    try {
      const jobs = await this.githubAppService.fetchRunJobs(
        installationId,
        fullName,
        String(run.id),
      );
      const failed = jobs.find(
        (job) => job.conclusion !== null && !PASSING_JOB_CONCLUSIONS.has(job.conclusion),
      );
      if (!failed) {
        return base;
      }
      const log = await this.githubAppService.fetchJobLogText(installationId, fullName, failed.id);
      const excerpt = summarizeJobLog(log);
      const reason = excerpt
        ? `Job "${failed.name}" ended with ${failed.conclusion}.\n\nLast error lines:\n${excerpt}`
        : `Job "${failed.name}" ended with ${failed.conclusion}.`;
      // Redacted again here: the reason is stored and shown to users.
      return redactSecrets(reason).slice(0, MAX_FAILURE_REASON_CHARS);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Could not read the failure log for run ${run.id}: ${redactSecrets(message)}`);
      return `${base} The job log could not be fetched.`;
    }
  }
}
