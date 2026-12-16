import { ReleaseKind } from '../github/enums/release-kind.enum';
import { OnboardingState } from '../projects/enums/onboarding-state.enum';
import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { getQueueToken } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { QueryFailedError } from 'typeorm';
import { Commit } from '../github/entities/commit.entity';
import { Release } from '../github/entities/release.entity';
import { Project } from '../projects/entities/project.entity';
import { ProjectsService } from '../projects/projects.service';
import { ErrorGroupingService } from './analyzer/error-grouping.service';
import { StatisticalDetectorService } from './analyzer/statistical-detector.service';
import { NaiveSuspectRankingService } from './analyzer/suspect-ranking.service';
import { DetectionOrchestratorService } from './detection/detection-orchestrator.service';
import { DetectorConfigService } from './detection/detector-config.service';
import { TelemetryScenario, createTelemetryMocks } from './detection/test-utils';
import { IncidentCheck } from './entities/incident-check.entity';
import { IncidentTimelineEvent } from './entities/incident-timeline-event.entity';
import { Incident } from './entities/incident.entity';
import { IncidentState } from './enums/incident-state.enum';
import {
  INCIDENT_DETECTION_QUEUE,
  INCIDENT_EXPLANATION_QUEUE,
  INCIDENT_JOB_EXPLAIN,
  MONITOR_CHECK_WINDOW,
} from './incidents.constants';
import {
  NOTIFICATIONS_QUEUE,
  NOTIFICATION_JOB_INCIDENT_DETECTED,
  NOTIFICATION_JOB_INCIDENT_RESOLVED,
} from '../notifications/notifications.constants';
import { IncidentsService } from './incidents.service';
import { AuditService } from '../audit/audit.service';
import { REMEDIATION_JOB_RECOMMEND, REMEDIATION_QUEUE } from '../remediations/remediations.constants';
import { RemediationType } from '../remediations/enums/remediation.enums';
import { LokiClientService } from './telemetry/loki-client.service';
import { PrometheusClientService } from './telemetry/prometheus-client.service';

