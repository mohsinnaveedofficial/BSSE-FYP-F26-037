import { InjectQueue } from '@nestjs/bullmq';
import {
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  NOTIFICATIONS_QUEUE,
  NOTIFICATION_JOB_INCIDENT_DETECTED,
  NOTIFICATION_JOB_INCIDENT_RESOLVED,
} from '../notifications/notifications.constants';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { AuditService, SYSTEM_ACTOR } from '../audit/audit.service';
import { AuditActorType } from '../remediations/enums/remediation.enums';
import {
  REMEDIATION_JOB_RECOMMEND,
  REMEDIATION_QUEUE,
} from '../remediations/remediations.constants';
import { ReleaseKind } from '../github/enums/release-kind.enum';
import { In, LessThan, MoreThan, Not, Repository } from 'typeorm';
import { Commit } from '../github/entities/commit.entity';
import { Release } from '../github/entities/release.entity';
import { Project } from '../projects/entities/project.entity';
import { ProjectsService } from '../projects/projects.service';
import {
  DEFAULT_COOLDOWN_MINUTES,
  DEFAULT_INITIAL_WINDOW_MINUTES,
  INCIDENT_DETECTION_QUEUE,
  INCIDENT_EXPLANATION_QUEUE,
  INCIDENT_JOB_CHECK_RELEASE,
  INCIDENT_JOB_EXPLAIN,
  INCIDENT_JOB_MONITOR_SWEEP,
  MONITOR_CHECK_WINDOW,
} from './incidents.constants';
import { Incident, IncidentEvidence } from './entities/incident.entity';
import { IncidentCheck } from './entities/incident-check.entity';
import {
  TelemetryScopeResult,
  TelemetrySkipReason,
  resolveTelemetryScope,
} from './telemetry/telemetry-scope';
import { IncidentTimelineEvent } from './entities/incident-timeline-event.entity';
import { IncidentState } from './enums/incident-state.enum';
import { NaiveSuspectRankingService } from './analyzer/suspect-ranking.service';
import { mergePathMapping } from './stack-trace/frame-resolver';
import { assertValidTransition } from './state-machine/incident-state-machine';
import { firingSignalNames, IncidentAction, planIncidentAction } from './incident-dedup';
import { isUniqueViolation } from '../github/utils/unique-violation';
import {
  DetectionOrchestratorService,
  DetectionOutcome,
} from './detection/detection-orchestrator.service';
import { DetectorConfigService } from './detection/detector-config.service';
import {
  DetectionMode,
  ReleaseCorrelation,
  SignalName,
} from './detection/detection.types';

export interface DetectionCheckResult {
  status: 'SUCCESS' | 'ERROR' | 'SKIPPED';
  incidentCreated: boolean;
  incidentId?: string | null;
  reason?: string;
  /** Set when the check was skipped because the project's telemetry is not configured. */
  skipReason?: TelemetrySkipReason;
}

/** Compact per-tick history kept on the monitor row for threshold tuning. */
const MONITOR_HISTORY_LIMIT = 50;
/** Check result reason when a parallel check had already opened the incident. */
const PARALLEL_UPDATE_REASON = 'Same problem is still open: updated the existing incident';

@Injectable()
export class IncidentsService implements OnModuleInit {
  private readonly logger = new Logger(IncidentsService.name);

  constructor(
    @InjectRepository(Incident)
    private readonly incidentsRepository: Repository<Incident>,
    @InjectRepository(IncidentTimelineEvent)
    private readonly timelineRepository: Repository<IncidentTimelineEvent>,
    @InjectRepository(IncidentCheck)
    private readonly checksRepository: Repository<IncidentCheck>,
    @InjectRepository(Release)
    private readonly releasesRepository: Repository<Release>,
    @InjectRepository(Commit)
    private readonly commitsRepository: Repository<Commit>,
    @InjectRepository(Project)
    private readonly projectsRepository: Repository<Project>,
    @InjectQueue(INCIDENT_DETECTION_QUEUE)
    private readonly incidentQueue: Queue,
    private readonly detection: DetectionOrchestratorService,
    private readonly detectorConfig: DetectorConfigService,
    private readonly suspectRanker: NaiveSuspectRankingService,
    private readonly projectsService: ProjectsService,
    private readonly configService: ConfigService,
    private readonly audit: AuditService,
    @Optional()
    @InjectQueue(NOTIFICATIONS_QUEUE)
    private readonly notificationsQueue?: Queue,
    @Optional()
    @InjectQueue(REMEDIATION_QUEUE)
    private readonly remediationQueue?: Queue,
    @Optional()
    @InjectQueue(INCIDENT_EXPLANATION_QUEUE)
    private readonly explanationQueue?: Queue,
  ) { }

