import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { getQueueToken } from '@nestjs/bullmq';
import { QueryFailedError } from 'typeorm';
import { WebhookDelivery } from './entities/webhook-delivery.entity';
import { WebhookDeliveryStatus } from './enums/webhook-delivery-status.enum';
import { GITHUB_WEBHOOK_QUEUE } from './github.constants';
import { GithubWebhookService } from './github-webhook.service';
import { GithubWebhookSignatureService } from './github-webhook-signature.service';

/** Build a minimal QueryFailedError whose driverError.code = '23505' */
function makeUniqueViolationError(): QueryFailedError {
  const err = Object.create(QueryFailedError.prototype) as QueryFailedError & {
    driverError: { code: string };
  };
  err.message = 'duplicate key value';
  err.driverError = { code: '23505' };
  return err;
}

describe('GithubWebhookService', () => {
  let service: GithubWebhookService;
  let deliveriesRepo: {
    create: jest.Mock;
    save: jest.Mock;
    findOne: jest.Mock;
    findAndCount: jest.Mock;
    createQueryBuilder: jest.Mock;
  };
  let signatureService: { isValid: jest.Mock };
  let webhookQueue: { add: jest.Mock };

  const DELIVERY_ID = 'gh-delivery-abc-123';
  const RAW_BODY = Buffer.from(
    JSON.stringify({ repository: { id: 42 }, ref: 'refs/heads/main' }),
  );

  beforeEach(async () => {
    deliveriesRepo = {
      create: jest.fn((data) => ({ ...data, id: 'row-id' })),
      save: jest.fn((entity) => Promise.resolve({ ...entity })),
      findOne: jest.fn().mockResolvedValue(null),
      findAndCount: jest.fn().mockResolvedValue([[], 0]),
      createQueryBuilder: jest.fn(),
    };

    signatureService = { isValid: jest.fn().mockReturnValue(true) };
    webhookQueue = { add: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GithubWebhookService,
        { provide: getRepositoryToken(WebhookDelivery), useValue: deliveriesRepo },
        { provide: GithubWebhookSignatureService, useValue: signatureService },
        { provide: getQueueToken(GITHUB_WEBHOOK_QUEUE), useValue: webhookQueue },
      ],
    }).compile();

    service = module.get(GithubWebhookService);
  });

  // ─── Signature verification ────────────────────────────────────────────────

  describe('signature verification', () => {
    it('throws 401 and stores nothing when the signature is invalid', async () => {
      signatureService.isValid.mockReturnValue(false);

      await expect(
        service.accept(RAW_BODY, {
          signature: 'sha256=bad',
          deliveryId: DELIVERY_ID,
          event: 'push',
        }),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(deliveriesRepo.save).not.toHaveBeenCalled();
      expect(webhookQueue.add).not.toHaveBeenCalled();
    });

    it('throws 401 when deliveryId header is missing', async () => {
      await expect(
        service.accept(RAW_BODY, { signature: 'sha256=ok', event: 'push' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(deliveriesRepo.save).not.toHaveBeenCalled();
    });

    it('throws 401 when event header is missing', async () => {
      await expect(
        service.accept(RAW_BODY, { signature: 'sha256=ok', deliveryId: DELIVERY_ID }),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(deliveriesRepo.save).not.toHaveBeenCalled();
    });

    it('accepts a valid delivery and responds 202 without waiting for the job', async () => {
      await expect(
        service.accept(RAW_BODY, {
          signature: 'sha256=ok',
          deliveryId: DELIVERY_ID,
          event: 'push',
        }),
      ).resolves.toBeUndefined();

      expect(deliveriesRepo.save).toHaveBeenCalledTimes(1);
      expect(webhookQueue.add).toHaveBeenCalledTimes(1);
    });
  });

  // ─── Idempotency ──────────────────────────────────────────────────────────

  describe('idempotency', () => {
    it('does not create a duplicate row or enqueue a second job for a repeated delivery', async () => {
      // First save throws unique-violation; findOne returns the existing PROCESSED row
      deliveriesRepo.save.mockRejectedValueOnce(makeUniqueViolationError());
      deliveriesRepo.findOne.mockResolvedValue({
        deliveryId: DELIVERY_ID,
        status: WebhookDeliveryStatus.PROCESSED,
        attempts: 1,
      });

      await expect(
        service.accept(RAW_BODY, {
          signature: 'sha256=ok',
          deliveryId: DELIVERY_ID,
          event: 'push',
        }),
      ).resolves.toBeUndefined();

      // The queue must NOT be called a second time for an already-processed delivery
      expect(webhookQueue.add).not.toHaveBeenCalled();
    });

    it('re-enqueues a failed delivery on replay (GitHub redeliver)', async () => {
      deliveriesRepo.save.mockRejectedValueOnce(makeUniqueViolationError());
      deliveriesRepo.findOne.mockResolvedValue({
        deliveryId: DELIVERY_ID,
        status: WebhookDeliveryStatus.FAILED,
        attempts: 2,
      });

      await service.accept(RAW_BODY, {
        signature: 'sha256=ok',
        deliveryId: DELIVERY_ID,
        event: 'push',
      });

      expect(webhookQueue.add).toHaveBeenCalledTimes(1);
      // Job ID must differ from the first attempt to avoid BullMQ duplicate-job
      const callArgs = webhookQueue.add.mock.calls[0] as [string, unknown, { jobId: string }];
      expect(callArgs[2].jobId).toContain('retry');
    });

    it('re-enqueues a RECEIVED delivery on replay', async () => {
      deliveriesRepo.save.mockRejectedValueOnce(makeUniqueViolationError());
      deliveriesRepo.findOne.mockResolvedValue({
        deliveryId: DELIVERY_ID,
        status: WebhookDeliveryStatus.RECEIVED,
        attempts: 0,
      });

      await service.accept(RAW_BODY, {
        signature: 'sha256=ok',
        deliveryId: DELIVERY_ID,
        event: 'push',
      });

      expect(webhookQueue.add).toHaveBeenCalledTimes(1);
    });

    it('does not enqueue for an IGNORED delivery on replay', async () => {
      deliveriesRepo.save.mockRejectedValueOnce(makeUniqueViolationError());
      deliveriesRepo.findOne.mockResolvedValue({
        deliveryId: DELIVERY_ID,
        status: WebhookDeliveryStatus.IGNORED,
        attempts: 0,
      });

      await service.accept(RAW_BODY, {
        signature: 'sha256=ok',
        deliveryId: DELIVERY_ID,
        event: 'unknown_event_type',
      });

      expect(webhookQueue.add).not.toHaveBeenCalled();
    });
  });

  // ─── Event filtering ──────────────────────────────────────────────────────

  describe('event filtering', () => {
    it.each([
      ['push'],
      ['deployment'],
      ['deployment_status'],
      ['installation'],
      ['workflow_run'],
    ])('enqueues processable event: %s', async (event) => {
      await service.accept(RAW_BODY, {
        signature: 'sha256=ok',
        deliveryId: DELIVERY_ID,
        event,
      });

      const saved = deliveriesRepo.save.mock.calls[0][0] as { status: WebhookDeliveryStatus };
      expect(saved.status).toBe(WebhookDeliveryStatus.RECEIVED);
      expect(webhookQueue.add).toHaveBeenCalledTimes(1);
    });

    it('stores but does not enqueue unknown events', async () => {
      await service.accept(RAW_BODY, {
        signature: 'sha256=ok',
        deliveryId: DELIVERY_ID,
        event: 'star',
      });

      const saved = deliveriesRepo.save.mock.calls[0][0] as { status: WebhookDeliveryStatus };
      expect(saved.status).toBe(WebhookDeliveryStatus.IGNORED);
      expect(webhookQueue.add).not.toHaveBeenCalled();
    });
  });

  // ─── listFailed ───────────────────────────────────────────────────────────

  describe('listFailed', () => {
    it('returns paginated failed deliveries', async () => {
      const fakeDelivery = {
        id: 'row-1',
        deliveryId: DELIVERY_ID,
        event: 'push',
        status: WebhookDeliveryStatus.FAILED,
        attempts: 3,
      };
      const query = {
        select: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[fakeDelivery], 1]),
      };
      deliveriesRepo.createQueryBuilder.mockReturnValue(query);

      const result = await service.listDeliveries(1, 30, WebhookDeliveryStatus.FAILED, null);

      expect(result.items).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
      expect(result.perPage).toBe(30);
    });
  });
});

