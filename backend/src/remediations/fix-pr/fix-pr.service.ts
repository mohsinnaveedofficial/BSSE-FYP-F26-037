import { InjectQueue } from '@nestjs/bullmq';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ILike, In, IsNull, LessThan, MoreThan, Not, Repository } from 'typeorm';
import { AuditActor, AuditService, SYSTEM_ACTOR } from '../../audit/audit.service';
import { Commit } from '../../github/entities/commit.entity';
import { GithubInstallation } from '../../github/entities/github-installation.entity';
import { Release } from '../../github/entities/release.entity';
import { GithubAppService } from '../../github/github-app.service';
import { isUniqueViolation } from '../../github/utils/unique-violation';
import { buildExplanationEvidence } from '../../incidents/explanation/explanation-evidence';
import { Incident } from '../../incidents/entities/incident.entity';
import { IncidentState } from '../../incidents/enums/incident-state.enum';
import { LlmGateway } from '../../llm/llm-gateway.service';
import { utcDay } from '../../llm/llm-usage.service';
import { Project } from '../../projects/entities/project.entity';
import { ProjectsService } from '../../projects/projects.service';
import { FixAttempt, FixRegressionRecord, FixTestRunRecord, FixValidationRecord } from '../entities/fix-attempt.entity';
import { FixPrUsage } from '../entities/fix-pr-usage.entity';
import { Remediation } from '../entities/remediation.entity';
import {
  ABANDONABLE_FIX_ATTEMPT_STATUSES,
  FixAttemptStatus,
  OPEN_FIX_ATTEMPT_STATUSES,
} from '../enums/fix-attempt.enums';
import { AuditActorType, RemediationStatus } from '../enums/remediation.enums';
import { loadFixPrConfig } from '../remediation-config';
import type { FixPrConfig, RemediationConfig } from '../remediation-config';
import { RemediationNotifier } from '../remediation-notifier.service';
import {
  FIX_ATTEMPT_QUEUED_EXPIRY_MS,
  FIX_CONTEXT_PER_FILE_CHARS,
  FIX_CONTEXT_TEST_CHARS,
  FIX_DRAFT_MAX_ITERATIONS,
  FIX_MAX_PATCH_CHARS,
  FIX_PR_REPO_SOURCE,
  FIX_PR_SANDBOX,
  REMEDIATION_CONFIG,
  REMEDIATION_JOB_FIX_PR,
  REMEDIATION_QUEUE,
} from '../remediations.constants';
import { createGitOps, realFs } from './git-ops';
import { requestDraft } from './fix-drafter';
import type { RepoSource } from './repo-source';
import type { SandboxRunner } from './sandbox';
import { PipelineFileChange, PipelineOutcome, runFixPipeline } from './fix-pipeline';
import { isSafeRelativePath, knownPackagesFrom } from './patch-validator';
import { findRelatedTests, listRepoFiles, readContextFiles } from './repo-files';
import { fixBranchName, fixPrBody, fixPrTitle, TestSummaryText } from './pr-text';
import { planForStack } from './stack-plan';

/** The attempt fields the pipeline fills in. Relations are never written through an update. */
type FixAttemptFields = Partial<
  Pick<
    FixAttempt,
    | 'iterations'
    | 'patch'
    | 'rationale'
    | 'validation'
    | 'baselineTest'
    | 'patchedTest'
    | 'regressionCheck'
    | 'branch'
    | 'prNumber'
    | 'prUrl'
    | 'model'
    | 'promptVersion'
    | 'startedAt'
  >
>;

/** Used when no fix-PR configuration is supplied. Every attempt is refused. */
const DISABLED: FixPrConfig = loadFixPrConfig(() => undefined);
/** Branches the service may create. Anything else is refused before a PR is opened. */
const BRANCH_PREFIX = 'opsintel/fix-';

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown error';
}

function summary(record: FixTestRunRecord | null): TestSummaryText | null {
  if (!record) return null;
  return {
    reported: record.reportedTests,
    total: record.total,
    passed: record.passed,
    failed: record.failed,
    failingTests: record.failingTests,
  };
}

/**
 * Turns an approved PROPOSE_PR remediation into a fix attempt: prepares the
 * repository, drafts and tests a patch, and opens a pull request only when the
 * tests pass. Every state change is a conditional update, so an abandon request
 * and the running job cannot overwrite each other.
 */
