import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { getQueueToken } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import { Commit } from '../github/entities/commit.entity';
import { Release } from '../github/entities/release.entity';
import { Project } from '../projects/entities/project.entity';
import { ProjectsService } from '../projects/projects.service';
import { ErrorGroupingService } from './analyzer/error-grouping.service';
import { StatisticalDetectorService } from './analyzer/statistical-detector.service';
import { NaiveSuspectRankingService } from './analyzer/suspect-ranking.service';
import { IncidentCheck } from './entities/incident-check.entity';
import { IncidentTimelineEvent } from './entities/incident-timeline-event.entity';
import { Incident } from './entities/incident.entity';
import { IncidentState } from './enums/incident-state.enum';
import { INCIDENT_DETECTION_QUEUE } from './incidents.constants';
import {
  NOTIFICATIONS_QUEUE,
  NOTIFICATION_JOB_INCIDENT_DETECTED,
  NOTIFICATION_JOB_INCIDENT_RESOLVED,
} from '../notifications/notifications.constants';
import { IncidentsService } from './incidents.service';
import { LokiClientService } from './telemetry/loki-client.service';
import { PrometheusClientService } from './telemetry/prometheus-client.service';

describe('IncidentsService', () => {
  let service: IncidentsService;
  let mockIncidentsRepo: any;
  let mockTimelineRepo: any;
  let mockChecksRepo: any;
  let mockReleasesRepo: any;
  let mockCommitsRepo: any;
  let mockQueue: any;
  let mockNotificationsQueue: any;
  let mockLokiClient: any;
  let mockPrometheusClient: any;
  let mockProjectsService: any;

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
    previousReleaseId: null,
    previousRelease: null,
    hasMigration: false,
    description: null,
    createdAt: new Date('2026-01-01T12:00:00Z'),
    updatedAt: new Date('2026-01-01T12:00:00Z'),
  };

  beforeEach(async () => {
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
      create: jest.fn((d) => ({ ...d, id: 'check-1' })),
      save: jest.fn((e) => Promise.resolve({ ...e, id: 'check-1' })),
    };

    mockReleasesRepo = {
      findOne: jest.fn().mockResolvedValue(fakeRelease),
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
    };

    mockLokiClient = {
      buildLogQuery: jest.fn().mockReturnValue('{app="nest-demo"}'),
      queryRange: jest.fn().mockResolvedValue([]),
    };

    mockPrometheusClient = {
      build5xxRateQuery: jest.fn().mockReturnValue('sum(rate(5xx))'),
      buildTotalIncreaseQuery: jest.fn().mockReturnValue('sum(increase(total))'),
      queryScalar: jest.fn().mockResolvedValue(0),
    };

    mockProjectsService = {
      findOne: jest.fn().mockResolvedValue(fakeProject),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IncidentsService,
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
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => {
              if (key === 'DETECTOR_MIN_TRAFFIC') return 5;
              if (key === 'DETECTOR_MIN_ABSOLUTE_INCREASE') return 3;
              if (key === 'DETECTOR_RATE_RATIO_THRESHOLD') return 2.0;
              return undefined;
            }),
          },
        },
      ],
    }).compile();

    service = module.get(IncidentsService);
  });

  describe('scheduleChecks', () => {
    it('enqueues initial and longer delayed jobs with deduplication IDs', async () => {
      await service.scheduleChecks(fakeRelease);

      expect(mockQueue.add).toHaveBeenCalledTimes(2);
      expect(mockQueue.add).toHaveBeenCalledWith(
        'check-release',
        { releaseId: fakeRelease.id, windowMinutes: 3 },
        expect.objectContaining({ jobId: `${fakeRelease.id}:window:3` }),
      );
      expect(mockQueue.add).toHaveBeenCalledWith(
        'check-release',
        { releaseId: fakeRelease.id, windowMinutes: 10 },
        expect.objectContaining({ jobId: `${fakeRelease.id}:window:10` }),
      );
    });
  });

  describe('runDetectionCheck', () => {
    it('creates no incident when error rate is flat', async () => {
      // 0 baseline logs, 0 post-deploy logs, 0 5xx rate, 100 traffic
      mockLokiClient.queryRange.mockResolvedValue([]);
      mockPrometheusClient.queryScalar
        .mockResolvedValueOnce(0) // baseline rate
        .mockResolvedValueOnce(0) // postDeploy rate
        .mockResolvedValueOnce(100); // traffic

      const result = await service.runDetectionCheck('rel-1', 3);

      expect(result.status).toBe('SUCCESS');
      expect(result.incidentCreated).toBe(false);
      expect(mockIncidentsRepo.save).not.toHaveBeenCalled();
    });

    it('creates an incident with suspect and timeline events when errors spike', async () => {
      // Post-deploy has 15 errors, baseline has 0
      const postDeployLogs = Array.from({ length: 15 }, (_, i) => ({
        timestamp: `${Date.now() + i}`,
        line: JSON.stringify({
          level: 'error',
          message: "Cannot read properties of null (reading 'notes')",
          stack:
            "TypeError: Cannot read properties of null\n    at OrdersController.findOne (orders.controller.ts:32:15)",
        }),
        stream: { app: 'nest-demo' },
      }));

      mockLokiClient.queryRange
        .mockResolvedValueOnce([]) // baseline logs
        .mockResolvedValueOnce(postDeployLogs); // post-deploy logs

      mockPrometheusClient.queryScalar
        .mockResolvedValueOnce(0) // baseline 5xx
        .mockResolvedValueOnce(0.5) // postDeploy 5xx
        .mockResolvedValueOnce(100); // traffic

      const result = await service.runDetectionCheck('rel-1', 3);

      expect(result.status).toBe('SUCCESS');
      expect(result.incidentCreated).toBe(true);
      expect(result.incidentId).toBe('inc-1');
      expect(mockIncidentsRepo.save).toHaveBeenCalled();
      expect(mockTimelineRepo.save).toHaveBeenCalled();
      expect(mockNotificationsQueue.add).toHaveBeenCalledWith(
        NOTIFICATION_JOB_INCIDENT_DETECTED,
        { incidentId: 'inc-1' },
        expect.any(Object),
      );
    });

    it('still creates incident when notification queue fails', async () => {
      mockNotificationsQueue.add.mockRejectedValueOnce(
        new Error('Redis connection lost'),
      );

      const postDeployLogs = Array.from({ length: 12 }, (_, i) => ({
        timestamp: `2026-01-01T12:01:0${i % 9}Z`,
        line: `ERROR TypeError: cannot read property 'id' of undefined\n    at AuthService.login (src/auth/auth.service.ts:${i + 1}:5)`,
      }));

      mockLokiClient.queryRange
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce(postDeployLogs);

      mockPrometheusClient.queryScalar
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(0.5)
        .mockResolvedValueOnce(100);

      const result = await service.runDetectionCheck('rel-1', 3);

      expect(result.status).toBe('SUCCESS');
      expect(result.incidentCreated).toBe(true);
      expect(result.incidentId).toBe('inc-1');
    });

    it('records check as ERROR and creates no incident when telemetry fails', async () => {
      mockLokiClient.queryRange.mockRejectedValue(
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
      mockLokiClient.queryRange.mockResolvedValue([]);
      mockPrometheusClient.queryScalar
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(0)
        .mockResolvedValueOnce(100);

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
  });
});
