import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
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
import { In, LessThan, MoreThan, Not, Repository } from 'typeorm';
import { Commit } from '../github/entities/commit.entity';
import { Release } from '../github/entities/release.entity';
import { Project } from '../projects/entities/project.entity';
import { ProjectsService } from '../projects/projects.service';
import {
  DEFAULT_COOLDOWN_MINUTES,
  DEFAULT_INITIAL_CHECK_DELAY_MS,
  DEFAULT_INITIAL_WINDOW_MINUTES,
  DEFAULT_LONG_CHECK_DELAY_MS,
  DEFAULT_LONG_WINDOW_MINUTES,
  INCIDENT_DETECTION_QUEUE,
} from './incidents.constants';
import { Incident, IncidentEvidence } from './entities/incident.entity';
import { IncidentCheck } from './entities/incident-check.entity';
import { IncidentTimelineEvent } from './entities/incident-timeline-event.entity';
import { IncidentState } from './enums/incident-state.enum';
import { IncidentSeverity } from './enums/incident-severity.enum';
import { LokiClientService } from './telemetry/loki-client.service';
import { PrometheusClientService } from './telemetry/prometheus-client.service';
import { ErrorGroupingService } from './analyzer/error-grouping.service';
import { StatisticalDetectorService } from './analyzer/statistical-detector.service';
import { NaiveSuspectRankingService } from './analyzer/suspect-ranking.service';
import { assertValidTransition } from './state-machine/incident-state-machine';