describe('IncidentsService', () => {
  let service: IncidentsService;
  let orchestrator: DetectionOrchestratorService;
  let mockIncidentsRepo: any;
  let mockTimelineRepo: any;
  let mockChecksRepo: any;
  let mockReleasesRepo: any;
  let mockCommitsRepo: any;
  let mockProjectsRepo: any;
  let mockQueue: any;
  let mockNotificationsQueue: any;
  let mockAudit: any;
  let mockRemediationQueue: any;
  let mockExplanationQueue: any;
  let mockLokiClient: any;
  let mockPrometheusClient: any;
  let mockProjectsService: any;
  let configValues: Record<string, unknown>;

  const fakeProject: Project = {
    id: 'proj-1',
    name: 'opsintel',
    githubRepoId: '100',
    githubRepoFullName: 'acme/opsintel',
    defaultBranch: 'main',
    isPrivate: false,
    stack: 'UNKNOWN' as any,
    lokiLabels: { app: 'nest-demo' },
    prometheusJob: 'nest-demo',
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
    ownerId: 'user-1',
    owner: null as any,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const fakeRelease: Release = {
    id: 'rel-1',
    projectId: 'proj-1',
    project: fakeProject,
    githubDeploymentId: '500',
    githubStatusId: '501',
    environment: 'production',
    sha: 'sha-deploy-1',
    ref: 'main',
    status: 'success',
    statusOccurredAt: new Date('2026-01-01T12:00:00Z'),
    previousReleaseId: 'rel-prev',
    previousRelease: {
      id: 'rel-prev',
      sha: 'previous-sha',
      createdAt: new Date('2026-01-01T11:00:00Z'),
    } as Release,
    hasMigration: false,
    kind: ReleaseKind.DEPLOY,
    remediationId: null,
    description: null,
    createdAt: new Date('2026-01-01T12:00:00Z'),
    updatedAt: new Date('2026-01-01T12:00:00Z'),
  };
  const DEPLOY_MS = fakeRelease.statusOccurredAt.getTime();

  const useTelemetry = (scenario: Partial<TelemetryScenario>) => {
    const { loki, prom } = createTelemetryMocks({ postStartMs: DEPLOY_MS, ...scenario });
    Object.assign(mockLokiClient, loki);
    Object.assign(mockPrometheusClient, prom);
  };

  const errorLines = (n: number) =>
    Array.from({ length: n }, () =>
      JSON.stringify({
        level: 'error',
        message: "Cannot read properties of null (reading 'notes')",
        stack:
          "TypeError: Cannot read properties of null\n    at OrdersController.findOne (orders.controller.ts:32:15)",
      }),
    );

  /** A stateful IncidentCheck repository keyed by (releaseId, windowMinutes). */
  const statefulChecks = () => {
    const rows = new Map<string, any>();
    const key = (w: any) => `${w.releaseId}:${w.windowMinutes}`;
    mockChecksRepo.findOne.mockImplementation(async ({ where }: any) => rows.get(key(where)) ?? null);
    mockChecksRepo.save.mockImplementation(async (e: any) => {
      const saved = { ...e, id: e.id ?? `check-${rows.size + 1}` };
      rows.set(key(saved), saved);
      return saved;
    });
    return rows;
  };

  beforeEach(async () => {
    configValues = {
      DETECTOR_MIN_TRAFFIC: 5,
      DETECTOR_MIN_ABSOLUTE_INCREASE: 3,
      DETECTOR_RATE_RATIO_THRESHOLD: 2.0,
    };

    mockIncidentsRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      create: jest.fn((d) => ({ ...d, id: 'inc-1' })),
      save: jest.fn((e) => Promise.resolve({ ...e, id: e.id ?? 'inc-1' })),
    };

    mockTimelineRepo = {
      create: jest.fn((d) => ({ ...d, id: 'event-1' })),
      save: jest.fn((e) => Promise.resolve({ ...e, id: 'event-1' })),
    };

    mockChecksRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((d) => ({ ...d, id: 'check-1' })),
      save: jest.fn((e) => Promise.resolve({ ...e, id: 'check-1' })),
    };

    mockReleasesRepo = {
      findOne: jest.fn().mockResolvedValue(fakeRelease),
      find: jest.fn().mockResolvedValue([{ id: 'rel-1' }]),
    };

    mockProjectsRepo = {
      findOne: jest.fn().mockResolvedValue(fakeProject),
      find: jest.fn().mockResolvedValue([fakeProject]),
    };

    mockCommitsRepo = {
      find: jest.fn().mockResolvedValue([
        {
          id: 'c1',
          projectId: 'proj-1',
          sha: 'sha-commit-1',
          message: 'feat: add bug',
          authorName: 'Alice',
          files: [
            {
              filename: 'orders.controller.ts',
              status: 'modified',
              patch: 'findOne',
              truncated: false,
            },
          ],
        },
      ]),
    };

    mockQueue = {
      add: jest.fn().mockResolvedValue({ id: 'job-1' }),
      upsertJobScheduler: jest.fn().mockResolvedValue(undefined),
    };

    mockLokiClient = {};
    mockAudit = { record: jest.fn().mockResolvedValue({}) };
    mockRemediationQueue = { add: jest.fn().mockResolvedValue({}) };
    mockExplanationQueue = { add: jest.fn().mockResolvedValue({}) };
    mockPrometheusClient = {};
    useTelemetry({ baseRequests: 100, postRequests: 100 });

    mockProjectsService = {
      findOne: jest.fn().mockResolvedValue(fakeProject),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IncidentsService,
        { provide: AuditService, useValue: mockAudit },
        { provide: getQueueToken(REMEDIATION_QUEUE), useValue: mockRemediationQueue },
        { provide: getQueueToken(INCIDENT_EXPLANATION_QUEUE), useValue: mockExplanationQueue },
        { provide: getRepositoryToken(Incident), useValue: mockIncidentsRepo },
        {
          provide: getRepositoryToken(IncidentTimelineEvent),
          useValue: mockTimelineRepo,
        },
        {
          provide: getRepositoryToken(IncidentCheck),
          useValue: mockChecksRepo,
        },
        { provide: getRepositoryToken(Release), useValue: mockReleasesRepo },
        { provide: getRepositoryToken(Commit), useValue: mockCommitsRepo },
        { provide: getRepositoryToken(Project), useValue: mockProjectsRepo },
        {
          provide: getQueueToken(INCIDENT_DETECTION_QUEUE),
          useValue: mockQueue,
        },
        {
          provide: getQueueToken(NOTIFICATIONS_QUEUE),
          useValue: (mockNotificationsQueue = {
            add: jest.fn().mockResolvedValue({ id: 'notif-job-1' }),
          }),
        },
        { provide: LokiClientService, useValue: mockLokiClient },
        { provide: PrometheusClientService, useValue: mockPrometheusClient },
        { provide: ProjectsService, useValue: mockProjectsService },
        ErrorGroupingService,
        StatisticalDetectorService,
        NaiveSuspectRankingService,
        DetectionOrchestratorService,
        DetectorConfigService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => configValues[key]),
          },
        },
      ],
    }).compile();

    service = module.get(IncidentsService);
    orchestrator = module.get(DetectionOrchestratorService);
  });

  describe('stored detection checks', () => {
    it('can export check rows for one webhook deployment', async () => {
      const row = { id: 'check-1', summary: { detection: { decision: { nearMisses: [] } } } };
      mockReleasesRepo.findOne.mockResolvedValue({ id: 'release-for-deployment' });
      mockChecksRepo.find.mockResolvedValue([row]);

      const checks = await service.listChecksForProject(
        'proj-1',
        'user-1',
        100,
        '12345',
      );

      expect(mockReleasesRepo.findOne).toHaveBeenCalledWith({
        where: { projectId: 'proj-1', githubDeploymentId: '12345' },
        select: { id: true },
      });
      expect(mockChecksRepo.find).toHaveBeenCalledWith({
        where: { releaseId: 'release-for-deployment' },
        order: { createdAt: 'DESC' },
        take: 100,
      });
      expect(checks).toEqual([row]);
    });
  });

  describe('scheduleChecks', () => {
    it('enqueues a fast (3 min) and a slow (15 min) check with deduplication IDs', async () => {
      await service.scheduleChecks(fakeRelease);

      expect(mockQueue.add).toHaveBeenCalledTimes(2);
      expect(mockQueue.add).toHaveBeenCalledWith(
        'check-release',
        { releaseId: fakeRelease.id, windowMinutes: 3 },
        expect.objectContaining({
          jobId: `${fakeRelease.id}:window:3`,
          delay: 3 * 60_000 + 15_000,
        }),
      );
      expect(mockQueue.add).toHaveBeenCalledWith(
        'check-release',
        { releaseId: fakeRelease.id, windowMinutes: 15 },
        expect.objectContaining({
          jobId: `${fakeRelease.id}:window:15`,
          delay: 15 * 60_000 + 15_000,
        }),
      );
    });

    it('honours per-project windows and the legacy delay overrides', async () => {
      configValues.DETECTOR_PROJECT_CONFIG_JSON = JSON.stringify({
        'proj-1': { windows: { fastMinutes: 2, slowMinutes: 10 } },
      });
      configValues.INCIDENT_INITIAL_DELAY_MS = 25000;
      await service.scheduleChecks(fakeRelease);
      expect(mockQueue.add).toHaveBeenCalledWith(
        'check-release',
        { releaseId: 'rel-1', windowMinutes: 2 },
        expect.objectContaining({ jobId: 'rel-1:window:2', delay: 25000 }),
      );
      expect(mockQueue.add).toHaveBeenCalledWith(
        'check-release',
        { releaseId: 'rel-1', windowMinutes: 10 },
        expect.objectContaining({ delay: 10 * 60_000 + 15_000 }),
      );
    });
  });

  describe('runDetectionCheck', () => {
    it('creates no incident when error rate is flat, but stores why', async () => {
      useTelemetry({ baseRequests: 100, postRequests: 100, baseErrors: 0, postErrors: 0 });

      const result = await service.runDetectionCheck('rel-1', 3);

      expect(result.status).toBe('SUCCESS');
      expect(result.incidentCreated).toBe(false);
      expect(mockIncidentsRepo.save).not.toHaveBeenCalled();

      const saved = mockChecksRepo.save.mock.calls.at(-1)[0];
      expect(saved.status).toBe('SUCCESS');
      const detection = saved.summary.detection;
      expect(detection.mode).toBe('RELEASE_FAST');
      expect(detection.decision.fired).toBe(false);
      expect(detection.decision.signals).toHaveLength(4);
      expect(detection.queries.length).toBeGreaterThan(5);
      expect(detection.windows.baselines[0].label).toBe('pre-deploy');
      expect(detection.config.guards).toBeDefined();
      expect(saved.summary.isIncident).toBe(false);
    });

    it('persists near-miss signals with their statistics, thresholds, windows and queries', async () => {
      const rows = statefulChecks();
      useTelemetry({
        baseRequests: 100,
        postRequests: 100,
        baseErrors: 0,
        postErrors: 1,
      });

      const result = await service.runDetectionCheck('rel-1', 3);

      expect(result.status).toBe('SUCCESS');
      expect(result.incidentCreated).toBe(false);

      const saved = rows.get('rel-1:3');
      expect(saved).toBeDefined();
      const detection = saved.summary.detection;
      const errorLogs = detection.decision.signals.find(
        (signal: { signal: string }) => signal.signal === 'errorLogs',
      );
      const comparison = errorLogs.comparisons.find(
        (item: { baseline: string }) => item.baseline === 'pre-deploy',
      );

      expect(saved.status).toBe('SUCCESS');
      expect(detection.decision.fired).toBe(false);
      expect(errorLogs.status).toBe('NEAR_MISS');
      expect(detection.decision.nearMisses).toContainEqual(
        expect.objectContaining({
          signal: 'errorLogs',
          blockedBy: 'significance',
          pValue: expect.any(Number),
        }),
      );
      expect(comparison).toMatchObject({
        statistic: { rateRatio: expect.any(Number), pValue: expect.any(Number) },
        guards: expect.arrayContaining([
          expect.objectContaining({
            name: 'minAbsoluteIncrease',
            threshold: 3,
          }),
        ]),
      });
      expect(detection.windows).toMatchObject({
        post: { minutes: 3 },
      });
      expect(detection.windows.baselines).toEqual(
        expect.arrayContaining([expect.objectContaining({ label: 'pre-deploy' })]),
      );
      expect(detection.queries).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'errorLogs.count',
            source: 'loki',
            window: 'post-deploy',
            query: expect.any(String),
            ok: true,
          }),
        ]),
      );
    });

    it('anchors the post-deploy window to the deploy so repeated runs see identical data', async () => {
      await service.runDetectionCheck('rel-1', 3);
      const first = mockLokiClient.queryMetricRange.mock.calls[0];
      expect(first[1].getTime()).toBeGreaterThanOrEqual(DEPLOY_MS);
      const record = mockChecksRepo.save.mock.calls.at(-1)[0].summary.detection;
      expect(record.windows.post.start).toBe(fakeRelease.statusOccurredAt.toISOString());
      expect(record.windows.post.end).toBe(new Date(DEPLOY_MS + 3 * 60_000).toISOString());
    });

    it('creates an incident with suspects, evidence, cause hints and timeline events when errors spike', async () => {
      useTelemetry({
        baseRequests: 600,
        postRequests: 600,
        baseErrors: 0,
        postErrors: 2,
        base5xx: 0,
        post5xx: 90,
        postLines: errorLines(15),
        routes5xxPost: { '/orders/:id': 520 },
      });

      const result = await service.runDetectionCheck('rel-1', 3);

      expect(result.status).toBe('SUCCESS');
      expect(result.incidentCreated).toBe(true);
      expect(result.incidentId).toBe('inc-1');
      expect(mockTimelineRepo.save).toHaveBeenCalled();
      expect(mockNotificationsQueue.add).toHaveBeenCalledWith(
        NOTIFICATION_JOB_INCIDENT_DETECTED,
        { incidentId: 'inc-1' },
        expect.any(Object),
      );

      const created = mockIncidentsRepo.create.mock.calls[0][0];
      expect(created.severity).toBe('HIGH'); // 15% of requests failed
      expect(created.fingerprints).toHaveLength(1);
      expect(created.errorGroups[0]).toMatchObject({ count: 15, isNew: true });
      expect(created.suspects[0].matchedFiles).toContain('orders.controller.ts');
      expect(created.title).toContain('release sha-dep');
      // SUSPECT_FOUND also queues the plain-language explanation, on its own queue
      expect(mockExplanationQueue.add).toHaveBeenCalledWith(
        INCIDENT_JOB_EXPLAIN,
        { incidentId: 'inc-1' },
        expect.objectContaining({ attempts: 2 }),
      );
      // SUSPECT_FOUND queues rule-based recommendations
      expect(mockRemediationQueue.add).toHaveBeenCalledWith(
        REMEDIATION_JOB_RECOMMEND,
        { incidentId: 'inc-1' },
        expect.any(Object),
      );
      const ev = created.evidence;
      expect(ev.detection.decision.fired).toBe(true);
      expect(ev.detection.decision.path).toBeTruthy();
      expect(ev.causeHints.verdict).toBe('LIKELY_CODE_CHANGE');
      expect(ev.releaseCorrelation.kind).toBe('RELEASE');
      // fields read by the notification formatter keep their shape
      expect(ev.signals.metrics5xx.postDeployRate).toBeCloseTo(0.15, 3);
      expect(ev.signals.errorLogs.ratio).toBeGreaterThan(1);
      expect(ev.queries.loki).toContain('count_over_time');
      expect(ev.queries.prometheus).toContain('http_requests_total');
    });

    it('still creates the incident, with its state and recommendation, when the explanation queue is down', async () => {
      mockExplanationQueue.add.mockRejectedValue(new Error('Redis connection lost'));
      useTelemetry({ baseRequests: 600, postRequests: 600, post5xx: 90, postErrors: 3, postLines: errorLines(12) });

      const result = await service.runDetectionCheck('rel-1', 3);

      expect(result.status).toBe('SUCCESS');
      expect(result.incidentCreated).toBe(true);
      expect(mockExplanationQueue.add).toHaveBeenCalledTimes(1);
      expect(mockRemediationQueue.add).toHaveBeenCalledWith(REMEDIATION_JOB_RECOMMEND, { incidentId: 'inc-1' }, expect.any(Object));
      expect(mockNotificationsQueue.add).toHaveBeenCalledWith(NOTIFICATION_JOB_INCIDENT_DETECTED, { incidentId: 'inc-1' }, expect.any(Object));
    });

    it('does not queue an explanation when no suspect was found', async () => {
      mockCommitsRepo.find.mockResolvedValue([]);
      useTelemetry({ baseRequests: 600, postRequests: 600, post5xx: 90, postErrors: 3, postLines: errorLines(12) });

      await service.runDetectionCheck('rel-1', 3);

      expect(mockExplanationQueue.add).not.toHaveBeenCalled();
    });

    it('still creates incident when notification queue fails', async () => {
      mockNotificationsQueue.add.mockRejectedValueOnce(
        new Error('Redis connection lost'),
      );
      useTelemetry({ baseRequests: 600, postRequests: 600, post5xx: 90, postErrors: 3, postLines: errorLines(12) });

      const result = await service.runDetectionCheck('rel-1', 3);

      expect(result.status).toBe('SUCCESS');
      expect(result.incidentCreated).toBe(true);
      expect(result.incidentId).toBe('inc-1');
    });

    it('fires on a crash from the first check (crash fast path)', async () => {
      useTelemetry({ crashes: 3, baseRequests: 100, postRequests: 100 });
      const result = await service.runDetectionCheck('rel-1', 3);
      expect(result.incidentCreated).toBe(true);
      expect(mockIncidentsRepo.create.mock.calls[0][0].evidence.detection.decision.path).toBe('CRASH_FAST_PATH');
    });

    it('records check as ERROR and creates no incident when telemetry fails', async () => {
      mockLokiClient.queryMetricRange.mockRejectedValue(
        new Error('Connection refused to Loki:3100'),
      );

      const result = await service.runDetectionCheck('rel-1', 3);

      expect(result.status).toBe('ERROR');
      expect(result.incidentCreated).toBe(false);
      expect(result.reason).toContain('Telemetry query failed');
      expect(mockIncidentsRepo.save).not.toHaveBeenCalled();
    });

    it('is idempotent: duplicate checks for the same release and window do not create duplicate incidents', async () => {
      // Existing check already completed successfully
      mockChecksRepo.findOne.mockResolvedValue({
        id: 'check-1',
        releaseId: 'rel-1',
        windowMinutes: 3,
        status: 'SUCCESS',
        incidentCreated: true,
        incidentId: 'existing-inc-1',
      });

      const result = await service.runDetectionCheck('rel-1', 3, false);

      expect(result.status).toBe('SKIPPED');
      expect(result.incidentId).toBe('existing-inc-1');
      expect(mockIncidentsRepo.save).not.toHaveBeenCalled();
    });

    it('is idempotent end to end: the second run of a finished check does nothing', async () => {
      statefulChecks();
      useTelemetry({ crashes: 3 });
      const first = await service.runDetectionCheck('rel-1', 3);
      const second = await service.runDetectionCheck('rel-1', 3);
      expect(first.incidentCreated).toBe(true);
      expect(second.status).toBe('SKIPPED');
      expect(second.incidentId).toBe('inc-1');
      expect(mockIncidentsRepo.create).toHaveBeenCalledTimes(1);
      expect(mockLokiClient.queryMetricRange.mock.calls.length).toBeGreaterThan(0);
    });

    it('a manual re-run evaluates the same window and reaches the same decision', async () => {
      const rows = statefulChecks();
      useTelemetry({ baseRequests: 600, postRequests: 600, post5xx: 40, postErrors: 1 });
      await service.runDetectionCheck('rel-1', 3);
      const a = JSON.parse(JSON.stringify(rows.get('rel-1:3').summary.detection));
      await service.runDetectionCheck('rel-1', 3, true);
      const b = rows.get('rel-1:3').summary.detection;
      delete a.evaluatedAt;
      const bCopy = JSON.parse(JSON.stringify(b));
      delete bCopy.evaluatedAt;
      expect(bCopy).toEqual(a);
    });

    it('does not open a second incident while one is active for the release', async () => {
      useTelemetry({ crashes: 3 });
      mockIncidentsRepo.findOne.mockResolvedValue({
        id: 'active-1',
        releaseId: 'rel-1',
        detectedAt: new Date(),
      });
      const result = await service.runDetectionCheck('rel-1', 3);
      expect(result.incidentCreated).toBe(false);
      expect(result.incidentId).toBe('active-1');
      expect(mockIncidentsRepo.create).not.toHaveBeenCalled();
    });

    it('the slow check reads what the fast check left pending', async () => {
      const spy = jest.spyOn(orchestrator, 'run');
      const rows = statefulChecks();
      rows.set('rel-1:3', {
        id: 'c-fast',
        releaseId: 'rel-1',
        windowMinutes: 3,
        status: 'SUCCESS',
        summary: { detection: { decision: { confirmation: { pending: ['http5xx'] } } } },
      });
      await service.runDetectionCheck('rel-1', 15);
      expect(spy.mock.calls.at(-1)![0]).toMatchObject({
        mode: 'RELEASE_SLOW',
        previousPending: ['http5xx'],
      });
      await service.runDetectionCheck('rel-1', 3, true);
      expect(spy.mock.calls.at(-1)![0]).toMatchObject({ mode: 'RELEASE_FAST', previousPending: [] });
    });
  });

  describe('rollback releases', () => {
    it('skips fault detection for a ROLLBACK release and records a verification-only check', async () => {
      mockReleasesRepo.findOne.mockResolvedValueOnce({
        ...fakeRelease,
        kind: ReleaseKind.ROLLBACK,
        remediationId: 'rem-9',
        project: fakeProject,
      });
      const spy = jest.spyOn(orchestrator, 'run');
      const result = await service.runDetectionCheck('rel-1', 3);
      expect(result.status).toBe('SKIPPED');
      expect(result.incidentCreated).toBe(false);
      expect(spy).not.toHaveBeenCalled();
      expect(mockIncidentsRepo.create).not.toHaveBeenCalled();
      const saved = mockChecksRepo.save.mock.calls.at(-1)[0];
      expect(saved.status).toBe('SKIPPED');
      expect(saved.summary).toMatchObject({ verificationOnly: true, remediationId: 'rem-9' });
    });
  });

  describe('state audit', () => {
    const freshIncident = () => ({ id: 'inc-1', projectId: 'proj-1', state: 'SUSPECT_FOUND', resolvedAt: null });

    it('records incident.auto_resolved for a system-driven resolution', async () => {
      await service.transitionState(freshIncident() as never, 'RESOLVED' as never, 'auto', 'system:remediation');
      expect(mockAudit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          projectId: 'proj-1',
          action: 'incident.auto_resolved',
          actor: { type: 'system' },
          before: { state: 'SUSPECT_FOUND' },
          after: { state: 'RESOLVED' },
        }),
      );
    });

    it('records incident.state_changed with the user as actor for a manual transition', async () => {
      await service.transitionState(freshIncident() as never, 'DISMISSED' as never, 'not actionable', 'user-42');
      expect(mockAudit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'incident.state_changed', actor: { type: 'user', id: 'user-42' } }),
      );
    });

    it('addTimelineNote writes an entry without changing the state', async () => {
      mockIncidentsRepo.findOne.mockResolvedValueOnce(freshIncident());
      await service.addTimelineNote('inc-1', 'Rollback failed: x', 'system:remediation');
      expect(mockTimelineRepo.save).toHaveBeenLastCalledWith(
        expect.objectContaining({ fromState: 'SUSPECT_FOUND', toState: 'SUSPECT_FOUND', reason: 'Rollback failed: x' }),
      );
    });
  });

  describe('auto-resolve', () => {
    it('marks active incident as RESOLVED when telemetry returns to normal', async () => {
      const activeIncident = {
        id: 'inc-active',
        projectId: 'proj-1',
        releaseId: 'rel-1',
        state: IncidentState.SUSPECT_FOUND,
        resolvedAt: null,
      };

      mockIncidentsRepo.find.mockResolvedValue([activeIncident]);

      // Telemetry normal: 0 errors, 100 traffic
      useTelemetry({ baseRequests: 100, postRequests: 100 });

      await service.runDetectionCheck('rel-1', 3);

      expect(mockIncidentsRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'inc-active',
          state: IncidentState.RESOLVED,
        }),
      );
      expect(mockNotificationsQueue.add).toHaveBeenCalledWith(
        NOTIFICATION_JOB_INCIDENT_RESOLVED,
        { incidentId: 'inc-active' },
        expect.any(Object),
      );
    });

    it('does not resolve while a signal is still firing', async () => {
      mockIncidentsRepo.find.mockResolvedValue([
        { id: 'inc-active', projectId: 'proj-1', releaseId: 'rel-1', state: IncidentState.SUSPECT_FOUND },
      ]);
      useTelemetry({ crashes: 3 });
      mockIncidentsRepo.findOne.mockResolvedValue({ id: 'inc-active', releaseId: 'rel-1', detectedAt: new Date() });
      await service.runDetectionCheck('rel-1', 3);
      expect(mockNotificationsQueue.add).not.toHaveBeenCalledWith(
        NOTIFICATION_JOB_INCIDENT_RESOLVED,
        expect.anything(),
        expect.anything(),
      );
    });
  });

  describe('telemetry scope', () => {
    const NOW = new Date('2026-01-01T15:00:00Z');
    const unconfigured = { ...fakeProject, lokiLabels: null, prometheusJob: null };
    const expectNoQueries = () => {
      expect(mockLokiClient.queryRange).not.toHaveBeenCalled();
      expect(mockLokiClient.queryMetricRange).not.toHaveBeenCalled();
      expect(mockPrometheusClient.queryRange).not.toHaveBeenCalled();
      expect(mockPrometheusClient.queryScalar).not.toHaveBeenCalled();
    };

    it('skips a release check for a project with neither field set: no query, no incident', async () => {
      mockReleasesRepo.findOne.mockResolvedValue({ ...fakeRelease, project: unconfigured });
      const runSpy = jest.spyOn(orchestrator, 'run');

      const r = await service.runDetectionCheck('rel-1', 3);

      expect(r).toMatchObject({ status: 'SKIPPED', incidentCreated: false, skipReason: 'NOT_CONFIGURED' });
      expect(runSpy).not.toHaveBeenCalled();
      expectNoQueries();
      expect(mockIncidentsRepo.save).not.toHaveBeenCalled();
      expect(mockIncidentsRepo.create).not.toHaveBeenCalled();
      const saved = mockChecksRepo.save.mock.calls.at(-1)[0];
      expect(saved).toMatchObject({ status: 'SKIPPED', incidentCreated: false, incidentId: null });
      expect(saved.summary).toEqual({
        skipReason: 'NOT_CONFIGURED',
        missing: ['prometheusJob', 'lokiLabels'],
      });
    });

    it('skips when only the Loki labels are missing: the job alone never scopes a query', async () => {
      mockReleasesRepo.findOne.mockResolvedValue({
        ...fakeRelease,
        project: { ...fakeProject, lokiLabels: null },
      });

      const r = await service.runDetectionCheck('rel-1', 3);

      expect(r).toMatchObject({ status: 'SKIPPED', skipReason: 'NOT_CONFIGURED' });
      expectNoQueries();
      expect(mockChecksRepo.save.mock.calls.at(-1)[0].summary).toEqual({
        skipReason: 'NOT_CONFIGURED',
        missing: ['lokiLabels'],
      });
    });

    it('skips with INVALID_CONFIGURATION when a stored job cannot be used in a query', async () => {
      mockReleasesRepo.findOne.mockResolvedValue({
        ...fakeRelease,
        project: { ...fakeProject, prometheusJob: 'x"} or vector(1) #' },
      });

      const r = await service.runDetectionCheck('rel-1', 3);

      expect(r).toMatchObject({ status: 'SKIPPED', skipReason: 'INVALID_CONFIGURATION' });
      expectNoQueries();
      expect(mockIncidentsRepo.save).not.toHaveBeenCalled();
    });

    it('skips a monitor tick for an unconfigured project and creates no incident', async () => {
      configValues.DETECTOR_MONITOR_ENABLED = 'true';
      mockProjectsRepo.findOne.mockResolvedValue(unconfigured);
      const runSpy = jest.spyOn(orchestrator, 'run');

      const r = await service.runMonitorCheck('proj-1', false, NOW);

      expect(r).toMatchObject({ status: 'SKIPPED', incidentCreated: false, skipReason: 'NOT_CONFIGURED' });
      expect(runSpy).not.toHaveBeenCalled();
      expectNoQueries();
      expect(mockIncidentsRepo.save).not.toHaveBeenCalled();
      const saved = mockChecksRepo.save.mock.calls.at(-1)[0];
      expect(saved).toMatchObject({ status: 'SKIPPED', releaseId: 'rel-1', incidentCreated: false });
    });
  });

  describe('ongoing monitoring', () => {
    // three hours after the anchor release: well outside the correlation look-back
    const NOW = new Date('2026-01-01T15:00:00Z');
    const monitorOn = () => {
      configValues.DETECTOR_MONITOR_ENABLED = 'true';
    };
    const monitorTelemetry = (s: Partial<TelemetryScenario> = {}) =>
      useTelemetry({ postStartMs: NOW.getTime() - 15_000 - 15 * 60_000, ...s });

    it('registers the repeating sweep only when enabled', async () => {
      await service.scheduleMonitoring();
      expect(mockQueue.upsertJobScheduler).not.toHaveBeenCalled();
      monitorOn();
      await service.scheduleMonitoring();
      expect(mockQueue.upsertJobScheduler).toHaveBeenCalledWith(
        'monitor-sweep',
        { every: 5 * 60_000 },
        expect.objectContaining({ name: 'monitor-sweep' }),
      );
    });

    it('is skipped for projects that have monitoring disabled', async () => {
      const r = await service.runMonitorCheck('proj-1', false, NOW);
      expect(r.status).toBe('SKIPPED');
      expect(r.reason).toContain('disabled');
    });

    it('flags an incident with no release correlation', async () => {
      monitorOn();
      monitorTelemetry({ crashes: 3 });
      const result = await service.runMonitorCheck('proj-1', false, NOW);

      expect(result.incidentCreated).toBe(true);
      const created = mockIncidentsRepo.create.mock.calls[0][0];
      expect(created.evidence.releaseCorrelation.kind).toBe('NONE');
      expect(created.evidence.detection.mode).toBe('MONITOR');
      expect(created.title).toContain('no release correlation');
      expect(created.releaseId).toBe('rel-1'); // storage anchor only
    });

    it('marks a recent release as correlated', async () => {
      monitorOn();
      const recent = new Date(NOW.getTime() - 30 * 60_000);
      mockReleasesRepo.findOne.mockResolvedValue({ ...fakeRelease, statusOccurredAt: recent });
      monitorTelemetry({ crashes: 3 });
      await service.runMonitorCheck('proj-1', false, NOW);
      expect(mockIncidentsRepo.create.mock.calls[0][0].evidence.releaseCorrelation.kind).toBe('RECENT_RELEASE');
    });

    it('stores quiet ticks with near misses and evaluates each tick once', async () => {
      monitorOn();
      const rows = statefulChecks();
      monitorTelemetry({});
      const first = await service.runMonitorCheck('proj-1', false, NOW);
      expect(first.incidentCreated).toBe(false);
      const row = rows.get(`rel-1:${MONITOR_CHECK_WINDOW}`);
      expect(row.summary.lastTick).toBe(Math.floor(NOW.getTime() / (5 * 60_000)));
      expect(row.summary.history).toHaveLength(1);
      expect(row.summary.detection.decision.fired).toBe(false);

      const calls = mockLokiClient.queryMetricRange.mock.calls.length;
      const again = await service.runMonitorCheck('proj-1', false, new Date(NOW.getTime() + 60_000));
      expect(again.status).toBe('SKIPPED');
      expect(mockLokiClient.queryMetricRange.mock.calls.length).toBe(calls);

      const next = await service.runMonitorCheck('proj-1', false, new Date(NOW.getTime() + 5 * 60_000));
      expect(next.status).toBe('SUCCESS');
      expect(rows.get(`rel-1:${MONITOR_CHECK_WINDOW}`).summary.history).toHaveLength(2);
    });

    it('requires two consecutive ticks for a non-critical finding', async () => {
      monitorOn();
      statefulChecks();
      monitorTelemetry({ baseRequests: 600, postRequests: 600, base5xx: 1, post5xx: 14 });
      const t1 = await service.runMonitorCheck('proj-1', false, NOW);
      expect(t1.incidentCreated).toBe(false);
      // Five minutes later the 15-minute window still holds most of the first
      // window's evidence, so it cannot confirm it.
      const t2 = await service.runMonitorCheck('proj-1', false, new Date(NOW.getTime() + 5 * 60_000));
      expect(t2.incidentCreated).toBe(false);
      // A window that starts where the first one ended (15 minutes later) is
      // independent evidence and confirms. The telemetry double marks everything
      // from postStartMs on as post-deploy, so the boundary moves to this window's
      // start: its baseline stays clean and its own data carries the fault.
      monitorTelemetry({ baseRequests: 600, postRequests: 600, base5xx: 1, post5xx: 14, postStartMs: NOW.getTime() - 15_000 });
      const t3 = await service.runMonitorCheck('proj-1', false, new Date(NOW.getTime() + 15 * 60_000));
      expect(t3.incidentCreated).toBe(true);
      expect(mockIncidentsRepo.create.mock.calls[0][0].evidence.detection.decision.path).toBe('CONSECUTIVE_WINDOW');
    });

    it('does not duplicate an active incident of the same project', async () => {
      monitorOn();
      monitorTelemetry({ crashes: 3 });
      mockIncidentsRepo.findOne.mockResolvedValue({ id: 'old', releaseId: 'other', detectedAt: new Date(NOW.getTime() - 5 * 60_000) });
      const r = await service.runMonitorCheck('proj-1', false, NOW);
      expect(r.incidentCreated).toBe(false);
      expect(r.incidentId).toBe('old');
    });

    describe('one open incident per project', () => {
      const openRow = {
        id: 'open-1',
        projectId: 'proj-1',
        releaseId: 'rel-prev',
        state: IncidentState.DETECTED,
        detectedAt: new Date(),
        evidence: { firingSignals: ['errorLogs'] },
      };
      const notifiedKinds = () =>
        mockNotificationsQueue.add.mock.calls.map((call: any[]) => call[0]);
      const uniqueViolation = () =>
        new QueryFailedError('INSERT INTO "incident"', [], Object.assign(new Error('duplicate key'), { code: '23505' }));

      it('a different firing signal updates the open incident instead of creating another', async () => {
        useTelemetry({ crashes: 3, baseRequests: 100, postRequests: 100 });
        mockIncidentsRepo.findOne.mockResolvedValue(openRow);

        const result = await service.runDetectionCheck('rel-1', 3);

        expect(result.incidentCreated).toBe(false);
        expect(result.incidentId).toBe('open-1');
        expect(mockIncidentsRepo.create).not.toHaveBeenCalled();
        expect(notifiedKinds()).not.toContain(NOTIFICATION_JOB_INCIDENT_DETECTED);
      });

      it('a parallel check that inserted the open incident first: this check updates it and creates no duplicate', async () => {
        useTelemetry({ crashes: 3, baseRequests: 100, postRequests: 100 });
        // Planner reads see no open incident. The insert then hits the partial unique index.
        mockIncidentsRepo.findOne
          .mockResolvedValueOnce(null) // planner: open
          .mockResolvedValueOnce(null) // planner: last resolved
          .mockResolvedValue(openRow); // absorb: the incident the other check inserted
        mockIncidentsRepo.save.mockRejectedValueOnce(uniqueViolation());

        const result = await service.runDetectionCheck('rel-1', 3);

        expect(result.status).toBe('SUCCESS');
        expect(result.incidentCreated).toBe(false);
        expect(result.incidentId).toBe('open-1');
        expect(mockTimelineRepo.create).toHaveBeenCalledWith(
          expect.objectContaining({
            incidentId: 'open-1',
            reason: expect.stringContaining('updated instead of creating a duplicate'),
          }),
        );
        expect(notifiedKinds()).not.toContain(NOTIFICATION_JOB_INCIDENT_DETECTED);
      });

      it('rethrows a unique violation when no open incident can be found, because the conflict has another cause', async () => {
        useTelemetry({ crashes: 3, baseRequests: 100, postRequests: 100 });
        mockIncidentsRepo.findOne.mockResolvedValue(null);
        mockIncidentsRepo.save.mockRejectedValueOnce(uniqueViolation());

        await expect(service.runDetectionCheck('rel-1', 3)).rejects.toThrow('duplicate key');
      });
    });

    it('cannot anchor results without a release', async () => {
      monitorOn();
      mockReleasesRepo.findOne.mockResolvedValue(null);
      const r = await service.runMonitorCheck('proj-1', false, NOW);
      expect(r.status).toBe('SKIPPED');
    });

    it('sweeps configured projects and records unconfigured ones as skipped', async () => {
      monitorOn();
      const unconfigured = { ...fakeProject, id: 'proj-2', lokiLabels: null, prometheusJob: null };
      mockProjectsRepo.find.mockResolvedValue([fakeProject, unconfigured]);
      mockProjectsRepo.findOne.mockImplementation(async ({ where }: { where: { id: string } }) =>
        where.id === 'proj-2' ? unconfigured : fakeProject,
      );
      mockReleasesRepo.findOne.mockImplementation(
        async ({ where }: { where: { projectId?: string } }) =>
          where.projectId === 'proj-2' ? { ...fakeRelease, id: 'rel-2', projectId: 'proj-2' } : fakeRelease,
      );
      monitorTelemetry({});
      const runSpy = jest.spyOn(orchestrator, 'run');
      const r = await service.runMonitorSweep(NOW);
      expect(r).toEqual({ checked: 1, incidents: 0, errors: 0 });
      expect(mockProjectsRepo.findOne).toHaveBeenCalledTimes(2);
      expect(runSpy.mock.calls.map((call) => call[0].project.id)).not.toContain('proj-2');
      const skipped = mockChecksRepo.save.mock.calls
        .map((call: [{ releaseId: string }]) => call[0])
        .find((row: { releaseId: string }) => row.releaseId === 'rel-2');
      expect(skipped).toMatchObject({ status: 'SKIPPED', incidentCreated: false });
      expect(skipped.summary).toMatchObject({ skipReason: 'NOT_CONFIGURED' });
    });
  });

  describe('listChecksForProject', () => {
    it('returns stored checks (including ones that did not fire) for the project releases', async () => {
      mockChecksRepo.find.mockResolvedValue([{ id: 'c1' }]);
      const checks = await service.listChecksForProject('proj-1', 'user-1', 10);
      expect(mockProjectsService.findOne).toHaveBeenCalledWith('proj-1', 'user-1');
      expect(checks).toEqual([{ id: 'c1' }]);
      expect(mockChecksRepo.find).toHaveBeenCalledWith(
        expect.objectContaining({ take: 10, order: { createdAt: 'DESC' } }),
      );
    });

    it('is empty when the project has no releases', async () => {
      mockReleasesRepo.find.mockResolvedValue([]);
      await expect(service.listChecksForProject('proj-1', 'user-1')).resolves.toEqual([]);
    });
  });

  describe('findOne', () => {
    it('hides incidents of other owners', async () => {
      mockIncidentsRepo.findOne.mockResolvedValue({ id: 'i', projectId: 'proj-other', project: { ownerId: 'someone-else' } });
      mockProjectsService.findOne.mockRejectedValueOnce(new NotFoundException('Project not found'));
      await expect(service.findOne('i', 'user-1')).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
