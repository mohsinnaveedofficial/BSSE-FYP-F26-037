import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { Repository } from 'typeorm';
import { WebhookDelivery } from './entities/webhook-delivery.entity';
import { WebhookDeliveryStatus } from './enums/webhook-delivery-status.enum';
import {
  GITHUB_WEBHOOK_QUEUE,
  WEBHOOK_JOB_ATTEMPTS,
} from './github.constants';
import { GithubWebhookSignatureService } from './github-webhook-signature.service';
import { isUniqueViolation } from './utils/unique-violation';

const PROCESSABLE_EVENTS = new Set([
  'push',
  'deployment',
  'deployment_status',
  'installation',
  'workflow_run',
]);

export type GithubWebhookHeaders = {
  deliveryId?: string;
  event?: string;
  signature?: string;
};

@Injectable()
export class GithubWebhookService {
  private readonly logger = new Logger(GithubWebhookService.name);

  constructor(
    @InjectRepository(WebhookDelivery)
    private readonly deliveriesRepository: Repository<WebhookDelivery>,
    private readonly signatureService: GithubWebhookSignatureService,
    @InjectQueue(GITHUB_WEBHOOK_QUEUE)
    private readonly webhookQueue: Queue,
  ) { }

  async accept(
    rawBody: Buffer | undefined,
    headers: GithubWebhookHeaders,
  ): Promise<void> {
    if (!this.signatureService.isValid(rawBody, headers.signature)) {
      throw new UnauthorizedException('Invalid GitHub webhook signature');
    }
    if (!headers.deliveryId || !headers.event || !rawBody) {
      throw new UnauthorizedException('Invalid GitHub webhook signature');
    }

    const payload = this.parsePayload(rawBody);
    const action =
      typeof payload.action === 'string' ? payload.action : null;
    const githubRepoId = this.extractRepoId(payload);

    try {
      const delivery = this.deliveriesRepository.create({
        deliveryId: headers.deliveryId,
        event: headers.event,
        action,
        payload,
        status: PROCESSABLE_EVENTS.has(headers.event)
          ? WebhookDeliveryStatus.RECEIVED
          : WebhookDeliveryStatus.IGNORED,
        githubRepoId,
        attempts: 0,
        errorMessage: null,
      });
      const saved = await this.deliveriesRepository.save(delivery);
      if (saved.status === WebhookDeliveryStatus.RECEIVED) {
        await this.enqueue(saved.deliveryId, 0);
      }
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      await this.handleDuplicate(headers.deliveryId);
    }
  }

  async listFailed(page = 1, perPage = 30): Promise<{
    items: WebhookDelivery[];
    total: number;
    page: number;
    perPage: number;
  }> {
    const [items, total] = await this.deliveriesRepository.findAndCount({
      where: { status: WebhookDeliveryStatus.FAILED },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * perPage,
      take: perPage,
      select: {
        id: true,
        deliveryId: true,
        event: true,
        action: true,
        status: true,
        errorMessage: true,
        attempts: true,
        githubRepoId: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    return { items, total, page, perPage };
  }

  private async handleDuplicate(deliveryId: string): Promise<void> {
    const existing = await this.deliveriesRepository.findOne({
      where: { deliveryId },
    });
    if (!existing) {
      return;
    }
    if (
      existing.status === WebhookDeliveryStatus.FAILED ||
      existing.status === WebhookDeliveryStatus.RECEIVED
    ) {
      await this.enqueue(deliveryId, existing.attempts);
    }
  }

  private async enqueue(deliveryId: string, attempts: number): Promise<void> {
    const jobId =
      attempts > 0 ? `${deliveryId}:retry:${attempts}` : deliveryId;
    try {
      await this.webhookQueue.add(
        'process',
        { deliveryId },
        {
          jobId,
          attempts: WEBHOOK_JOB_ATTEMPTS,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: true,
          removeOnFail: false,
        },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/already exists|duplicat/i.test(message)) {
        return;
      }
      this.logger.error(`Failed to enqueue webhook ${deliveryId}: ${message}`);
      throw error;
    }
  }

  private parsePayload(rawBody: Buffer): Record<string, unknown> {
    try {
      return JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new UnauthorizedException('Invalid GitHub webhook signature');
    }
  }

  private extractRepoId(payload: Record<string, unknown>): string | null {
    const repository = payload.repository as { id?: number | string } | undefined;
    if (repository?.id === undefined || repository.id === null) {
      return null;
    }
    return String(repository.id);
  }
}