@Injectable()
export class FixPrService {
  private readonly logger = new Logger(FixPrService.name);

  constructor(
    @InjectRepository(FixAttempt)
    private readonly attempts: Repository<FixAttempt>,
    @InjectRepository(FixPrUsage)
    private readonly usage: Repository<FixPrUsage>,
    @InjectRepository(Remediation)
    private readonly remediations: Repository<Remediation>,
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @InjectRepository(Release)
    private readonly releases: Repository<Release>,
    @InjectRepository(Commit)
    private readonly commits: Repository<Commit>,
    @InjectRepository(GithubInstallation)
    private readonly installations: Repository<GithubInstallation>,
    @InjectQueue(REMEDIATION_QUEUE)
    private readonly queue: Queue,
    private readonly projects: ProjectsService,
    private readonly github: GithubAppService,
    private readonly gateway: LlmGateway,
    private readonly audit: AuditService,
    private readonly notifier: RemediationNotifier,
    private readonly config: ConfigService,
    @Inject(REMEDIATION_CONFIG)
    private readonly remediationConfig: RemediationConfig,
    @Inject(FIX_PR_SANDBOX)
    private readonly sandbox: SandboxRunner,
    @Inject(FIX_PR_REPO_SOURCE)
    private readonly repoSource: RepoSource,
  ) { }

  private get fixPrConfig(): FixPrConfig {
    return this.remediationConfig.fixPr ?? DISABLED;
  }

  /**
   * Why a fix PR cannot be requested or started for this incident now, or null
   * when it can. Checked at request, at approval, and when recommending.
   */
  availabilityReason(incident: Incident, project: Project): string | null {
    if (!this.fixPrConfig.enabled) return 'Fix PRs are turned off on this deployment (FIXPR_ENABLED).';
    if (!project.fixPrEnabled) return 'Fix PRs are turned off for this project.';
    if (!incident.suspects?.length) return 'The incident has no suspect commit to fix.';
    const settings = project.stackDetection?.settings;
    const plan = planForStack(settings, Boolean(settings?.lockfile));
    return 'reason' in plan ? plan.reason : null;
  }

  /**
   * Approval of a PROPOSE_PR remediation. `moveToApproved` is the conditional
   * status change. It runs after the attempt row exists, and the row is removed
   * again if that change loses a race.
   */
  async startForApproval(params: {
    remediation: Remediation;
    incident: Incident;
    project: Project;
    moveToApproved: () => Promise<boolean>;
    actor: AuditActor;
    now: Date;
  }): Promise<FixAttempt> {
    const { remediation, incident, project, actor, now } = params;
    const reason = this.availabilityReason(incident, project);
    if (reason) {
      throw new ConflictException(`Fix PR cannot start: ${reason}`);
    }
    if (!(await this.reserveDailySlot(project.id, now))) {
      throw new ConflictException('The daily fix-PR limit for this project is used up. Try again tomorrow.');
    }

    const attemptNumber = (await this.attempts.count({ where: { incidentId: incident.id } })) + 1;
    let attempt: FixAttempt;
    try {
      attempt = await this.attempts.save(
        this.attempts.create({
          incidentId: incident.id,
          remediationId: remediation.id,
          projectId: project.id,
          status: FixAttemptStatus.QUEUED,
          attemptNumber,
          iterations: 0,
          model: null,
          promptVersion: null,
        }),
      );
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('A fix attempt is already open for this incident.');
      }
      throw error;
    }

