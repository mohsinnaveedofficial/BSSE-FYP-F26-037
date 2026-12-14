import { getQueueToken } from '@nestjs/bullmq';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Remediation } from '../remediations/entities/remediation.entity';
import { IncidentTimelineEvent } from '../incidents/entities/incident-timeline-event.entity';
import { Incident } from '../incidents/entities/incident.entity';
import { IncidentSeverity } from '../incidents/enums/incident-severity.enum';
import { IncidentState } from '../incidents/enums/incident-state.enum';
import { ProjectsService } from '../projects/projects.service';
import { User } from '../users/entities/user.entity';
import { NotificationChannel } from './channels/notification-channel.interface';
import { NotificationDelivery } from './entities/notification-delivery.entity';
import { NotificationSettings } from './entities/notification-settings.entity';
import { TelegramLinkCode } from './entities/telegram-link-code.entity';
import {
  NotificationChannelType,
  NotificationDeliveryStatus,
  NotificationType,
} from './enums/notification.enums';
import {
  NOTIFICATIONS_QUEUE,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_JOB_DELIVER,
} from './notifications.constants';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  let service: NotificationsService;
  let mockSettingsRepo: any;
  let mockDeliveriesRepo: any;
  let mockLinkCodesRepo: any;
  let mockIncidentsRepo: any;
  let mockTimelineRepo: any;
  let mockRemediationsRepo: any;
  let mockQueue: any;
  let mockTelegramChannel: jest.Mocked<NotificationChannel>;
  let mockEmailChannel: jest.Mocked<NotificationChannel>;
  let mockProjectsService: any;

  const ownerUser = {
    id: 'user-1',
    email: 'owner@example.com',
  } as User;

  const fakeProject = {
    id: 'proj-1',
    name: 'OpsIntel Demo',
    ownerId: 'user-1',
    owner: ownerUser,
  };

  const fakeIncident: Incident = {
    id: 'inc-1',
    projectId: 'proj-1',
    project: fakeProject as any,
    releaseId: 'rel-1',
    release: {
      id: 'rel-1',
      sha: '1234567890abcdef',
      environment: 'production',
    } as any,
    title: 'High 5xx rate',
    state: IncidentState.SUSPECT_FOUND,
    severity: IncidentSeverity.HIGH,
    fingerprints: ['fp-1'],
    errorGroups: [
      {
        fingerprint: 'fp-1',
        count: 15,
        message: 'Database connection timeout',
        topFrame: { file: 'src/db.ts', function: 'connect', line: 42 },
        sampleStackTrace: 'Error: timeout\n at connect (src/db.ts:42:5)',
        isNew: true,
      },
    ],
    suspects: [
      {
        sha: 'deadbeef1234',
        message: 'chore: tweak pool size',
        author: 'Bob',
        score: 0.9,
        reason: 'Touched db.ts',
        matchedFiles: ['src/db.ts'],
      },
    ],
    evidence: {
      signals: {
        errorLogs: { baselineCount: 1, postDeployCount: 15, ratio: 15 },
        metrics5xx: {
          baselineRate: 0.01,
          postDeployRate: 0.15,
          totalTraffic: 200,
        },
      },
      windows: {
        baseline: { start: '2026-01-01T00:00:00Z', end: '2026-01-01T00:15:00Z' },
        postDeploy: { start: '2026-01-01T00:15:00Z', end: '2026-01-01T00:18:00Z' },
      },
      queries: {},
      reason: 'Spike',
    },
    detectedAt: new Date('2026-01-01T00:18:00Z'),
    resolvedAt: null,
    timeline: [],
    createdAt: new Date('2026-01-01T00:18:00Z'),
    updatedAt: new Date('2026-01-01T00:18:00Z'),
  };

  beforeEach(async () => {
    mockSettingsRepo = {
      findOne: jest.fn().mockResolvedValue({
        id: 'set-1',
        projectId: 'proj-1',
        telegramEnabled: true,
        telegramChatId: '987654321',
        emailEnabled: true,
        extraEmailRecipients: ['oncall@example.com'],
        cooldownMinutes: 15,
        minSeverity: IncidentSeverity.LOW,
      }),
      create: jest.fn((d) => ({ ...d, id: 'set-1' })),
      save: jest.fn((e) => Promise.resolve(e)),
    };

    mockDeliveriesRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      create: jest.fn((d) => ({ ...d, id: `del-${Math.random()}` })),
      save: jest.fn((e) =>
        Promise.resolve({ ...e, id: e.id ?? 'del-1' }),
      ),
    };

    mockLinkCodesRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((d) => ({ ...d, id: 'link-1' })),
      save: jest.fn((e) => Promise.resolve(e)),
    };

    mockIncidentsRepo = {
      findOne: jest.fn().mockResolvedValue({ ...fakeIncident }),
      save: jest.fn((e) => Promise.resolve(e)),
    };

    mockRemediationsRepo = { findOne: jest.fn().mockResolvedValue(null) };
    mockTimelineRepo = {
      create: jest.fn((d) => ({ ...d, id: 'tl-1' })),
      save: jest.fn((e) => Promise.resolve(e)),
    };

    mockQueue = {
      add: jest.fn().mockResolvedValue({ id: 'job-1' }),
    };

    mockTelegramChannel = {
      channel: NotificationChannelType.TELEGRAM,
      send: jest.fn().mockResolvedValue(undefined),
    };

    mockEmailChannel = {
      channel: NotificationChannelType.EMAIL,
      send: jest.fn().mockResolvedValue(undefined),
    };

    mockProjectsService = {
      findOne: jest.fn().mockImplementation(async (projectId: string, userId: string) => {
        if (projectId === 'proj-1' && userId === 'user-1') {
          return fakeProject;
        }
        throw new NotFoundException('Project not found');
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: getRepositoryToken(NotificationSettings), useValue: mockSettingsRepo },
        { provide: getRepositoryToken(NotificationDelivery), useValue: mockDeliveriesRepo },
        { provide: getRepositoryToken(TelegramLinkCode), useValue: mockLinkCodesRepo },
        { provide: getRepositoryToken(Incident), useValue: mockIncidentsRepo },
        { provide: getRepositoryToken(IncidentTimelineEvent), useValue: mockTimelineRepo },
        { provide: getRepositoryToken(Remediation), useValue: mockRemediationsRepo },
        { provide: getQueueToken(NOTIFICATIONS_QUEUE), useValue: mockQueue },
        {
          provide: NOTIFICATION_CHANNELS,
          useValue: [mockTelegramChannel, mockEmailChannel],
        },
        { provide: ProjectsService, useValue: mockProjectsService },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string) => {
              if (key === 'FRONTEND_URL') return 'https://app.opsintel.io';
              if (key === 'TELEGRAM_BOT_USERNAME') return 'opsintel_bot';
              return undefined;
            }),
          },
        },
      ],
    }).compile();

    service = module.get(NotificationsService);
  });

  describe('remediation alerts', () => {
    const remediation = {
      id: 'rem-1',
      projectId: 'proj-1',
      type: 'ROLLBACK',
      status: 'PENDING',
      decidedBy: null,
      failureReason: null,
      safetyBlocks: [],
      confidence: 0.8,
      incident: { id: 'inc-1', title: 'Checkout errors' },
      project: { name: 'checkout-api', githubRepoFullName: 'acme/checkout-api', owner: { email: 'owner@example.test' } },
      targetRelease: { sha: 'abc1234def', environment: 'production' },
      rollbackToRelease: { sha: 'good5678' },
    };

    it('APPROVAL_NEEDED is sent once per recipient; a repeat delivers nothing new (idempotent)', async () => {
      mockRemediationsRepo.findOne.mockResolvedValue(remediation);
      // First run: no delivery rows yet. Second run: every recipient already has one.
      mockDeliveriesRepo.findOne.mockResolvedValue(null);

      await service.handleApprovalNeeded('rem-1');
      const firstCount = mockQueue.add.mock.calls.length;
      mockDeliveriesRepo.findOne.mockResolvedValue({ id: 'existing' });
      await service.handleApprovalNeeded('rem-1');

      expect(firstCount).toBeGreaterThan(0);
      expect(mockQueue.add.mock.calls.length).toBe(firstCount);
      const saved = mockDeliveriesRepo.save.mock.calls[0][0];
      expect(saved).toMatchObject({ type: 'APPROVAL_NEEDED', remediationId: 'rem-1', incidentId: null });
    });

    it('REMEDIATION_RESULT is skipped while the remediation is still pending', async () => {
      mockRemediationsRepo.findOne.mockResolvedValue(remediation);
      await service.handleRemediationResult('rem-1');
      expect(mockDeliveriesRepo.save).not.toHaveBeenCalled();
    });

    it('REMEDIATION_RESULT is sent for a refused remediation', async () => {
      mockRemediationsRepo.findOne.mockResolvedValue({
        ...remediation,
        status: 'REFUSED',
        safetyBlocks: [{ code: 'NEWER_RELEASE_EXISTS', message: 'A newer successful release exists in this environment.', at: '' }],
      });
      await service.handleRemediationResult('rem-1');
      expect(mockDeliveriesRepo.save.mock.calls[0][0]).toMatchObject({
        type: 'REMEDIATION_RESULT',
        remediationId: 'rem-1',
      });
    });
  });
  describe('settings isolation between users', () => {
    it('returns settings for project owner and throws 404 for other users', async () => {
      const settings = await service.getSettings('proj-1', 'user-1');
      expect(settings.projectId).toBe('proj-1');

      await expect(service.getSettings('proj-1', 'other-user')).rejects.toThrow(
        NotFoundException,
      );
      await expect(
        service.updateSettings('proj-1', 'other-user', { emailEnabled: false }),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.listDeliveries('proj-1', 'other-user', {}),
      ).rejects.toThrow(NotFoundException);
      await expect(
        service.createTelegramLinkCode('proj-1', 'other-user'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('Telegram linking flow', () => {
    it('generates a link code, links once, and rejects reuse or expired codes', async () => {
      const created = await service.createTelegramLinkCode('proj-1', 'user-1');
      expect(created.code).toHaveLength(12);
      expect(created.deepLink).toBe(
        `https://t.me/opsintel_bot?start=${created.code}`,
      );

      const savedRecord: TelegramLinkCode = {
        id: 'link-1',
        projectId: 'proj-1',
        userId: 'user-1',
        code: created.code,
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: null,
        createdAt: new Date(),
      } as TelegramLinkCode;

      mockLinkCodesRepo.findOne.mockResolvedValue(savedRecord);

      // First use succeeds
      const firstResult = await service.handleTelegramUpdate({
        message: { text: `/start ${created.code}`, chat: { id: 555666 } },
      });
      expect(firstResult).toEqual({ linked: true, projectId: 'proj-1' });
      expect(savedRecord.usedAt).toBeInstanceOf(Date);
      expect(mockSettingsRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          telegramChatId: '555666',
          telegramEnabled: true,
        }),
      );

      // Second use (reuse) fails
      const secondResult = await service.handleTelegramUpdate({
        message: { text: `/start ${created.code}`, chat: { id: 555666 } },
      });
      expect(secondResult).toEqual({
        linked: false,
        reason: 'Link code already used',
      });

      // Expired code fails
      mockLinkCodesRepo.findOne.mockResolvedValue({
        ...savedRecord,
        usedAt: null,
        expiresAt: new Date(Date.now() - 1000),
      });
      const expiredResult = await service.handleTelegramUpdate({
        message: { text: `/start ${created.code}`, chat: { id: 555666 } },
      });
      expect(expiredResult).toEqual({
        linked: false,
        reason: 'Link code expired',
      });
    });
  });

  describe('idempotency & duplicate prevention', () => {
    it('does not enqueue duplicate deliveries for the same incident, type, channel, and recipient', async () => {
      // Simulate first call creates 3 deliveries (1 telegram + 2 emails)
      await service.handleIncidentDetected('inc-1');
      expect(mockQueue.add).toHaveBeenCalledTimes(3);
      expect(mockQueue.add).toHaveBeenCalledWith(
        NOTIFICATION_JOB_DELIVER,
        expect.objectContaining({ channel: NotificationChannelType.TELEGRAM }),
        expect.objectContaining({
          attempts: 5,
          backoff: { type: 'exponential', delay: 2000 },
        }),
      );

      // Simulate existing delivery found on second run
      mockQueue.add.mockClear();
      mockDeliveriesRepo.findOne.mockResolvedValue({
        id: 'existing-del',
        status: NotificationDeliveryStatus.SENT,
      });

      await service.handleIncidentDetected('inc-1');
      expect(mockQueue.add).not.toHaveBeenCalled();
    });

    it('skips delivery in deliverNotification if already SENT', async () => {
      mockDeliveriesRepo.findOne.mockResolvedValue({
        id: 'del-1',
        status: NotificationDeliveryStatus.SENT,
        attempts: 1,
      });

      await service.deliverNotification({
        deliveryId: 'del-1',
        channel: NotificationChannelType.TELEGRAM,
        rawRecipient: '987654321',
        payload: {
          subject: 's',
          text: 't',
          html: 'h',
          telegramHtml: 'th',
        },
      });

      expect(mockTelegramChannel.send).not.toHaveBeenCalled();
    });
  });

  describe('noise control (cooldown & minimum severity)', () => {
    it('respects per-project cooldown for the same fingerprint', async () => {
      // Simulate a recent SENT delivery for the same fingerprint on another incident
      mockDeliveriesRepo.findOne.mockResolvedValueOnce({
        id: 'del-prev',
        incidentId: 'inc-old',
        fingerprint: 'fp-1',
        status: NotificationDeliveryStatus.SENT,
        sentAt: new Date(),
      });

      await service.handleIncidentDetected('inc-1');
      expect(mockQueue.add).not.toHaveBeenCalled();
    });

    it('respects minimum severity threshold', async () => {
      mockSettingsRepo.findOne.mockResolvedValue({
        id: 'set-1',
        projectId: 'proj-1',
        telegramEnabled: true,
        telegramChatId: '987654321',
        emailEnabled: true,
        extraEmailRecipients: [],
        cooldownMinutes: 15,
        minSeverity: IncidentSeverity.CRITICAL,
      });

      await service.handleIncidentDetected('inc-1'); // incident is HIGH < CRITICAL
      expect(mockQueue.add).not.toHaveBeenCalled();
    });
  });

  describe('retries and failure logging', () => {
    it('logs FAILED and rethrows on channel error, then marks SENT on retry', async () => {
      const deliveryRecord: Partial<NotificationDelivery> = {
        id: 'del-retry-1',
        projectId: 'proj-1',
        incidentId: 'inc-1',
        channel: NotificationChannelType.TELEGRAM,
        recipient: 'tg:***4321',
        type: NotificationType.INCIDENT_DETECTED,
        status: NotificationDeliveryStatus.PENDING,
        attempts: 0,
        error: null,
        sentAt: null,
      };
      mockDeliveriesRepo.findOne.mockResolvedValue(deliveryRecord);

      // Attempt 1 fails (Telegram outage)
      mockTelegramChannel.send.mockRejectedValueOnce(
        new Error('Telegram API returned HTTP 502'),
      );

      await expect(
        service.deliverNotification({
          deliveryId: 'del-retry-1',
          channel: NotificationChannelType.TELEGRAM,
          rawRecipient: '987654321',
          payload: {
            subject: 's',
            text: 't',
            html: 'h',
            telegramHtml: 'th',
          },
        }),
      ).rejects.toThrow(/502/);

      expect(deliveryRecord.status).toBe(NotificationDeliveryStatus.FAILED);
      expect(deliveryRecord.attempts).toBe(1);
      expect(deliveryRecord.error).toContain('502');

      // Attempt 2 succeeds
      mockTelegramChannel.send.mockResolvedValueOnce(undefined);
      await service.deliverNotification({
        deliveryId: 'del-retry-1',
        channel: NotificationChannelType.TELEGRAM,
        rawRecipient: '987654321',
        payload: {
          subject: 's',
          text: 't',
          html: 'h',
          telegramHtml: 'th',
        },
      });

      expect(deliveryRecord.status).toBe(NotificationDeliveryStatus.SENT);
      expect(deliveryRecord.attempts).toBe(2);
      expect(deliveryRecord.error).toBeNull();
      expect(deliveryRecord.sentAt).toBeInstanceOf(Date);
      expect(mockIncidentsRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ state: IncidentState.NOTIFIED }),
      );
    });
  });

  describe('resolved notifications & test notifications', () => {
    it('enqueues resolved message on incident resolution', async () => {
      const resolvedIncident = {
        ...fakeIncident,
        state: IncidentState.RESOLVED,
        resolvedAt: new Date('2026-01-01T00:30:00Z'),
      };
      mockIncidentsRepo.findOne.mockResolvedValue(resolvedIncident);

      await service.handleIncidentResolved('inc-1');

      expect(mockQueue.add).toHaveBeenCalledTimes(3);
      expect(mockQueue.add).toHaveBeenCalledWith(
        NOTIFICATION_JOB_DELIVER,
        expect.objectContaining({
          payload: expect.objectContaining({
            subject: expect.stringContaining('[RESOLVED]'),
          }),
        }),
        expect.any(Object),
      );
    });

    it('throws BadRequestException when testing Telegram without chatId', async () => {
      mockSettingsRepo.findOne.mockResolvedValue({
        id: 'set-1',
        projectId: 'proj-1',
        telegramEnabled: false,
        telegramChatId: null,
        emailEnabled: true,
        extraEmailRecipients: [],
        cooldownMinutes: 15,
        minSeverity: IncidentSeverity.LOW,
      });

      await expect(
        service.sendTestNotification(
          'proj-1',
          ownerUser,
          NotificationChannelType.TELEGRAM,
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
