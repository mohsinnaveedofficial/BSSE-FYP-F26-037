import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Job, UnrecoverableError } from 'bullmq';
import { Repository } from 'typeorm';
import { CommitIngestionService } from './commit-ingestion.service';
import { WebhookDelivery } from './entities/webhook-delivery.entity';
import { WebhookDeliveryStatus } from './enums/webhook-delivery-status.enum';
import { GITHUB_WEBHOOK_QUEUE } from './github.constants';
import { InstallationIngestionService } from './installation-ingestion.service';
import { OnboardingValidationService } from '../onboarding/onboarding-validation.service';
import { ReleaseIngestionService } from './release-ingestion.service';

@Processor(GITHUB_WEBHOOK_QUEUE)
export class GithubWebhookProcessor extends WorkerHost {
  private readonly logger = new Logger(GithubWebhookProcessor.name);

  constructor(
    @InjectRepository(WebhookDelivery)
    private readonly deliveriesRepository: Repository<WebhookDelivery>,
    private readonly commitIngestionService: CommitIngestionService,
    private readonly releaseIngestionService: ReleaseIngestionService,
    private readonly installationIngestionService: InstallationIngestionService,
    private readonly onboardingValidationService: OnboardingValidationService,
  ) {
    super();
  }

  async process(job: Job<{ deliveryId: string }>): Promise<void> {
    const delivery = await this.deliveriesRepository.findOne({
      where: { deliveryId: job.data.deliveryId },
    });
    if (!delivery) {
      throw new UnrecoverableError(
        `Webhook delivery ${job.data.deliveryId} not found`,
      );
    }
    if (
      delivery.status === WebhookDeliveryStatus.PROCESSED ||
      delivery.status === WebhookDeliveryStatus.IGNORED
    ) {
      return;
    }

    delivery.status = WebhookDeliveryStatus.PROCESSING;
    delivery.attempts += 1;
    delivery.errorMessage = null;
    await this.deliveriesRepository.save(delivery);

    try {
      const installationId = this.extractInstallationId(delivery.payload);
      switch (delivery.event) {
        case 'push':
          await this.commitIngestionService.ingestPush(
            delivery.payload,
            installationId,
          );
          break;
        case 'deployment':
          await this.releaseIngestionService.ingestDeployment(
            delivery.payload,
            installationId,
          );
          break;
        case 'deployment_status':
          await this.releaseIngestionService.ingestDeploymentStatus(
            delivery.payload,
            installationId,
          );
          break;
        case 'installation':
          await this.installationIngestionService.ingest(delivery.payload);
          break;
        case 'workflow_run':
          await this.onboardingValidationService.handleWorkflowRun(
            delivery.payload,
            installationId,
          );
          break;
        default:
          delivery.status = WebhookDeliveryStatus.IGNORED;
          await this.deliveriesRepository.save(delivery);
          return;
      }
      delivery.status = WebhookDeliveryStatus.PROCESSED;
      await this.deliveriesRepository.save(delivery);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      delivery.status = WebhookDeliveryStatus.FAILED;
      delivery.errorMessage = message.slice(0, 1000);
      await this.deliveriesRepository.save(delivery);
      this.logger.error(
        `Webhook ${delivery.deliveryId} failed: ${message}`,
      );
      throw error;
    }
  }

  private extractInstallationId(
    payload: Record<string, unknown>,
  ): string | null {
    const installation = payload.installation as { id?: number | string } | undefined;
    if (installation?.id === undefined || installation.id === null) {
      return null;
    }
    return String(installation.id);
  }
}