    const moved = await params.moveToApproved();
    if (!moved) {
      await this.attempts.delete({ id: attempt.id });
      throw new ConflictException('Remediation changed state while it was being decided. Reload and try again.');
    }
    await this.auditAttempt(attempt, actor, null, FixAttemptStatus.QUEUED, 'fix_attempt.queued', { attemptNumber });
    await this.enqueue(attempt.id);
    return attempt;
  }

  /** Expires QUEUED attempts that were never started. Called from the expiry sweep. */
  async expireStale(now: Date = new Date()): Promise<number> {
    const stale = await this.attempts.find({
      where: {
        status: FixAttemptStatus.QUEUED,
        createdAt: LessThan(new Date(now.getTime() - FIX_ATTEMPT_QUEUED_EXPIRY_MS)),
      },
    });
    let expired = 0;
    for (const attempt of stale) {
      const closed = await this.close(
        attempt,
        FixAttemptStatus.EXPIRED,
        'The fix attempt was queued but never started and has expired.',
        now,
      );
      if (closed) expired += 1;
    }
    return expired;
  }

  /** The job. Runs one attempt from start to pull request. Errors end the attempt; they are not thrown to the queue. */
  async run(attemptId: string): Promise<void> {
    const attempt = await this.attempts.findOne({
      where: { id: attemptId },
      relations: { incident: { project: true, release: true } },
    });
    if (!attempt || attempt.status !== FixAttemptStatus.QUEUED) return;

    const startedAt = new Date();
    const started = await this.transition(attempt.id, [FixAttemptStatus.QUEUED], FixAttemptStatus.PREPARING, {
      startedAt,
    });
    if (!started) return;
    await this.auditAttempt(attempt, SYSTEM_ACTOR, FixAttemptStatus.QUEUED, FixAttemptStatus.PREPARING, 'fix_attempt.preparing', {});
    await this.remediations.update(
      { id: attempt.remediationId, status: RemediationStatus.APPROVED },
      { status: RemediationStatus.EXECUTING, executionStartedAt: startedAt },
    );

    const tempRoot = await mkdtemp(join(tmpdir(), 'opsintel-fix-')).catch(() => null);
    if (!tempRoot) {
      await this.close(attempt, FixAttemptStatus.FAILED, 'Could not create a scratch directory.', new Date());
      return;
    }
    try {
      await this.execute(attempt, tempRoot, startedAt);
    } catch (error) {
      this.logger.error(`Fix attempt ${attempt.id} failed unexpectedly: ${errorName(error)}`);
      await this.close(
        attempt,
        FixAttemptStatus.FAILED,
        'An unexpected error stopped the fix attempt. See the server log.',
        new Date(),
      );
    } finally {
      await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async execute(attempt: FixAttempt, tempRoot: string, startedAt: Date): Promise<void> {
    const cfg = this.fixPrConfig;
    const incident = attempt.incident;
    const project = incident.project;
    const release = incident.release;
    const deadline = startedAt.getTime() + cfg.maxRuntimeMinutes * 60_000;

    // Re-check current state before spending anything.
    if (!cfg.enabled || !project.fixPrEnabled) {
      return this.abandon(attempt, 'Fix PRs were turned off after the approval.');
    }
    if (incident.state === IncidentState.RESOLVED || incident.state === IncidentState.DISMISSED) {
      return this.abandon(attempt, `The incident is ${incident.state} and no longer needs a fix.`);
    }
    if (release) {
      const newerSuccess = await this.releases.count({
        where: {
          projectId: project.id,
          status: 'success',
          statusOccurredAt: MoreThan(release.statusOccurredAt),
          id: Not(release.id),
        },
      });
      if (newerSuccess > 0) {
        return this.abandon(
          attempt,
          'A newer release was deployed after the suspect release, so the fix may already be in place.',
        );
      }
    }

    const settings = project.stackDetection?.settings;
    const planResult = planForStack(settings, Boolean(settings?.lockfile));
    if ('reason' in planResult) {
      return this.close(attempt, FixAttemptStatus.FAILED, planResult.reason, new Date()).then(() => undefined);
    }
    const plan = planResult.plan;

    const installationId = await this.resolveInstallationId(project);
    if (!installationId) {
      return this.close(
        attempt,
        FixAttemptStatus.FAILED,
        'The OpsIntel GitHub App is not installed on the repository owner, or the installation is suspended.',
        new Date(),
      ).then(() => undefined);
    }
    const token = await this.github.getInstallationToken(installationId);
    const baseDir = join(tempRoot, 'base');
    await mkdir(baseDir, { recursive: true });
    await this.repoSource.fetchAt({
      repoFullName: project.githubRepoFullName,
      sha: release?.sha ?? '',
      token,
      targetDir: baseDir,
    });

    const pkgRaw = await readFile(join(baseDir, 'package.json'), 'utf8').catch(() => null);
    const reqRaw = await readFile(join(baseDir, 'requirements.txt'), 'utf8').catch(() => null);
    if (plan.framework === 'jest') {
      const hasJest = pkgRaw !== null && /"jest"\s*:|\bjest\b/.test(pkgRaw);
      if (!hasJest) {
        return this.close(
          attempt,
          FixAttemptStatus.FAILED,
          'The test script does not run Jest, so fix PRs cannot check it.',
          new Date(),
        ).then(() => undefined);
      }
    }

    const repoFiles = await listRepoFiles(baseDir);
    const frameFiles = incident.errorGroups.slice(0, 5).flatMap((g) => [
      ...(g.frames ?? []).filter((f) => f.isApp).map((f) => f.repoPath ?? f.file),
      ...(g.topFrame?.repoPath ? [g.topFrame.repoPath] : []),
    ]);
    const suspectFiles = incident.suspects[0].matchedFiles ?? [];
    const sourcePaths = [...new Set([...frameFiles, ...suspectFiles])].filter(
      (p) => isSafeRelativePath(p) && repoFiles.includes(p),
    );
    if (sourcePaths.length === 0) {
      return this.close(
        attempt,
        FixAttemptStatus.FAILED,
        'None of the files in the stack trace or the suspect commit exist in the repository at this commit.',
        new Date(),
      ).then(() => undefined);
    }
    const relatedTests = findRelatedTests(repoFiles, sourcePaths);
    const allowedPaths = new Set([...sourcePaths, ...relatedTests]);

    const suspectCommit = await this.commits.findOne({
      where: { projectId: project.id, sha: incident.suspects[0].sha },
    });
    const evidence = buildExplanationEvidence(
      incident,
      suspectCommit
        ? { sha: suspectCommit.sha, message: suspectCommit.message, files: suspectCommit.files ?? [] }
        : null,
    ).blocks;
    const sourceFiles = await readContextFiles(baseDir, sourcePaths, FIX_CONTEXT_PER_FILE_CHARS, cfg.contextMaxChars);
    const testFiles = await readContextFiles(baseDir, relatedTests, FIX_CONTEXT_PER_FILE_CHARS, FIX_CONTEXT_TEST_CHARS);
    const cause = incident.explanation?.content?.likely_cause;
    const blocks = [
      ...evidence,
      ...(cause ? [{ name: 'explanation.probableCause', content: cause }] : []),
      ...sourceFiles.map((f, i) => ({ name: `file.${i + 1}`, content: `path: ${f.path}\n${f.content}` })),
      ...testFiles.map((f, i) => ({ name: `test.${i + 1}`, content: `path: ${f.path}\n${f.content}` })),
    ];

    const redactor = this.gateway.createRedactor();
    const redact = (text: string): string => redactor.redact(text);
    const image = plan.imageKind === 'node' ? cfg.sandbox.nodeImage : cfg.sandbox.pythonImage;

    // Abandon is read at each step boundary, so a stop takes effect before the next step.
    let abandoned = false;
    const refreshAbandoned = async (): Promise<void> => {
      if (abandoned) return;
      if ((await this.currentStatus(attempt.id)) === FixAttemptStatus.ABANDONED) abandoned = true;
    };

    const outcome = await runFixPipeline(
      {
        baseDir,
        workRoot: tempRoot,
        image,
        plan,
        installTimeoutMs: cfg.installTimeoutSeconds * 1000,
        testTimeoutMs: cfg.testTimeoutSeconds * 1000,
        maxIterations: FIX_DRAFT_MAX_ITERATIONS,
        outputMaxChars: cfg.outputMaxChars,
        policy: {
          maxFiles: cfg.maxFiles,
          maxChangedLines: cfg.maxChangedLines,
          maxPatchChars: FIX_MAX_PATCH_CHARS,
          allowedPaths,
          knownPackages: knownPackagesFrom(pkgRaw, reqRaw),
        },
        blocks,
        maxInputChars: Math.min(cfg.contextMaxChars + 8000, 60_000),
        maxOutputTokens: 2000,
        redact,
        shouldStop: async () => {
          await refreshAbandoned();
          return abandoned || Date.now() > deadline;
        },
        onStatus: async (status, iteration) => {
          // PREPARING is written by run() already, so only the later stages are recorded here.
          if (status === 'PREPARING') return;
          await refreshAbandoned();
          if (abandoned) return;
          const to = status as FixAttemptStatus;
          const moved = await this.transition(
            attempt.id,
            [...OPEN_FIX_ATTEMPT_STATUSES].filter((s) => s !== FixAttemptStatus.TESTS_PASSED),
            to,
            { iterations: iteration },
          );
          if (moved) {
            await this.auditAttempt(attempt, SYSTEM_ACTOR, null, to, `fix_attempt.${to.toLowerCase()}`, { iteration });
          }
        },
      },
      {
        sandbox: this.sandbox,
        draft: (call) =>
          requestDraft(this.gateway, {
            projectId: project.id,
            attemptId: attempt.id,
            iteration: call.iteration,
            blocks: call.blocks,
            feedback: call.feedback,
            maxInputChars: call.maxInputChars,
            maxOutputTokens: call.maxOutputTokens,
          }),
        fs: realFs,
        git: createGitOps(tempRoot, redact),
      },
    );

    await this.finish(attempt, project, incident, outcome, installationId, redact);
  }

  private async finish(
    attempt: FixAttempt,
    project: Project,
    incident: Incident,
    outcome: PipelineOutcome,
    installationId: string,
    redact: (text: string) => string,
  ): Promise<void> {
    const now = new Date();
    const record: FixAttemptFields = {
      iterations: outcome.iterations,
      model: outcome.model,
      promptVersion: outcome.promptVersion,
      patch: outcome.patch ? redact(outcome.patch) : null,
      rationale: outcome.rationale ? redact(outcome.rationale) : null,
      validation: outcome.validation as FixValidationRecord | null,
      baselineTest: outcome.baseline,
      patchedTest: outcome.patched,
      regressionCheck: outcome.regression as FixRegressionRecord | null,
    };

    if (outcome.status !== 'PR_READY') {
      if (outcome.status === 'ABANDONED') {
        await this.close(attempt, FixAttemptStatus.ABANDONED, outcome.reason, now, record);
        return;
      }
      const status = outcome.status === 'TESTS_FAILED' ? FixAttemptStatus.TESTS_FAILED : FixAttemptStatus.FAILED;
      await this.close(attempt, status, redact(outcome.reason), now, record);
      return;
    }

    // Tests passed. Refuse if the default branch changed the same files since the release.
    const repo = project.githubRepoFullName;
    const meta = await this.github.fetchRepo(installationId, repo);
    const defaultBranch = meta.defaultBranch;
    const drifted: string[] = [];
    for (const file of outcome.files) {
      const current = await this.github.fetchRepoFile(installationId, repo, file.path, defaultBranch);
      if (current !== file.before) drifted.push(file.path);
    }
    if (drifted.length > 0) {
      await this.close(
        attempt,
        FixAttemptStatus.FAILED,
        `The default branch changed these files after the suspect release, so the patch may not apply: ${drifted.join(', ')}. Start a new attempt.`,
        now,
        record,
      );
      return;
    }

    const shortId = incident.id.slice(0, 8);
    const branch = fixBranchName(shortId, attempt.attemptNumber);
    if (!branch.startsWith(BRANCH_PREFIX) || branch === defaultBranch) {
      await this.close(attempt, FixAttemptStatus.FAILED, 'Refused to open a pull request on an unexpected branch.', now, record);
      return;
    }
    const passed = await this.transition(
      attempt.id,
      [...OPEN_FIX_ATTEMPT_STATUSES],
      FixAttemptStatus.TESTS_PASSED,
      record,
    );
    if (!passed) return;
    await this.auditAttempt(attempt, SYSTEM_ACTOR, null, FixAttemptStatus.TESTS_PASSED, 'fix_attempt.tests_passed', {});

    const frontend = (this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3000').replace(/\/+$/, '');
    const explanation = incident.explanation?.content;
    const title = redact(fixPrTitle(shortId, incident.title));
    const body = redact(
      fixPrBody({
        incidentUrl: `${frontend}/incidents/${incident.id}`,
        incidentTitle: incident.title,
        probableCause: explanation?.likely_cause ?? null,
        evidence: (explanation?.evidence_points ?? []).slice(0, 6).map((p) => `${p.field}: ${p.observation}`),
        rationale: outcome.rationale ?? '',
        files: outcome.files.map((f) => f.path),
        regressionLine: this.regressionLine(outcome),
        baseline: summary(outcome.baseline),
        patched: summary(outcome.patched),
      }),
    );

    let pr: { number: number; htmlUrl: string };
    try {
      pr = await this.github.openPullRequest(installationId, repo, {
        baseBranch: defaultBranch,
        headBranch: branch,
        title,
        body,
        commitMessage: title,
        files: outcome.files.map((f: PipelineFileChange) => ({ path: f.path, content: f.after })),
      });
    } catch (error) {
      this.logger.warn(`Opening the fix PR for attempt ${attempt.id} failed: ${errorName(error)}`);
      await this.close(attempt, FixAttemptStatus.FAILED, 'Opening the pull request on GitHub failed. Try again later.', now, record);
      return;
    }

    const moved = await this.attempts.update(
      { id: attempt.id, status: FixAttemptStatus.TESTS_PASSED },
      { status: FixAttemptStatus.PR_OPENED, branch, prNumber: pr.number, prUrl: pr.htmlUrl, finishedAt: new Date() },
    );
    if (!moved.affected) return;
    await this.remediations.update(
      { id: attempt.remediationId, status: In([RemediationStatus.APPROVED, RemediationStatus.EXECUTING]) },
      {
        status: RemediationStatus.SUCCEEDED,
        failureReason: null,
        verification: { prUrl: pr.htmlUrl, prNumber: pr.number },
        executionFinishedAt: new Date(),
      },
    );
    await this.auditAttempt(attempt, SYSTEM_ACTOR, FixAttemptStatus.TESTS_PASSED, FixAttemptStatus.PR_OPENED, 'fix_attempt.pr_opened', {
      prNumber: pr.number,
      branch,
    });
    await this.notifier.result(attempt.remediationId);
  }

  private regressionLine(outcome: PipelineOutcome): string {
    const reg = outcome.regression;
    if (!reg || reg.status === 'NOT_REQUIRED') return 'none written for this change.';
    if (reg.status === 'PASSED') return `${reg.path} fails before the change and passes after it.`;
    return `${reg.path}: ${reg.status}.`;
  }

  /** Stops an attempt before any work was done, for example when the feature was switched off. */
  private async abandon(attempt: FixAttempt, reason: string): Promise<void> {
    await this.close(attempt, FixAttemptStatus.ABANDONED, reason, new Date());
  }

  /**
   * Moves an open attempt to a final status and mirrors it onto the remediation.
   * Returns false when the attempt is already final, so a second caller does nothing.
   */
  private async close(
    attempt: FixAttempt,
    status: FixAttemptStatus,
    reason: string,
    now: Date,
    fields: FixAttemptFields = {},
  ): Promise<boolean> {
    const from = await this.currentStatus(attempt.id);
    if (!from || !OPEN_FIX_ATTEMPT_STATUSES.includes(from)) return false;
    const result = await this.attempts.update(
      { id: attempt.id, status: In([...OPEN_FIX_ATTEMPT_STATUSES]) },
      { ...fields, status, failureReason: reason, finishedAt: now },
    );
    if (!result.affected) return false;
    await this.remediations.update(
      { id: attempt.remediationId, status: In([RemediationStatus.APPROVED, RemediationStatus.EXECUTING]) },
      { status: RemediationStatus.FAILED, failureReason: reason, executionFinishedAt: now },
    );
    await this.auditAttempt(attempt, SYSTEM_ACTOR, from, status, `fix_attempt.${status.toLowerCase()}`, {
      reason,
      iterations: fields.iterations ?? null,
    });
    await this.notifier.result(attempt.remediationId);
    return true;
  }

  /** Conditional status change from one of `from`. False when the attempt is in another state. */
  private async transition(
    id: string,
    from: FixAttemptStatus[],
    to: FixAttemptStatus,
    fields: FixAttemptFields = {},
  ): Promise<boolean> {
    const result = await this.attempts.update({ id, status: In(from) }, { ...fields, status: to });
    return (result.affected ?? 0) > 0;
  }

  private async currentStatus(id: string): Promise<FixAttemptStatus | null> {
    const row = await this.attempts.findOne({ where: { id }, select: { id: true, status: true } });
    return row?.status ?? null;
  }

  private async auditAttempt(
    attempt: FixAttempt,
    actor: AuditActor,
    from: FixAttemptStatus | null,
    to: FixAttemptStatus,
    action: string,
    detail: Record<string, unknown>,
  ): Promise<void> {
    await this.audit.record({
      projectId: attempt.projectId,
      actor,
      action,
      entityType: 'fix_attempt',
      entityId: attempt.id,
      before: from ? { status: from } : null,
      after: { status: to, ...detail },
    });
  }

  private async enqueue(attemptId: string): Promise<void> {
    try {
      await this.queue.add(
        REMEDIATION_JOB_FIX_PR,
        { fixAttemptId: attemptId },
        { jobId: `fix-pr:${attemptId}`, attempts: 1, removeOnComplete: true, removeOnFail: false },
      );
    } catch (error) {
      this.logger.warn(`Could not queue fix attempt ${attemptId}: ${errorName(error)}`);
      await this.close(
        await this.attempts.findOneOrFail({ where: { id: attemptId } }),
        FixAttemptStatus.FAILED,
        'The job could not be queued. Approve again later.',
        new Date(),
      );
    }
  }

  /** Atomically takes one slot of today's budget. False when the project already used it up. */
  private async reserveDailySlot(projectId: string, now: Date): Promise<boolean> {
    const limit = this.fixPrConfig.dailyLimitPerProject;
    if (limit <= 0) return false;
    const rows: unknown = await this.usage.query(
      `INSERT INTO "fix_pr_usage" ("projectId", "day", "attempts", "updatedAt")
       VALUES ($1, $2, 1, now())
       ON CONFLICT ("projectId", "day")
       DO UPDATE SET "attempts" = "fix_pr_usage"."attempts" + 1, "updatedAt" = now()
       WHERE "fix_pr_usage"."attempts" < $3
       RETURNING "attempts"`,
      [projectId, utcDay(now), limit],
    );
    return Array.isArray(rows) && rows.length > 0;
  }

  private async resolveInstallationId(project: Project): Promise<string | null> {
    const owner = project.githubRepoFullName.split('/')[0];
    const installation = await this.installations.findOne({
      where: { accountLogin: ILike(owner), deletedAt: IsNull(), suspendedAt: IsNull() },
    });
    return installation?.installationId ?? null;
  }

  /** Loads an attempt and checks the caller can see its project. Other teams get 404. */
  private async loadAccessible(id: string, userId: string): Promise<FixAttempt> {
    const attempt = await this.attempts.findOne({ where: { id } });
    if (!attempt) throw new NotFoundException('Fix attempt not found');
    await this.projects.findOne(attempt.projectId, userId);
    return attempt;
  }

  async listForIncident(incidentId: string, userId: string): Promise<FixAttempt[]> {
    const incident = await this.incidents.findOne({ where: { id: incidentId } });
    if (!incident) throw new NotFoundException('Incident not found');
    await this.projects.findOne(incident.projectId, userId);
    return this.attempts.find({ where: { incidentId }, order: { createdAt: 'DESC' } });
  }

  async getForUser(id: string, userId: string): Promise<FixAttempt> {
    return this.loadAccessible(id, userId);
  }

  /** A user stops an open attempt. The running job sees the new status at its next step boundary. */
  async abandonByUser(id: string, user: { id: string }, ip: string | null, now: Date = new Date()): Promise<FixAttempt> {
    const attempt = await this.loadAccessible(id, user.id);
    if (!ABANDONABLE_FIX_ATTEMPT_STATUSES.includes(attempt.status)) {
      throw new ConflictException(`Fix attempt is ${attempt.status}; only open attempts can be abandoned.`);
    }
    const from = attempt.status;
    const result = await this.attempts.update(
      { id: attempt.id, status: In([...ABANDONABLE_FIX_ATTEMPT_STATUSES]) },
      { status: FixAttemptStatus.ABANDONED, failureReason: 'Abandoned by a user.', finishedAt: now },
    );
    if (!result.affected) {
      throw new ConflictException('The attempt changed state. Reload and try again.');
    }
    await this.remediations.update(
      { id: attempt.remediationId, status: In([RemediationStatus.APPROVED, RemediationStatus.EXECUTING]) },
      { status: RemediationStatus.FAILED, failureReason: 'Abandoned by a user.', executionFinishedAt: now },
    );
    await this.auditAttempt(
      attempt,
      { type: AuditActorType.USER, id: user.id, ip },
      from,
      FixAttemptStatus.ABANDONED,
      'fix_attempt.abandoned',
      {},
    );
    await this.notifier.result(attempt.remediationId);
    return this.attempts.findOneOrFail({ where: { id: attempt.id } });
  }
}
