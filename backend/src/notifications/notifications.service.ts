import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { randomBytes } from 'crypto';
import { MoreThan, QueryFailedError, Repository } from 'typeorm';
import { IncidentTimelineEvent } from '../incidents/entities/incident-timeline-event.entity';
import { Incident } from '../incidents/entities/incident.entity';
import { IncidentSeverity } from '../incidents/enums/incident-severity.enum';
import { IncidentState } from '../incidents/enums/incident-state.enum';
import { ProjectsService } from '../projects/projects.service';
import { Remediation } from '../remediations/entities/remediation.entity';
import { RemediationStatus, RemediationType } from '../remediations/enums/remediation.enums';
import { User } from '../users/entities/user.entity';
import {
  NotificationChannel,
} from './channels/notification-channel.interface';
import { ListNotificationsQueryDto } from './dto/list-notifications-query.dto';
import { UpdateNotificationSettingsDto } from './dto/update-notification-settings.dto';
import { NotificationDelivery } from './entities/notification-delivery.entity';
import { NotificationSettings } from './entities/notification-settings.entity';
import { TelegramLinkCode } from './entities/telegram-link-code.entity';
import {
  NotificationChannelType,
  NotificationDeliveryStatus,
  NotificationType,
} from './enums/notification.enums';
import {
  FormattedNotificationMessages,
  buildIncidentDetectedMessage,
  buildIncidentResolvedMessage,
  buildTestNotificationMessage,
  maskRecipient,
} from './formatters/notification-formatter';
import {
  buildApprovalNeededMessage,
  buildRemediationResultMessage,
  RemediationMessageSource,
} from './formatters/remediation-formatter';
import {
  DEFAULT_COOLDOWN_MINUTES,
  NOTIFICATIONS_QUEUE,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_JOB_DELIVER,
  TELEGRAM_LINK_CODE_TTL_MS,
} from './notifications.constants';

// Keep in sync with notifications.constants.ts (the job names are the public contract).

export interface DeliverNotificationJobData {
  deliveryId: string;
  channel: NotificationChannelType;
  rawRecipient: string;
  payload: FormattedNotificationMessages;
}

export interface TelegramUpdatePayload {
  update_id?: number;
  message?: {
    text?: string;
    chat?: {
      id: number | string;
    };
  };
}