  async onModuleInit(): Promise<void> {
    try {
      await this.scheduleMonitoring();
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Could not schedule ongoing monitoring: ${msg}`);
    }
  }

  /**
   * Register the repeating monitor sweep (only when DETECTOR_MONITOR_ENABLED
   * is true). The sweep visits every project and runs the same detector on a
   * sliding window, independent of any release.
   */
  async scheduleMonitoring(): Promise<void> {
    const { config } = this.detectorConfig.forProject({ id: '*' });
    if (!config.monitor.enabled) {
      return;
    }
    const every = Math.max(1, config.monitor.intervalMinutes) * 60 * 1000;
    const queue = this.incidentQueue as unknown as {
      upsertJobScheduler?: (
        id: string,
        repeat: { every: number },
        template: { name: string; data: unknown; opts: unknown },
      ) => Promise<unknown>;
    };
    if (typeof queue.upsertJobScheduler === 'function') {
      await queue.upsertJobScheduler(
        INCIDENT_JOB_MONITOR_SWEEP,
        { every },
        {
          name: INCIDENT_JOB_MONITOR_SWEEP,
          data: {},
          opts: { removeOnComplete: true, removeOnFail: true },
        },
      );
    }
  }

  /**
   * Schedule automatic delayed detection checks when a release succeeds:
   * a fast check and a slow check, by default 3 and 15 minutes after deploy.
   */
  async scheduleChecks(release: Release): Promise<void> {
    const { config } = this.detectorConfig.forProject({
      id: release.projectId,
      githubRepoFullName: release.project?.githubRepoFullName,
    });
    const lagMs = config.windows.ingestionLagSeconds * 1000;
    const initialWindow = config.windows.fastMinutes;
    const longWindow = config.windows.slowMinutes;
    const initialDelay = this.getNumberConfig(
      'INCIDENT_INITIAL_DELAY_MS',
      initialWindow * 60 * 1000 + lagMs,
    );
    const longDelay = this.getNumberConfig(
      'INCIDENT_LONG_DELAY_MS',
      longWindow * 60 * 1000 + lagMs,
    );

    try {
      // 1. Fast check: catches crashes and sharp regressions.
      await this.incidentQueue.add(
        INCIDENT_JOB_CHECK_RELEASE,
        { releaseId: release.id, windowMinutes: initialWindow },
        {
          jobId: `${release.id}:window:${initialWindow}`,
          delay: initialDelay,
          removeOnComplete: true,
          removeOnFail: false,
        },
      );

      // 2. Slow check: confirms weak signals and catches slow burns.
      await this.incidentQueue.add(
        INCIDENT_JOB_CHECK_RELEASE,
        { releaseId: release.id, windowMinutes: longWindow },
        {
          jobId: `${release.id}:window:${longWindow}`,
          delay: longDelay,
          removeOnComplete: true,
          removeOnFail: false,
        },
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (/already exists|duplicate/i.test(msg)) {
        return;
      }
      this.logger.error(
        `Failed to schedule incident checks for release ${release.id}: ${msg}`,
      );
    }
  }

  /**
   * Main detection run for a release and a post-deploy window.
   *
   * The post window is [deploy, deploy + windowMinutes], ending earlier if the
   * check runs early, so repeating a finished check evaluates identical data.
   */
  /**
   * Records a check that cannot run because the project has no valid telemetry
   * scope. Nothing is queried and no incident is created. The row stays SKIPPED,
   * so a later run after the settings are fixed can evaluate the release again.
   */
  private async skipNotConfigured(
    check: IncidentCheck,
    scope: Extract<TelemetryScopeResult, { ok: false }>,
  ): Promise<DetectionCheckResult> {
    check.status = 'SKIPPED';
    check.incidentCreated = false;
    check.incidentId = null;
    check.errorMessage = scope.message;
    check.summary = { skipReason: scope.reason, missing: scope.missing };
    await this.checksRepository.save(check);
    return {
      status: 'SKIPPED',
      incidentCreated: false,
      reason: scope.message,
      skipReason: scope.reason,
    };
  }

  async runDetectionCheck(
    releaseId: string,
    windowMinutes = DEFAULT_INITIAL_WINDOW_MINUTES,
    manual = false,
  ): Promise<DetectionCheckResult> {
    // ── Idempotency Check Record ─────────────────────────────────────────────
    let check = await this.checksRepository.findOne({
      where: { releaseId, windowMinutes },
    });

    if (check && check.status === 'SUCCESS' && !manual) {
      return {
        status: 'SKIPPED',
        incidentCreated: check.incidentCreated,
        incidentId: check.incidentId,
        reason: 'Check already completed for this release and window',
      };
    }

    if (!check) {
      check = this.checksRepository.create({
        releaseId,
        windowMinutes,
        status: 'PENDING',
        incidentCreated: false,
        incidentId: null,
        errorMessage: null,
        summary: null,
      });
      check = await this.checksRepository.save(check);
    }

    const release = await this.releasesRepository.findOne({
      where: { id: releaseId },
      relations: { project: true, previousRelease: true },
    });

    if (!release || !release.project) {
      check.status = 'SKIPPED';
      check.errorMessage = `Release ${releaseId} or connected project not found`;
      await this.checksRepository.save(check);
      return {
        status: 'SKIPPED',
        incidentCreated: false,
        reason: check.errorMessage,
      };
    }

    // Rollback releases are verified by the remediation executor. Fault detection
    // never raises an incident on them.
    if (release.kind === ReleaseKind.ROLLBACK) {
      check.status = 'SKIPPED';
      check.summary = {
        verificationOnly: true,
        remediationId: release.remediationId,
        reason: 'Rollback release: fault detection skipped',
      } as unknown as Record<string, unknown>;
      await this.checksRepository.save(check);
      return {
        status: 'SKIPPED',
        incidentCreated: false,
        reason: 'Rollback release: fault detection skipped (verification only)',
      };
    }
    const project = release.project;
    const scope = resolveTelemetryScope(project);
    if (!scope.ok) return this.skipNotConfigured(check, scope);
    const { config } = this.detectorConfig.forProject(project);

    // ── Windows ──────────────────────────────────────────────────────────────
    const now = new Date();
    const deployedAt = release.statusOccurredAt ?? release.createdAt;
    const lagMs = config.windows.ingestionLagSeconds * 1000;
    const nominalEnd = deployedAt.getTime() + windowMinutes * 60 * 1000;
    const postEnd = new Date(Math.min(now.getTime() - lagMs, nominalEnd));
    const postStart = deployedAt;
    const mode: DetectionMode =
      windowMinutes === config.windows.fastMinutes
        ? 'RELEASE_FAST'
        : windowMinutes === config.windows.slowMinutes
          ? 'RELEASE_SLOW'
          : 'RELEASE_CUSTOM';

    const previousPending = await this.loadPreviousPending(
      releaseId,
      windowMinutes,
      config.windows.fastMinutes,
    );

    // ── Telemetry, fingerprints, statistical decision ───────────────────────
    let outcome: DetectionOutcome;
    try {
      const releaseChangedFiles = await this.getReleaseChangedFiles(release);
      outcome = await this.detection.run({
        project,
        release: {
          id: release.id,
          sha: release.sha,
          ref: release.ref,
          description: release.description,
          deployedAt,
        },
        mode,
        postStart,
        postEnd,
        previousPending,
        releaseCorrelation: {
          kind: 'RELEASE',
          releaseId: release.id,
          minutesSinceDeploy: Math.max(
            0,
            (postEnd.getTime() - deployedAt.getTime()) / 60000,
          ),
        },
        releaseChangedFiles,
      });
    } catch (telemetryError) {
      const errorMsg =
        telemetryError instanceof Error
          ? telemetryError.message
          : String(telemetryError);
      this.logger.warn(
        `Telemetry unreachable for release ${releaseId}: ${errorMsg}`,
      );

      check.status = 'ERROR';
      check.errorMessage = `Telemetry query failed: ${errorMsg}`;
      await this.checksRepository.save(check);

      return {
        status: 'ERROR',
        incidentCreated: false,
        reason: check.errorMessage,
      };
    }

    const { decision } = outcome.record;

    // ── Auto-Resolve Check ──────────────────────────────────────────────────
    // A pending (unconfirmed) signal still counts as "not recovered".
    const stillDegraded =
      decision.fired || decision.signals.some((s) => s.status === 'FIRING');
    await this.checkAutoResolve(project.id, stillDegraded, release.id);

    // ── Record Check Result (fired or not, with near misses) ────────────────
    check.summary = {
      isIncident: decision.fired,
      reason: decision.reason,
      baselineErrorLogs: outcome.legacy.baselineErrorLogs,
      postDeployErrorLogs: outcome.legacy.postErrorLogs,
      postDeploy5xxRate: outcome.legacy.post5xxShare,
      traffic: outcome.legacy.traffic,
      detection: outcome.record,
    } as unknown as Record<string, unknown>;

    if (!decision.fired) {
      check.status = 'SUCCESS';
      check.incidentCreated = false;
      await this.checksRepository.save(check);
      return {
        status: 'SUCCESS',
        incidentCreated: false,
        reason: decision.reason,
      };
    }

    // ── Cooldown Guard ──────────────────────────────────────────────────────
    const cooldownMinutes = this.getNumberConfig(
      'DETECTOR_COOLDOWN_MINUTES',
      DEFAULT_COOLDOWN_MINUTES,
    );

    const plan = await this.planIncident(
      project.id,
      firingSignalNames(decision.signals),
      now,
      cooldownMinutes,
    );
    if (plan.kind !== 'CREATE') {
      const incident = await this.reuseIncident(plan);
      check.status = 'SUCCESS';
      check.incidentCreated = false;
      check.incidentId = incident.id;
      await this.checksRepository.save(check);
      return {
        status: 'SUCCESS',
        incidentCreated: false,
        incidentId: incident.id,
        reason: plan.kind === 'REOPEN'
          ? 'Same problem recurred within the cooldown: reopened the resolved incident'
          : 'Same problem is still open: updated the existing incident',
      };
    }

    const { incident: saved, created } = await this.createIncident(project, release, outcome, now);

    check.status = 'SUCCESS';
    check.incidentCreated = created;
    check.incidentId = saved.id;
    await this.checksRepository.save(check);

    return {
      status: 'SUCCESS',
      incidentCreated: created,
      incidentId: saved.id,
      reason: created ? decision.reason : PARALLEL_UPDATE_REASON,
    };
  }

  /**
   * Ongoing monitoring for one project, independent of releases. Evaluates a
   * sliding window against the window before it and the same clock window on
   * previous days. An incident found here carries releaseCorrelation NONE
   * unless a release landed within the correlation look-back.
   *
   * The Incident and IncidentCheck tables both require a release, and this
   * change adds no migration, so monitor results are anchored to the project's
   * latest successful release. The anchor never implies correlation: read
   * evidence.releaseCorrelation.kind.
   */
  async runMonitorCheck(
    projectId: string,
    manual = false,
    now: Date = new Date(),
  ): Promise<DetectionCheckResult> {
    const project = await this.projectsRepository.findOne({
      where: { id: projectId },
    });
    if (!project) {
      return {
        status: 'SKIPPED',
        incidentCreated: false,
        reason: `Project ${projectId} not found`,
      };
    }
    const { config } = this.detectorConfig.forProject(project);
    if (!config.monitor.enabled && !manual) {
      return {
        status: 'SKIPPED',
        incidentCreated: false,
        reason: 'Monitoring disabled for this project',
      };
    }

    const anchor = await this.releasesRepository.findOne({
      where: { projectId, status: 'success', kind: ReleaseKind.DEPLOY },
      order: { statusOccurredAt: 'DESC' },
    });
    if (!anchor) {
      return {
        status: 'SKIPPED',
        incidentCreated: false,
        reason: 'No successful release to anchor monitor results to',
      };
    }

    const scope = resolveTelemetryScope(project);
    if (!scope.ok) {
      const skipRow =
        (await this.checksRepository.findOne({
          where: { releaseId: anchor.id, windowMinutes: MONITOR_CHECK_WINDOW },
        })) ??
        this.checksRepository.create({
          releaseId: anchor.id,
          windowMinutes: MONITOR_CHECK_WINDOW,
          status: 'PENDING',
          incidentCreated: false,
          incidentId: null,
          errorMessage: null,
          summary: null,
        });
      return this.skipNotConfigured(skipRow, scope);
    }

    const intervalMs = Math.max(1, config.monitor.intervalMinutes) * 60 * 1000;
    const tick = Math.floor(now.getTime() / intervalMs);

    let row = await this.checksRepository.findOne({
      where: { releaseId: anchor.id, windowMinutes: MONITOR_CHECK_WINDOW },
    });
    const state = (row?.summary ?? {}) as {
      lastTick?: number;
      pending?: SignalName[];
      pendingSinceMs?: number | null;
      history?: unknown[];
    };
    if (row && state.lastTick === tick && !manual) {
      return {
        status: 'SKIPPED',
        incidentCreated: row.incidentCreated,
        incidentId: row.incidentId,
        reason: 'Monitor tick already evaluated',
      };
    }
    if (!row) {
      row = this.checksRepository.create({
        releaseId: anchor.id,
        windowMinutes: MONITOR_CHECK_WINDOW,
        status: 'PENDING',
        incidentCreated: false,
        incidentId: null,
        errorMessage: null,
        summary: null,
      });
    }

    const lagMs = config.windows.ingestionLagSeconds * 1000;
    const postEnd = new Date(now.getTime() - lagMs);
    const postStart = new Date(
      postEnd.getTime() - config.monitor.windowMinutes * 60 * 1000,
    );
    const deployedAt = anchor.statusOccurredAt ?? anchor.createdAt;
    const minutesSinceDeploy = (postEnd.getTime() - deployedAt.getTime()) / 60000;
    const correlated =
      minutesSinceDeploy <= config.monitor.correlationLookbackMinutes;
    const releaseCorrelation: ReleaseCorrelation = correlated
      ? { kind: 'RECENT_RELEASE', releaseId: anchor.id, minutesSinceDeploy }
      : {
        kind: 'NONE',
        lastReleaseId: anchor.id,
        minutesSinceDeploy,
      };

    let outcome: DetectionOutcome;
    try {
      outcome = await this.detection.run({
        project,
        release: correlated
          ? {
            id: anchor.id,
            sha: anchor.sha,
            ref: anchor.ref,
            description: anchor.description,
            deployedAt,
          }
          : null,
        mode: 'MONITOR',
        postStart,
        postEnd,
        previousPending: state.pending ?? [],
        previousPendingSinceMs: state.pendingSinceMs ?? null,
        releaseCorrelation,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      row.status = 'ERROR';
      row.errorMessage = `Telemetry query failed: ${msg}`;
      await this.checksRepository.save(row);
      return { status: 'ERROR', incidentCreated: false, reason: row.errorMessage };
    }

    const { decision } = outcome.record;
    const history = [
      ...(state.history ?? []),
      {
        at: outcome.record.evaluatedAt,
        fired: decision.fired,
        path: decision.path,
        severity: decision.severity,
        signals: decision.signals.map((s) => ({
          signal: s.signal,
          status: s.status,
          p: s.pValue,
          adjP: s.adjustedPValue,
          ratio: s.ratio,
          blockedBy: s.blockedBy,
        })),
        nearMisses: decision.nearMisses,
      },
    ].slice(-MONITOR_HISTORY_LIMIT);

    row.status = 'SUCCESS';
    row.errorMessage = null;
    row.summary = {
      isIncident: decision.fired,
      reason: decision.reason,
      lastTick: tick,
      pending: decision.confirmation.pending,
      pendingSinceMs: decision.confirmation.pendingSinceMs ?? null,
      history,
      detection: outcome.record,
    } as unknown as Record<string, unknown>;

    if (!decision.fired) {
      await this.checksRepository.save(row);
      return { status: 'SUCCESS', incidentCreated: false, reason: decision.reason };
    }

    // One active incident per project, and the same cooldown as release checks.
    const cooldownMinutes = this.getNumberConfig(
      'DETECTOR_COOLDOWN_MINUTES',
      DEFAULT_COOLDOWN_MINUTES,
    );
    const plan = await this.planIncident(
      projectId,
      firingSignalNames(decision.signals),
      now,
      cooldownMinutes,
    );
    if (plan.kind !== 'CREATE') {
      const incident = await this.reuseIncident(plan);
      row.incidentCreated = false;
      row.incidentId = incident.id;
      await this.checksRepository.save(row);
      return {
        status: 'SUCCESS',
        incidentCreated: false,
        incidentId: incident.id,
        reason: plan.kind === 'REOPEN'
          ? 'Same problem recurred within the cooldown: reopened the resolved incident'
          : 'Same problem is still open: updated the existing incident',
      };
    }

    const { incident: saved, created } = await this.createIncident(project, anchor, outcome, now);
    row.incidentCreated = created;
    row.incidentId = saved.id;
    await this.checksRepository.save(row);
    return {
      status: 'SUCCESS',
      incidentCreated: created,
      incidentId: saved.id,
      reason: created ? decision.reason : PARALLEL_UPDATE_REASON,
    };
  }

  /** Run the monitor for every project that has telemetry configured. */
  async runMonitorSweep(now: Date = new Date()): Promise<{
    checked: number;
    incidents: number;
    errors: number;
  }> {
    const projects = await this.projectsRepository.find();
    let checked = 0;
    let incidents = 0;
    let errors = 0;
    for (const project of projects) {
      try {
        const result = await this.runMonitorCheck(project.id, false, now);
        if (result.status === 'SKIPPED') continue;
        checked += 1;
        if (result.status === 'ERROR') errors += 1;
        if (result.incidentCreated) incidents += 1;
      } catch (error) {
        errors += 1;
        const msg = error instanceof Error ? error.message : String(error);
        this.logger.error(`Monitor check failed for project ${project.id}: ${msg}`);
      }
    }
    return { checked, incidents, errors };
  }

  /**
   * Stored detection decisions for a project, newest first. Includes checks
   * that did not fire, so a dashboard can show why OpsIntel stayed quiet.
   */
  async listChecksForProject(
    projectId: string,
    userId: string,
    perPage = 30,
    githubDeploymentId?: string,
  ): Promise<IncidentCheck[]> {
    await this.projectsService.findOne(projectId, userId);
    if (githubDeploymentId) {
      const release = await this.releasesRepository.findOne({
        where: { projectId, githubDeploymentId },
        select: { id: true },
      });
      if (!release) return [];
      return this.checksRepository.find({
        where: { releaseId: release.id },
        order: { createdAt: 'DESC' },
        take: perPage,
      });
    }

    const releases = await this.releasesRepository.find({
      where: { projectId },
      select: { id: true },
      order: { statusOccurredAt: 'DESC' },
      take: 50,
    });
    if (!releases.length) {
      return [];
    }
    return this.checksRepository.find({
      where: { releaseId: In(releases.map((r) => r.id)) },
      order: { createdAt: 'DESC' },
      take: perPage,
    });
  }

  /** Signals left pending by the fast check, read by the slow check. */
  private async loadPreviousPending(
    releaseId: string,
    windowMinutes: number,
    fastMinutes: number,
  ): Promise<SignalName[]> {
    if (windowMinutes <= fastMinutes) {
      return [];
    }
    const previous = await this.checksRepository.findOne({
      where: { releaseId, windowMinutes: fastMinutes },
    });
    const detection = (
      previous?.summary as {
        detection?: {
          decision?: { confirmation?: { pending?: SignalName[] } };
        };
      } | null
    )?.detection;
    return detection?.decision?.confirmation?.pending ?? [];
  }

  /**
   * Persist the incident, its timeline, suspects and notification. If another check
   * opened an incident for the project first, the partial unique index rejects this
   * insert, and that open incident is returned with `created: false`.
   */
  private async createIncident(
    project: Project,
    release: Release,
    outcome: DetectionOutcome,
    now: Date,
  ): Promise<{ incident: Incident; created: boolean }> {
    const { record, errorGroups } = outcome;
    const { decision } = record;
    const topFingerprints = errorGroups.slice(0, 5).map((g) => g.fingerprint);

    // ── Suspect Ranking ─────────────────────────────────────────────────────
    const candidateCommits = await this.findCommitsForRelease(release);
    // Pass the frame path as printed (e.g. /app/dist/x.js or .next/server/...)
    // so the resolver can apply the project's output-dir mapping itself.
    const topFrames = errorGroups
      .map((g) => {
        if (!g.topFrame) return undefined;
        const printed = g.frames?.find((f) => f.isApp)?.file;
        return { ...g.topFrame, file: printed || g.topFrame.file };
      })
      .filter((f): f is NonNullable<typeof f> => Boolean(f));

    const { config: detectorConfig } = this.detectorConfig.forProject(project);
    const suspects = await this.suspectRanker.rank(candidateCommits, topFrames, {
      pathMapping: mergePathMapping(
        detectorConfig.parser.pathMapping,
        detectorConfig.parser.buildPrefixes,
      ),
    });

    // ── Create Incident & State Transitions ─────────────────────────────────
    const errorLogs = decision.signals.find((s) => s.signal === 'errorLogs');
    const http = decision.signals.find((s) => s.signal === 'http5xx');
    const httpComparison = http?.comparisons.find(
      (c) => c.baseline === http.chosenBaseline,
    );
    const num = (v: unknown): number => (typeof v === 'number' ? v : 0);

    const evidence: IncidentEvidence = {
      firingSignals: firingSignalNames(decision.signals),
      signals: {
        errorLogs: {
          baselineCount: outcome.legacy.baselineErrorLogs,
          postDeployCount: outcome.legacy.postErrorLogs,
          ratio: errorLogs?.ratio ?? 1,
        },
        metrics5xx: {
          baselineRate: num(httpComparison?.observed.baselineShare),
          postDeployRate: num(httpComparison?.observed.postShare),
          totalTraffic: outcome.legacy.traffic ?? 0,
        },
      },
      windows: {
        baseline: record.windows.baselines[0]
          ? {
            start: record.windows.baselines[0].start,
            end: record.windows.baselines[0].end,
          }
          : { start: record.windows.post.start, end: record.windows.post.start },
        postDeploy: {
          start: record.windows.post.start,
          end: record.windows.post.end,
        },
      },
      queries: {
        loki: record.queries.find((q) => q.name === 'errorLogs.count')?.query,
        prometheus: record.queries.find((q) => q.name === 'http.errors5xx')
          ?.query,
      },
      pValue: errorLogs?.pValue ?? http?.pValue ?? undefined,
      confidence:
        errorLogs?.pValue !== null && errorLogs?.pValue !== undefined
          ? Math.max(0, Math.min(1, 1 - errorLogs.pValue))
          : undefined,
      reason: decision.reason,
      detection: record,
      causeHints: record.causeHints,
      releaseCorrelation: record.releaseCorrelation,
    };

    const noCorrelation = record.releaseCorrelation.kind === 'NONE';
    const title = noCorrelation
      ? `Degradation detected with no release correlation: ${decision.reason.slice(0, 100)}`
      : `Degradation detected after release ${release.sha.slice(0, 7)}: ${decision.reason.slice(0, 100)}`;

    const incident = this.incidentsRepository.create({
      projectId: project.id,
      releaseId: release.id,
      title,
      state: IncidentState.DETECTED,
      severity: decision.severity,
      fingerprints: topFingerprints,
      errorGroups: errorGroups.slice(0, 5),
      suspects,
      evidence,
      detectedAt: now,
      resolvedAt: null,
    });

    let savedIncident: Incident;
    try {
      savedIncident = await this.incidentsRepository.save(incident);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return this.absorbIntoOpenIncident(project.id, error);
    }

    // Initial timeline event: DETECTED
    await this.recordTimelineEvent(
      savedIncident.id,
      null,
      IncidentState.DETECTED,
      'Incident flagged by automated statistical detector',
      'system',
      { path: decision.path, mode: record.mode },
    );

    // Transition: DETECTED -> ANALYZING
    assertValidTransition(savedIncident.state, IncidentState.ANALYZING);
    savedIncident.state = IncidentState.ANALYZING;
    await this.incidentsRepository.save(savedIncident);
    await this.recordTimelineEvent(
      savedIncident.id,
      IncidentState.DETECTED,
      IncidentState.ANALYZING,
      'Fingerprint grouping and suspect analysis initiated',
      'system',
    );

    // Transition: ANALYZING -> SUSPECT_FOUND
    if (suspects.length > 0) {
      assertValidTransition(savedIncident.state, IncidentState.SUSPECT_FOUND);
      savedIncident.state = IncidentState.SUSPECT_FOUND;
      await this.incidentsRepository.save(savedIncident);
      await this.recordTimelineEvent(
        savedIncident.id,
        IncidentState.ANALYZING,
        IncidentState.SUSPECT_FOUND,
        `Identified ${suspects.length} suspect commit(s); top suspect: ${suspects[0].sha.slice(0, 7)}`,
        'system',
        { topSuspect: suspects[0] },
      );

      await this.emitNotificationEvent(
        NOTIFICATION_JOB_INCIDENT_DETECTED,
        savedIncident.id,
      );
      await this.enqueueRecommendation(savedIncident.id);
      await this.enqueueExplanation(savedIncident.id);
    }
    return { incident: savedIncident, created: true };
  }

  /**
   * Another check inserted the project's open incident first. Record the overlap on
   * that incident and return it. The insert error is rethrown when no open incident
   * exists, because then the conflict has another cause.
   */
  private async absorbIntoOpenIncident(
    projectId: string,
    insertError: unknown,
  ): Promise<{ incident: Incident; created: boolean }> {
    const open = await this.incidentsRepository.findOne({
      where: {
        projectId,
        state: Not(In([IncidentState.RESOLVED, IncidentState.DISMISSED])),
      },
      order: { detectedAt: 'DESC' },
    });
    if (!open) {
      throw insertError;
    }
    await this.recordTimelineEvent(
      open.id,
      open.state,
      open.state,
      'A parallel check saw the same problem: updated instead of creating a duplicate',
      'system',
    );
    return { incident: open, created: false };
  }

  /**
   * What a firing check does with the project's incidents (see incident-dedup.ts).
   */
  private async planIncident(
    projectId: string,
    firingSignals: string[],
    now: Date,
    cooldownMinutes: number,
  ): Promise<IncidentAction> {
    const open = await this.incidentsRepository.findOne({
      where: {
        projectId,
        state: Not(In([IncidentState.RESOLVED, IncidentState.DISMISSED])),
      },
      order: { detectedAt: 'DESC' },
    });
    const last = await this.incidentsRepository.findOne({
      where: { projectId, state: In([IncidentState.RESOLVED]) },
      order: { resolvedAt: 'DESC' },
    });
    const ref = (i: Incident | null) =>
      i
        ? {
          id: i.id,
          firingSignals: i.evidence?.firingSignals ?? [],
          resolvedAt: i.resolvedAt ?? null,
        }
        : null;
    return planIncidentAction({
      open: ref(open),
      lastResolved: ref(last),
      firingSignals,
      now,
      cooldownMs: cooldownMinutes * 60 * 1000,
    });
  }

  /** Apply an UPDATE or REOPEN plan and return the incident the check belongs to. */
  private async reuseIncident(plan: IncidentAction): Promise<Incident> {
    if (plan.kind === 'CREATE') {
      throw new Error('reuseIncident is only for UPDATE or REOPEN');
    }
    const incident = await this.incidentsRepository.findOne({ where: { id: plan.incidentId } });
    if (!incident) {
      throw new Error(`incident ${plan.incidentId} disappeared before it could be reused`);
    }
    if (plan.kind === 'REOPEN') {
      await this.transitionState(
        incident,
        IncidentState.DETECTED,
        'Reopened: the same problem recurred within the cooldown',
        'system',
      );
      incident.resolvedAt = null;
      await this.incidentsRepository.save(incident);
    }
    return incident;
  }

  /**
   * Auto-resolve active incidents if metrics recovered or a newer release deployed.
   * A newer release does not close an incident while the current check is still
   * degraded: the problem is ongoing, so the open incident keeps it.
   */
  private async checkAutoResolve(
    projectId: string,
    isCurrentDegraded: boolean,
    currentReleaseId: string,
  ): Promise<void> {
    const activeIncidents = await this.incidentsRepository.find({
      where: {
        projectId,
        state: In([
          IncidentState.DETECTED,
          IncidentState.ANALYZING,
          IncidentState.SUSPECT_FOUND,
          IncidentState.NOTIFIED,
        ]),
      },
    });

    if (!activeIncidents.length) {
      return;
    }

    for (const incident of activeIncidents) {
      // Condition 1: Error rate is back to normal baseline
      if (!isCurrentDegraded && incident.releaseId === currentReleaseId) {
        await this.transitionState(
          incident,
          IncidentState.RESOLVED,
          'Auto-resolved: telemetry metrics returned to normal baseline',
          'system',
        );
      } else if (incident.releaseId !== currentReleaseId && !isCurrentDegraded) {
        // Condition 2: Superseded by a newer successful release
        await this.transitionState(
          incident,
          IncidentState.RESOLVED,
          `Auto-resolved: superseded by newer release ${currentReleaseId}`,
          'system',
        );
      }
    }
  }

  /**
   * List incidents for a project with ownership validation and pagination.
   */
  async listForProject(
    projectId: string,
    userId: string,
    page = 1,
    perPage = 30,
    state?: IncidentState,
  ): Promise<{
    items: Incident[];
    total: number;
    page: number;
    perPage: number;
  }> {
    // 404 if project doesn't exist or is not accessible by this user
    await this.projectsService.findOne(projectId, userId);

    const where: Record<string, unknown> = { projectId };
    if (state) {
      where.state = state;
    }

    const [items, total] = await this.incidentsRepository.findAndCount({
      where,
      order: { detectedAt: 'DESC', createdAt: 'DESC' },
      skip: (page - 1) * perPage,
      take: perPage,
      relations: { release: true },
    });

    return { items, total, page, perPage };
  }

  /**
   * Get single incident by ID with ownership verification.
   */
  async findOne(id: string, userId: string): Promise<Incident> {
    const incident = await this.incidentsRepository.findOne({
      where: { id },
      relations: { project: true, release: true, timeline: true },
      order: {
        timeline: { createdAt: 'ASC' },
      },
    });

    if (!incident || !incident.project) {
      throw new NotFoundException('Incident not found');
    }

    // Verify team/project access via ProjectsService
    try {
      await this.projectsService.findOne(incident.projectId, userId);
    } catch {
      throw new NotFoundException('Incident not found');
    }

    return incident;
  }

  /**
   * Manual state transition (e.g. DISMISSED or RESOLVED) by project owner.
   */
  async updateState(
    id: string,
    userId: string,
    toState: IncidentState,
    reason?: string,
  ): Promise<Incident> {
    const incident = await this.findOne(id, userId);

    return this.transitionState(
      incident,
      toState,
      reason ?? `Manual transition to ${toState}`,
      userId,
    );
  }

  /**
   * Execute and record an incident state transition.
   */
  async transitionState(
    incident: Incident,
    toState: IncidentState,
    reason: string,
    actor: string,
  ): Promise<Incident> {
    assertValidTransition(incident.state, toState);

    const fromState = incident.state;
    incident.state = toState;
    if (toState === IncidentState.RESOLVED) {
      incident.resolvedAt = new Date();
    }

    const saved = await this.incidentsRepository.save(incident);
    await this.recordTimelineEvent(
      saved.id,
      fromState,
      toState,
      reason,
      actor,
    );
    await this.recordStateAudit(saved, fromState, toState, actor);

    if (toState === IncidentState.RESOLVED) {
      await this.emitNotificationEvent(
        NOTIFICATION_JOB_INCIDENT_RESOLVED,
        saved.id,
      );
    }

    return saved;
  }

  /** Adds a timeline entry without changing the state (for example, a failed rollback). */
  async addTimelineNote(incidentId: string, reason: string, actor: string): Promise<void> {
    const incident = await this.incidentsRepository.findOne({ where: { id: incidentId } });
    if (!incident) {
      throw new NotFoundException('Incident not found');
    }
    await this.recordTimelineEvent(incident.id, incident.state, incident.state, reason, actor);
  }

  private async recordStateAudit(
    incident: Incident,
    fromState: IncidentState,
    toState: IncidentState,
    actor: string,
  ): Promise<void> {
    const system = actor === 'system' || actor.startsWith('system:');
    const automatic = system && toState === IncidentState.RESOLVED;
    await this.audit.record({
      projectId: incident.projectId,
      actor: system ? SYSTEM_ACTOR : { type: AuditActorType.USER, id: actor },
      action: automatic ? 'incident.auto_resolved' : 'incident.state_changed',
      entityType: 'incident',
      entityId: incident.id,
      before: { state: fromState },
      after: { state: toState },
    });
  }

  /** Queues rule-based recommendations. Runs in a job so detection is not blocked on it. */
  private async enqueueRecommendation(incidentId: string): Promise<void> {
    if (!this.remediationQueue) return;
    try {
      await this.remediationQueue.add(
        REMEDIATION_JOB_RECOMMEND,
        { incidentId },
        {
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to enqueue remediation recommendation for incident ${incidentId}: ${msg}`,
      );
    }
  }

  /**
   * Queues the plain-language explanation. It runs on its own queue, so a slow or failing
   * model call cannot delay detection, and a failure to enqueue is only logged.
   */
  private async enqueueExplanation(incidentId: string): Promise<void> {
    if (!this.explanationQueue) return;
    try {
      await this.explanationQueue.add(
        INCIDENT_JOB_EXPLAIN,
        { incidentId },
        {
          attempts: 2,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to enqueue the explanation for incident ${incidentId}: ${msg}`);
    }
  }

  private async emitNotificationEvent(
    jobName: string,
    incidentId: string,
  ): Promise<void> {
    if (!this.notificationsQueue) {
      return;
    }
    try {
      await this.notificationsQueue.add(
        jobName,
        { incidentId },
        {
          removeOnComplete: true,
          removeOnFail: false,
        },
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Failed to enqueue ${jobName} for incident ${incidentId}: ${msg}`,
      );
    }
  }

  private async recordTimelineEvent(
    incidentId: string,
    fromState: IncidentState | null,
    toState: IncidentState,
    reason: string | null,
    actor: string,
    metadata: Record<string, unknown> | null = null,
  ): Promise<IncidentTimelineEvent> {
    const event = this.timelineRepository.create({
      incidentId,
      fromState,
      toState,
      reason,
      actor,
      metadata,
    });
    return this.timelineRepository.save(event);
  }

  private getNumberConfig(key: string, fallback: number): number {
    const raw = this.configService.get<string | number>(key);
    if (raw === undefined || raw === null || raw === '') {
      return fallback;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  /**
   * Fetch candidate commits for suspect ranking between previous release and current release.
   */
  private async findCommitsForRelease(release: Release): Promise<Commit[]> {
    const where: Record<string, unknown> = { projectId: release.projectId };

    if (release.previousRelease?.statusOccurredAt) {
      where.authoredAt = MoreThan(release.previousRelease.statusOccurredAt);
    }

    const commits = await this.commitsRepository.find({
      where,
      order: { authoredAt: 'DESC', createdAt: 'DESC' },
      take: 20,
    });

    return commits;
  }

  private async getReleaseChangedFiles(release: Release): Promise<string[] | null> {
    let previous = release.previousRelease;
    if (!previous) {
      previous = await this.releasesRepository.findOne({
        where: {
          projectId: release.projectId,
          environment: release.environment ?? undefined,
          statusOccurredAt: LessThan(release.statusOccurredAt),
          id: Not(release.id),
        },
        order: { statusOccurredAt: 'DESC', createdAt: 'DESC' },
      });
    }

    if (!previous) return null;
    if (previous.sha === release.sha) return [];

    const commits = await this.commitsRepository.find({
      where: {
        projectId: release.projectId,
        createdAt: MoreThan(previous.createdAt),
      },
      order: { createdAt: 'ASC' },
      take: 100,
    });
    return commits.flatMap((commit) =>
      (commit.files ?? []).map((file) => file.filename),
    );
  }
}
