import { InjectQueue } from '@nestjs/bullmq';
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { Brackets, Repository } from 'typeorm';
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

/**
 * Which deliveries a workspace may see. `repoIds` are GitHub repository ids of
 * its connected projects. `accountLogins` are the lowercase GitHub accounts that
 * installed the app for it (lowercase, for case-insensitive matching).
 */
export type DeliveryScope = {
  repoIds: string[];
  accountLogins: string[];
};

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

  /**
   * Lists deliveries newest first. `status` narrows to one status when given.
   * `scope` limits rows to a workspace. Pass null only for a platform-wide view.
   * A scope with no repositories and no accounts returns no rows.
   */
  async listDeliveries(
    page: number,
    perPage: number,
    status: WebhookDeliveryStatus | null,
    scope: DeliveryScope | null,
  ): Promise<{
    items: WebhookDelivery[];
    total: number;
    page: number;
    perPage: number;
  }> {
    if (scope && scope.repoIds.length === 0 && scope.accountLogins.length === 0) {
      return { items: [], total: 0, page, perPage };
    }

    const query = this.deliveriesRepository
      .createQueryBuilder('delivery')
      .select([
        'delivery.id',
        'delivery.deliveryId',
        'delivery.event',
        'delivery.action',
        'delivery.status',
        'delivery.errorMessage',
        'delivery.attempts',
        'delivery.githubRepoId',
        'delivery.createdAt',
        'delivery.updatedAt',
      ])
      .orderBy('delivery.createdAt', 'DESC')
      .skip((page - 1) * perPage)
      .take(perPage);

    if (status) {
      query.andWhere('delivery.status = :status', { status });
    }
    if (scope) {
      // Repository events match by repository id. Installation events have no
      // repository, so they match by the GitHub account that installed the app.
      query.andWhere(
        new Brackets((where) => {
          if (scope.repoIds.length > 0) {
            where.orWhere('delivery.githubRepoId IN (:...repoIds)', {
              repoIds: scope.repoIds,
            });
          }
          if (scope.accountLogins.length > 0) {
            where.orWhere(
              "(delivery.event IN ('installation', 'installation_repositories') " +
              "AND LOWER(delivery.payload #>> '{installation,account,login}') IN (:...accountLogins))",
              { accountLogins: scope.accountLogins },
            );
          }
        }),
      );
    }

    const [items, total] = await query.getManyAndCount();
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

  /** Re-queues a failed delivery. Only failed deliveries can be retried. */
  async retry(id: string): Promise<WebhookDelivery> {
    const delivery = await this.deliveriesRepository.findOne({ where: { id } });
    if (!delivery) {
      throw new NotFoundException('Delivery not found');
    }
    if (delivery.status !== WebhookDeliveryStatus.FAILED) {
      throw new ConflictException('Only failed deliveries can be retried');
    }
    delivery.status = WebhookDeliveryStatus.RECEIVED;
    delivery.errorMessage = null;
    const saved = await this.deliveriesRepository.save(delivery);
    // A fresh job id, so a failed job from an earlier attempt cannot block this one.
    await this.enqueue(saved.deliveryId, saved.attempts, `${saved.deliveryId}:manual:${Date.now()}`);
    return saved;
  }

  private async enqueue(deliveryId: string, attempts: number, jobIdOverride?: string): Promise<void> {
    const jobId =
      jobIdOverride ?? (attempts > 0 ? `${deliveryId}:retry:${attempts}` : deliveryId);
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