@Injectable()
export class IncidentsService {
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
    @InjectQueue(INCIDENT_DETECTION_QUEUE)
    private readonly incidentQueue: Queue,
    private readonly lokiClient: LokiClientService,
    private readonly prometheusClient: PrometheusClientService,
    private readonly errorGrouping: ErrorGroupingService,
    private readonly statisticalDetector: StatisticalDetectorService,
    private readonly suspectRanker: NaiveSuspectRankingService,
    private readonly projectsService: ProjectsService,
    private readonly configService: ConfigService,
    @Optional()
    @InjectQueue(NOTIFICATIONS_QUEUE)
    private readonly notificationsQueue?: Queue,
  ) {}

  /**
   * Schedule automatic delayed detection checks when a release succeeds.
   */
  async scheduleChecks(release: Release): Promise<void> {
    const initialDelay =
      this.configService.get<number>('INCIDENT_INITIAL_DELAY_MS') ??
      DEFAULT_INITIAL_CHECK_DELAY_MS;
    const longDelay =
      this.configService.get<number>('INCIDENT_LONG_DELAY_MS') ??
      DEFAULT_LONG_CHECK_DELAY_MS;

    const initialWindow =
      this.configService.get<number>('INCIDENT_INITIAL_WINDOW_MINUTES') ??
      DEFAULT_INITIAL_WINDOW_MINUTES;
    const longWindow =
      this.configService.get<number>('INCIDENT_LONG_WINDOW_MINUTES') ??
      DEFAULT_LONG_WINDOW_MINUTES;

    try {
      // 1. Initial check (default 3m delay)
      await this.incidentQueue.add(
        'check-release',
        { releaseId: release.id, windowMinutes: initialWindow },
        {
          jobId: `${release.id}:window:${initialWindow}`,
          delay: initialDelay,
          removeOnComplete: true,
          removeOnFail: false,
        },
      );

      // 2. Longer check to catch slow-burn failures (default 10m delay)
      await this.incidentQueue.add(
        'check-release',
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
   * Main detection run for a release and given time window.
   */
  async runDetectionCheck(
    releaseId: string,
    windowMinutes = DEFAULT_INITIAL_WINDOW_MINUTES,
    manual = false,
  ): Promise<{
    status: 'SUCCESS' | 'ERROR' | 'SKIPPED';
    incidentCreated: boolean;
    incidentId?: string | null;
    reason?: string;
  }> {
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

    const project = release.project;

    // ── Define pre-deploy baseline and post-deploy windows ───────────────────
    const now = new Date();
    const deployedAt = release.statusOccurredAt ?? release.createdAt;

    // Post-deploy window: [deployedAt, deployedAt + windowMinutes] or [now - windowMinutes, now]
    const postDeployEnd = now;
    const postDeployStart = new Date(
      postDeployEnd.getTime() - windowMinutes * 60 * 1000,
    );

    // Pre-deploy baseline window: identical duration immediately before deploy
    const baselineEnd = deployedAt;
    const baselineStart = new Date(
      baselineEnd.getTime() - windowMinutes * 60 * 1000,
    );

    // ── Query Telemetry (Loki & Prometheus) with error handling ──────────────
    let baselineLogs: any[] = [];
    let postDeployLogs: any[] = [];
    let baseline5xxRate = 0;
    let postDeploy5xxRate = 0;
    let postDeployTraffic = 0;
    let lokiQueryStr = '';
    let promQueryStr = '';

    try {
      lokiQueryStr = this.lokiClient.buildLogQuery(project.lokiLabels, true);
      promQueryStr = this.prometheusClient.build5xxRateQuery(
        project.prometheusJob,
        windowMinutes,
      );
      const promTrafficQuery = this.prometheusClient.buildTotalIncreaseQuery(
        project.prometheusJob,
        windowMinutes,
      );

      const [bLogs, pLogs, bRate, pRate, traffic] = await Promise.all([
        this.lokiClient.queryRange(lokiQueryStr, baselineStart, baselineEnd),
        this.lokiClient.queryRange(lokiQueryStr, postDeployStart, postDeployEnd),
        this.prometheusClient.queryScalar(
          this.prometheusClient.build5xxRateQuery(
            project.prometheusJob,
            windowMinutes,
          ),
          baselineEnd,
        ),
        this.prometheusClient.queryScalar(
          this.prometheusClient.build5xxRateQuery(
            project.prometheusJob,
            windowMinutes,
          ),
          postDeployEnd,
        ),
        this.prometheusClient.queryScalar(promTrafficQuery, postDeployEnd),
      ]);

      baselineLogs = bLogs;
      postDeployLogs = pLogs;
      baseline5xxRate = bRate ?? 0;
      postDeploy5xxRate = pRate ?? 0;
      // If Prometheus request count is zero/null, estimate traffic from log count
      postDeployTraffic = traffic ?? postDeployLogs.length;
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

    // ── Error Grouping & Fingerprinting ─────────────────────────────────────
    const errorGroups = this.errorGrouping.groupErrors(
      postDeployLogs,
      baselineLogs,
    );
    const hasNewFingerprint = errorGroups.some((g) => g.isNew && g.count >= 2);
    const topFingerprints = errorGroups.slice(0, 5).map((g) => g.fingerprint);

    // ── Statistical Detection ───────────────────────────────────────────────
    const evalResult = this.statisticalDetector.evaluate({
      baselineErrorLogs: baselineLogs.length,
      postDeployErrorLogs: postDeployLogs.length,
      baseline5xxRate,
      postDeploy5xxRate,
      postDeployTraffic,
      hasNewFingerprint,
    });

    // ── Auto-Resolve Check ──────────────────────────────────────────────────
    // If the error rate has returned to normal or is 0, auto-resolve any active incident
    await this.checkAutoResolve(project.id, evalResult.isIncident, release.id);

    // ── Record Check Result ─────────────────────────────────────────────────
    check.summary = {
      isIncident: evalResult.isIncident,
      reason: evalResult.reason,
      baselineErrorLogs: baselineLogs.length,
      postDeployErrorLogs: postDeployLogs.length,
      postDeploy5xxRate,
      traffic: postDeployTraffic,
    };

    if (!evalResult.isIncident) {
      check.status = 'SUCCESS';
      check.incidentCreated = false;
      await this.checksRepository.save(check);
      return {
        status: 'SUCCESS',
        incidentCreated: false,
        reason: evalResult.reason,
      };
    }

    // ── Cooldown Guard ──────────────────────────────────────────────────────
    const cooldownMinutes =
      this.configService.get<number>('DETECTOR_COOLDOWN_MINUTES') ??
      DEFAULT_COOLDOWN_MINUTES;
    const cooldownTime = new Date(Date.now() - cooldownMinutes * 60 * 1000);

    const existingIncident = await this.incidentsRepository.findOne({
      where: {
        projectId: project.id,
        state: Not(In([IncidentState.RESOLVED, IncidentState.DISMISSED])),
      },
      order: { detectedAt: 'DESC' },
    });

    if (existingIncident) {
      // If an active incident already exists for this release, do not duplicate
      if (existingIncident.releaseId === release.id) {
        check.status = 'SUCCESS';
        check.incidentCreated = false;
        check.incidentId = existingIncident.id;
        await this.checksRepository.save(check);
        return {
          status: 'SUCCESS',
          incidentCreated: false,
          incidentId: existingIncident.id,
          reason: 'Active incident already exists for this release',
        };
      }

      // If created within cooldown period on the same project
      if (existingIncident.detectedAt > cooldownTime) {
        check.status = 'SUCCESS';
        check.incidentCreated = false;
        check.incidentId = existingIncident.id;
        await this.checksRepository.save(check);
        return {
          status: 'SUCCESS',
          incidentCreated: false,
          incidentId: existingIncident.id,
          reason: `Cooldown active: previous incident detected within last ${cooldownMinutes} minutes`,
        };
      }
    }

    // ── Suspect Ranking ─────────────────────────────────────────────────────
    const candidateCommits = await this.findCommitsForRelease(release);
    const topFrames = errorGroups
      .map((g) => g.topFrame)
      .filter((f): f is NonNullable<typeof f> => Boolean(f));

    const suspects = await this.suspectRanker.rank(
      candidateCommits,
      topFrames,
    );

    // ── Create Incident & State Transitions ─────────────────────────────────
    const evidence: IncidentEvidence = {
      signals: {
        errorLogs: {
          baselineCount: baselineLogs.length,
          postDeployCount: postDeployLogs.length,
          ratio: evalResult.rateRatio,
        },
        metrics5xx: {
          baselineRate: baseline5xxRate,
          postDeployRate: postDeploy5xxRate,
          totalTraffic: postDeployTraffic,
        },
      },
      windows: {
        baseline: {
          start: baselineStart.toISOString(),
          end: baselineEnd.toISOString(),
        },
        postDeploy: {
          start: postDeployStart.toISOString(),
          end: postDeployEnd.toISOString(),
        },
      },
      queries: {
        loki: lokiQueryStr,
        prometheus: promQueryStr,
      },
      pValue: evalResult.pValue,
      confidence: evalResult.confidence,
      reason: evalResult.reason,
    };

    const incident = this.incidentsRepository.create({
      projectId: project.id,
      releaseId: release.id,
      title: `Degradation detected after release ${release.sha.slice(0, 7)}: ${evalResult.reason.slice(0, 100)}`,
      state: IncidentState.DETECTED,
      severity: evalResult.severity,
      fingerprints: topFingerprints,
      errorGroups: errorGroups.slice(0, 5),
      suspects,
      evidence,
      detectedAt: now,
      resolvedAt: null,
    });

    const savedIncident = await this.incidentsRepository.save(incident);

    // Initial timeline event: DETECTED
    await this.recordTimelineEvent(
      savedIncident.id,
      null,
      IncidentState.DETECTED,
      'Incident flagged by automated statistical detector',
      'system',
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
    }

    check.status = 'SUCCESS';
    check.incidentCreated = true;
    check.incidentId = savedIncident.id;
    await this.checksRepository.save(check);

    return {
      status: 'SUCCESS',
      incidentCreated: true,
      incidentId: savedIncident.id,
      reason: evalResult.reason,
    };
  }

  /**
   * Auto-resolve active incidents if metrics recovered or a newer release deployed.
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
      } else if (incident.releaseId !== currentReleaseId) {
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

    // Verify ownership of the incident's project
    if (incident.project.ownerId !== userId) {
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

    if (toState === IncidentState.RESOLVED) {
      await this.emitNotificationEvent(
        NOTIFICATION_JOB_INCIDENT_RESOLVED,
        saved.id,
      );
    }

    return saved;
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
}