const SEVERITY_RANK: Record<IncidentSeverity, number> = {
  [IncidentSeverity.LOW]: 1,
  [IncidentSeverity.MEDIUM]: 2,
  [IncidentSeverity.HIGH]: 3,
  [IncidentSeverity.CRITICAL]: 4,
};

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly channelMap: Map<NotificationChannelType, NotificationChannel>;

  constructor(
    @InjectRepository(NotificationSettings)
    private readonly settingsRepository: Repository<NotificationSettings>,
    @InjectRepository(NotificationDelivery)
    private readonly deliveriesRepository: Repository<NotificationDelivery>,
    @InjectRepository(TelegramLinkCode)
    private readonly linkCodesRepository: Repository<TelegramLinkCode>,
    @InjectRepository(Incident)
    private readonly incidentsRepository: Repository<Incident>,
    @InjectRepository(IncidentTimelineEvent)
    private readonly timelineRepository: Repository<IncidentTimelineEvent>,
    @InjectRepository(Remediation)
    private readonly remediationsRepository: Repository<Remediation>,
    @InjectQueue(NOTIFICATIONS_QUEUE)
    private readonly notificationsQueue: Queue,
    @Inject(NOTIFICATION_CHANNELS)
    channels: NotificationChannel[],
    private readonly projectsService: ProjectsService,
    private readonly configService: ConfigService,
  ) {
    this.channelMap = new Map(channels.map((ch) => [ch.channel, ch]));
  }

  async getSettings(
    projectId: string,
    userId: string,
  ): Promise<NotificationSettings> {
    await this.projectsService.findOne(projectId, userId);
    return this.getOrCreateSettings(projectId);
  }

  async updateSettings(
    projectId: string,
    userId: string,
    dto: UpdateNotificationSettingsDto,
  ): Promise<NotificationSettings> {
    await this.projectsService.findOne(projectId, userId);
    const settings = await this.getOrCreateSettings(projectId);

    if (dto.telegramEnabled !== undefined) {
      settings.telegramEnabled = dto.telegramEnabled;
    }
    if (dto.telegramChatId !== undefined) {
      settings.telegramChatId = dto.telegramChatId;
    }
    if (dto.emailEnabled !== undefined) {
      settings.emailEnabled = dto.emailEnabled;
    }
    if (dto.extraEmailRecipients !== undefined) {
      const normalized = Array.from(
        new Set(
          dto.extraEmailRecipients
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean),
        ),
      );
      settings.extraEmailRecipients = normalized;
    }
    if (dto.cooldownMinutes !== undefined) {
      settings.cooldownMinutes = dto.cooldownMinutes;
    }
    if (dto.minSeverity !== undefined) {
      settings.minSeverity = dto.minSeverity;
    }

    return this.settingsRepository.save(settings);
  }

  async createTelegramLinkCode(
    projectId: string,
    userId: string,
  ): Promise<{
    code: string;
    expiresAt: Date;
    botUsername: string | null;
    deepLink: string | null;
  }> {
    await this.projectsService.findOne(projectId, userId);

    const code = randomBytes(6).toString('hex');
    const expiresAt = new Date(Date.now() + TELEGRAM_LINK_CODE_TTL_MS);

    const record = this.linkCodesRepository.create({
      projectId,
      userId,
      code,
      expiresAt,
      usedAt: null,
    });
    await this.linkCodesRepository.save(record);

    const botUsername =
      this.configService.get<string>('TELEGRAM_BOT_USERNAME') || null;
    const deepLink = botUsername
      ? `https://t.me/${botUsername}?start=${code}`
      : null;

    return { code, expiresAt, botUsername, deepLink };
  }

  async handleTelegramUpdate(
    update: TelegramUpdatePayload,
  ): Promise<{ linked: boolean; projectId?: string; reason?: string }> {
    const text = update?.message?.text?.trim();
    const chatId = update?.message?.chat?.id;

    if (!text || chatId === undefined || chatId === null) {
      return { linked: false, reason: 'No message text or chat ID' };
    }

    const match = text.match(/^\/start(?:@\S+)?\s+([a-zA-Z0-9_-]+)$/i);
    if (!match) {
      return { linked: false, reason: 'Not a /start link command' };
    }

    const code = match[1];
    const record = await this.linkCodesRepository.findOne({ where: { code } });

    if (!record) {
      return { linked: false, reason: 'Invalid link code' };
    }
    if (record.usedAt !== null) {
      return { linked: false, reason: 'Link code already used' };
    }
    if (record.expiresAt.getTime() <= Date.now()) {
      return { linked: false, reason: 'Link code expired' };
    }

    record.usedAt = new Date();
    await this.linkCodesRepository.save(record);

    const settings = await this.getOrCreateSettings(record.projectId);
    settings.telegramChatId = String(chatId);
    settings.telegramEnabled = true;
    await this.settingsRepository.save(settings);

    // Best-effort confirmation message to Telegram chat
    const telegramChannel = this.channelMap.get(
      NotificationChannelType.TELEGRAM,
    );
    if (telegramChannel) {
      try {
        await telegramChannel.send({
          recipient: String(chatId),
          subject: 'OpsIntel Linked',
          text: 'OpsIntel notifications are now linked to this chat.',
          html: 'OpsIntel notifications are now linked to this chat.',
          telegramHtml:
            '✅ <b>OpsIntel notifications linked!</b>\nYou will receive incident alerts in this chat.',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.warn(
          `Failed to send Telegram link confirmation to chat ${maskRecipient(NotificationChannelType.TELEGRAM, String(chatId))}: ${msg}`,
        );
      }
    }

    return { linked: true, projectId: record.projectId };
  }

  async sendTestNotification(
    projectId: string,
    user: User,
    channel: NotificationChannelType,
  ): Promise<NotificationDelivery[]> {
    const project = await this.projectsService.findOne(projectId, user.id);
    const settings = await this.getOrCreateSettings(projectId);

    const recipients: string[] = [];
    if (channel === NotificationChannelType.TELEGRAM) {
      if (!settings.telegramChatId) {
        throw new BadRequestException(
          'Telegram chat ID is not configured for this project',
        );
      }
      recipients.push(settings.telegramChatId);
    } else if (channel === NotificationChannelType.EMAIL) {
      const emails = new Set<string>();
      if (user.email) {
        emails.add(user.email.trim().toLowerCase());
      }
      for (const extra of settings.extraEmailRecipients ?? []) {
        if (extra.trim()) {
          emails.add(extra.trim().toLowerCase());
        }
      }
      if (emails.size === 0) {
        throw new BadRequestException('No email recipients configured');
      }
      recipients.push(...emails);
    }

    const payload = buildTestNotificationMessage(project.name, channel);
    const created: NotificationDelivery[] = [];

    for (const rawRecipient of recipients) {
      const delivery = await this.createAndEnqueueDelivery({
        projectId,
        incidentId: null,
        fingerprint: null,
        channel,
        rawRecipient,
        type: NotificationType.TEST,
        payload,
      });
      if (delivery) {
        created.push(delivery);
      }
    }

    return created;
  }

  async listDeliveries(
    projectId: string,
    userId: string,
    query: ListNotificationsQueryDto,
  ): Promise<{
    items: NotificationDelivery[];
    total: number;
    page: number;
    perPage: number;
  }> {
    await this.projectsService.findOne(projectId, userId);

    const page = query.page ?? 1;
    const perPage = query.perPage ?? 30;
    const where: Record<string, unknown> = { projectId };
    if (query.channel) {
      where.channel = query.channel;
    }
    if (query.status) {
      where.status = query.status;
    }
    if (query.type) {
      where.type = query.type;
    }

    const [items, total] = await this.deliveriesRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * perPage,
      take: perPage,
    });

    return { items, total, page, perPage };
  }

  async handleIncidentDetected(incidentId: string): Promise<void> {
    const incident = await this.incidentsRepository.findOne({
      where: { id: incidentId },
      relations: { project: { owner: true }, release: true },
    });
    if (!incident) {
      this.logger.warn(`Incident ${incidentId} not found for notification`);
      return;
    }

    const settings = await this.getOrCreateSettings(incident.projectId);

    if (
      SEVERITY_RANK[incident.severity] < SEVERITY_RANK[settings.minSeverity]
    ) {
      this.logger.log(
        `Skipping notification for incident ${incident.id}: severity ${incident.severity} < minSeverity ${settings.minSeverity}`,
      );
      return;
    }

    const topFingerprint =
      incident.errorGroups?.[0]?.fingerprint ??
      incident.fingerprints?.[0] ??
      null;

    if (settings.cooldownMinutes > 0 && topFingerprint) {
      const cutoff = new Date(
        Date.now() - settings.cooldownMinutes * 60 * 1000,
      );
      const recent = await this.deliveriesRepository.findOne({
        where: {
          projectId: incident.projectId,
          fingerprint: topFingerprint,
          type: NotificationType.INCIDENT_DETECTED,
          status: NotificationDeliveryStatus.SENT,
          sentAt: MoreThan(cutoff),
        },
        order: { sentAt: 'DESC' },
      });

      if (recent && recent.incidentId !== incident.id) {
        this.logger.log(
          `Skipping notification for incident ${incident.id}: fingerprint ${topFingerprint} is in ${settings.cooldownMinutes}m cooldown`,
        );
        return;
      }
    }

    const frontendUrl =
      this.configService.get<string>('FRONTEND_URL') ??
      'http://localhost:3000';
    const payload = buildIncidentDetectedMessage(incident, frontendUrl);

    const targets = this.resolveTargets(settings, incident.project?.owner?.email);
    for (const target of targets) {
      await this.createAndEnqueueDelivery({
        projectId: incident.projectId,
        incidentId: incident.id,
        fingerprint: topFingerprint,
        channel: target.channel,
        rawRecipient: target.rawRecipient,
        type: NotificationType.INCIDENT_DETECTED,
        payload,
      });
    }
  }

  async handleIncidentResolved(incidentId: string): Promise<void> {
    const incident = await this.incidentsRepository.findOne({
      where: { id: incidentId },
      relations: { project: { owner: true }, release: true },
    });
    if (!incident) {
      this.logger.warn(`Incident ${incidentId} not found for resolution alert`);
      return;
    }

    const settings = await this.getOrCreateSettings(incident.projectId);
    const frontendUrl =
      this.configService.get<string>('FRONTEND_URL') ??
      'http://localhost:3000';
    const payload = buildIncidentResolvedMessage(incident, frontendUrl);

    const targets = this.resolveTargets(settings, incident.project?.owner?.email);
    for (const target of targets) {
      await this.createAndEnqueueDelivery({
        projectId: incident.projectId,
        incidentId: incident.id,
        fingerprint: null,
        channel: target.channel,
        rawRecipient: target.rawRecipient,
        type: NotificationType.INCIDENT_RESOLVED,
        payload,
      });
    }
  }

  async deliverNotification(data: DeliverNotificationJobData): Promise<void> {
    const delivery = await this.deliveriesRepository.findOne({
      where: { id: data.deliveryId },
    });

    if (!delivery) {
      this.logger.warn(`Delivery ${data.deliveryId} not found`);
      return;
    }

    if (delivery.status === NotificationDeliveryStatus.SENT) {
      return;
    }

    const adapter = this.channelMap.get(data.channel);
    if (!adapter) {
      delivery.status = NotificationDeliveryStatus.FAILED;
      delivery.error = `Unsupported notification channel: ${data.channel}`;
      await this.deliveriesRepository.save(delivery);
      return;
    }

    delivery.attempts += 1;

    try {
      await adapter.send({
        recipient: data.rawRecipient,
        subject: data.payload.subject,
        text: data.payload.text,
        html: data.payload.html,
        telegramHtml: data.payload.telegramHtml,
      });

      delivery.status = NotificationDeliveryStatus.SENT;
      delivery.sentAt = new Date();
      delivery.error = null;
      await this.deliveriesRepository.save(delivery);

      if (
        delivery.type === NotificationType.INCIDENT_DETECTED &&
        delivery.incidentId
      ) {
        await this.markIncidentNotified(delivery.incidentId);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      delivery.status = NotificationDeliveryStatus.FAILED;
      delivery.error = msg.slice(0, 1000);
      await this.deliveriesRepository.save(delivery);
      throw error;
    }
  }

  /**
   * Tells project admins that a remediation is waiting for approval. Delivery is
   * idempotent per remediation, channel and recipient.
   */
  async handleApprovalNeeded(remediationId: string): Promise<void> {
    const loaded = await this.loadRemediationSource(remediationId);
    if (!loaded) {
      this.logger.warn(`Remediation ${remediationId} not found for approval alert`);
      return;
    }
    const { source, ownerEmail } = loaded;
    const settings = await this.getOrCreateSettings(source.projectId);
    const frontendUrl =
      this.configService.get<string>('FRONTEND_URL') ?? 'http://localhost:3000';
    const payload = buildApprovalNeededMessage(source, frontendUrl);
    const targets = this.resolveTargets(settings, ownerEmail);
    for (const target of targets) {
      await this.createAndEnqueueDelivery({
        projectId: source.projectId,
        incidentId: null,
        remediationId: source.id,
        fingerprint: null,
        channel: target.channel,
        rawRecipient: target.rawRecipient,
        type: NotificationType.APPROVAL_NEEDED,
        payload,
      });
    }
  }

  /** Reports a remediation that succeeded, failed or was refused. Idempotent like approval alerts. */
  async handleRemediationResult(remediationId: string): Promise<void> {
    const loaded = await this.loadRemediationSource(remediationId);
    if (!loaded) {
      this.logger.warn(`Remediation ${remediationId} not found for result alert`);
      return;
    }
    const { source, ownerEmail } = loaded;
    const reportable =
      source.status === RemediationStatus.SUCCEEDED ||
      source.status === RemediationStatus.FAILED ||
      source.status === RemediationStatus.REFUSED;
    if (!reportable) {
      this.logger.log(`Skipping result alert for remediation ${remediationId}: status ${source.status}`);
      return;
    }
    const settings = await this.getOrCreateSettings(source.projectId);
    const frontendUrl =
      this.configService.get<string>('FRONTEND_URL') ?? 'http://localhost:3000';
    const payload = buildRemediationResultMessage(source, frontendUrl);
    const targets = this.resolveTargets(settings, ownerEmail);
    for (const target of targets) {
      await this.createAndEnqueueDelivery({
        projectId: source.projectId,
        incidentId: null,
        remediationId: source.id,
        fingerprint: null,
        channel: target.channel,
        rawRecipient: target.rawRecipient,
        type: NotificationType.REMEDIATION_RESULT,
        payload,
      });
    }
  }

  private async loadRemediationSource(remediationId: string): Promise<{
    source: RemediationMessageSource & { projectId: string };
    ownerEmail: string | null;
  } | null> {
    const remediation = await this.remediationsRepository.findOne({
      where: { id: remediationId },
      relations: {
        incident: true,
        project: { owner: true },
        targetRelease: true,
        rollbackToRelease: true,
      },
    });
    if (!remediation || !remediation.incident || !remediation.project) {
      return null;
    }
    return {
      source: {
        id: remediation.id,
        projectId: remediation.projectId,
        type: remediation.type,
        status: remediation.status,
        decidedBy: remediation.decidedBy,
        failureReason: remediation.failureReason,
        safetyBlocks: remediation.safetyBlocks ?? [],
        confidence: remediation.confidence,
        verification: remediation.verification ?? null,
        incident: { id: remediation.incident.id, title: remediation.incident.title },
        project: {
          name: remediation.project.name,
          githubRepoFullName: remediation.project.githubRepoFullName,
        },
        targetRelease: remediation.targetRelease
          ? { sha: remediation.targetRelease.sha, environment: remediation.targetRelease.environment }
          : null,
        rollbackToRelease: remediation.rollbackToRelease
          ? { sha: remediation.rollbackToRelease.sha }
          : null,
      },
      ownerEmail: remediation.project.owner?.email ?? null,
    };
  }

  private async markIncidentNotified(incidentId: string): Promise<void> {
    const incident = await this.incidentsRepository.findOne({
      where: { id: incidentId },
    });
    if (!incident || incident.state !== IncidentState.SUSPECT_FOUND) {
      return;
    }

    incident.state = IncidentState.NOTIFIED;
    await this.incidentsRepository.save(incident);

    const event = this.timelineRepository.create({
      incidentId: incident.id,
      fromState: IncidentState.SUSPECT_FOUND,
      toState: IncidentState.NOTIFIED,
      reason: 'Alert notification delivered',
      actor: 'system',
      metadata: null,
    });
    await this.timelineRepository.save(event);
  }

  private resolveTargets(
    settings: NotificationSettings,
    ownerEmail?: string | null,
  ): Array<{ channel: NotificationChannelType; rawRecipient: string }> {
    const targets: Array<{
      channel: NotificationChannelType;
      rawRecipient: string;
    }> = [];

    if (settings.telegramEnabled && settings.telegramChatId) {
      targets.push({
        channel: NotificationChannelType.TELEGRAM,
        rawRecipient: settings.telegramChatId,
      });
    }

    if (settings.emailEnabled) {
      const emails = new Set<string>();
      if (ownerEmail) {
        emails.add(ownerEmail.trim().toLowerCase());
      }
      for (const extra of settings.extraEmailRecipients ?? []) {
        if (extra.trim()) {
          emails.add(extra.trim().toLowerCase());
        }
      }
      for (const email of emails) {
        targets.push({
          channel: NotificationChannelType.EMAIL,
          rawRecipient: email,
        });
      }
    }

    return targets;
  }

  private async createAndEnqueueDelivery(params: {
    projectId: string;
    incidentId: string | null;
    remediationId?: string | null;
    fingerprint: string | null;
    channel: NotificationChannelType;
    rawRecipient: string;
    type: NotificationType;
    payload: FormattedNotificationMessages;
  }): Promise<NotificationDelivery | null> {
    const maskedRecipient = maskRecipient(params.channel, params.rawRecipient);

    if (params.remediationId) {
      // Remediation events are idempotent per remediation, type, channel and recipient.
      const existing = await this.deliveriesRepository.findOne({
        where: {
          remediationId: params.remediationId,
          type: params.type,
          channel: params.channel,
          recipient: maskedRecipient,
        },
      });
      if (existing) {
        return null;
      }
    } else if (params.incidentId !== null) {
      const existing = await this.deliveriesRepository.findOne({
        where: {
          incidentId: params.incidentId,
          type: params.type,
          channel: params.channel,
          recipient: maskedRecipient,
        },
      });
      if (existing) {
        return null;
      }
    }

    let delivery = this.deliveriesRepository.create({
      projectId: params.projectId,
      incidentId: params.incidentId,
      remediationId: params.remediationId ?? null,
      fingerprint: params.fingerprint,
      channel: params.channel,
      recipient: maskedRecipient,
      type: params.type,
      status: NotificationDeliveryStatus.PENDING,
      attempts: 0,
      error: null,
      sentAt: null,
    });

    try {
      delivery = await this.deliveriesRepository.save(delivery);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        return null;
      }
      throw error;
    }

    await this.notificationsQueue.add(
      NOTIFICATION_JOB_DELIVER,
      {
        deliveryId: delivery.id,
        channel: params.channel,
        rawRecipient: params.rawRecipient,
        payload: params.payload,
      } satisfies DeliverNotificationJobData,
      {
        attempts: 5,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
        removeOnFail: false,
      },
    );

    return delivery;
  }

  private async getOrCreateSettings(
    projectId: string,
  ): Promise<NotificationSettings> {
    let settings = await this.settingsRepository.findOne({
      where: { projectId },
    });
    if (settings) {
      return settings;
    }

    settings = this.settingsRepository.create({
      projectId,
      telegramEnabled: false,
      telegramChatId: null,
      emailEnabled: true,
      extraEmailRecipients: [],
      cooldownMinutes: DEFAULT_COOLDOWN_MINUTES,
      minSeverity: IncidentSeverity.LOW,
    });

    try {
      return await this.settingsRepository.save(settings);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        const existing = await this.settingsRepository.findOne({
          where: { projectId },
        });
        if (existing) {
          return existing;
        }
      }
      throw error;
    }
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      error instanceof QueryFailedError &&
      (error as QueryFailedError & { driverError?: { code?: string } })
        .driverError?.code === '23505'
    );
  }
}
