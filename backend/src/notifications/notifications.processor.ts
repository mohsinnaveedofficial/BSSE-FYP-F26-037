import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import {
  NOTIFICATIONS_QUEUE,
  NOTIFICATION_JOB_APPROVAL_NEEDED,
  NOTIFICATION_JOB_DELIVER,
  NOTIFICATION_JOB_INCIDENT_DETECTED,
  NOTIFICATION_JOB_REMEDIATION_RESULT,
  NOTIFICATION_JOB_INCIDENT_RESOLVED,
} from './notifications.constants';
import {
  DeliverNotificationJobData,
  NotificationsService,
} from './notifications.service';

@Processor(NOTIFICATIONS_QUEUE)
export class NotificationsProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationsProcessor.name);

  constructor(private readonly notificationsService: NotificationsService) {
    super();
  }

  async process(job: Job<unknown>): Promise<void> {
    switch (job.name) {
      case NOTIFICATION_JOB_INCIDENT_DETECTED: {
        const data = job.data as { incidentId: string };
        await this.notificationsService.handleIncidentDetected(data.incidentId);
        return;
      }
      case NOTIFICATION_JOB_INCIDENT_RESOLVED: {
        const data = job.data as { incidentId: string };
        await this.notificationsService.handleIncidentResolved(data.incidentId);
        return;
      }
      case NOTIFICATION_JOB_APPROVAL_NEEDED: {
        const data = job.data as { remediationId: string };
        await this.notificationsService.handleApprovalNeeded(data.remediationId);
        return;
      }
      case NOTIFICATION_JOB_REMEDIATION_RESULT: {
        const data = job.data as { remediationId: string };
        await this.notificationsService.handleRemediationResult(data.remediationId);
        return;
      }
      case NOTIFICATION_JOB_DELIVER: {
        const data = job.data as DeliverNotificationJobData;
        await this.notificationsService.deliverNotification(data);
        return;
      }
      default:
        this.logger.warn(`Unknown notification job name: ${job.name}`);
    }
  }
}
