import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { Queue } from 'bullmq';
import {
  NOTIFICATIONS_QUEUE,
  NOTIFICATION_JOB_APPROVAL_NEEDED,
  NOTIFICATION_JOB_REMEDIATION_RESULT,
} from '../notifications/notifications.constants';

/** Enqueues remediation notifications. Delivery is idempotent in NotificationsService. */
@Injectable()
export class RemediationNotifier {
  private readonly logger = new Logger(RemediationNotifier.name);

  constructor(
    @Optional()
    @InjectQueue(NOTIFICATIONS_QUEUE)
    private readonly notificationsQueue?: Queue,
  ) {}

  async approvalNeeded(remediationId: string): Promise<void> {
    await this.enqueue(NOTIFICATION_JOB_APPROVAL_NEEDED, remediationId);
  }

  async result(remediationId: string): Promise<void> {
    await this.enqueue(NOTIFICATION_JOB_REMEDIATION_RESULT, remediationId);
  }

  private async enqueue(jobName: string, remediationId: string): Promise<void> {
    if (!this.notificationsQueue) return;
    try {
      await this.notificationsQueue.add(
        jobName,
        { remediationId },
        { removeOnComplete: true, removeOnFail: false },
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to enqueue ${jobName} for remediation ${remediationId}: ${msg}`);
    }
  }
}
