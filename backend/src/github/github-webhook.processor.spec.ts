import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UnrecoverableError } from 'bullmq';
import { WebhookDelivery } from './entities/webhook-delivery.entity';
import { WebhookDeliveryStatus } from './enums/webhook-delivery-status.enum';
import { GITHUB_WEBHOOK_QUEUE } from './github.constants';
import { GithubWebhookProcessor } from './github-webhook.processor';
import { CommitIngestionService } from './commit-ingestion.service';
import { ReleaseIngestionService } from './release-ingestion.service';
import { InstallationIngestionService } from './installation-ingestion.service';
import { OnboardingValidationService } from '../onboarding/onboarding-validation.service';

function makeJob(deliveryId: string) {
  return { data: { deliveryId } } as Parameters<GithubWebhookProcessor['process']>[0];
}

function makeDelivery(
  overrides: Partial<WebhookDelivery> = {},
): WebhookDelivery {
  return {
    id: 'row-1',
    deliveryId: 'delivery-abc',
    event: 'push',
    action: null,
    payload: { repository: { id: '99', full_name: 'acme/repo' } },
    status: WebhookDeliveryStatus.RECEIVED,
    errorMessage: null,
    attempts: 0,
    githubRepoId: '99',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('GithubWebhookProcessor', () => {
  let processor: GithubWebhookProcessor;
  let deliveriesRepo: { findOne: jest.Mock; save: jest.Mock };
  let commitIngestion: { ingestPush: jest.Mock };
  let releaseIngestion: {
    ingestDeployment: jest.Mock;
    ingestDeploymentStatus: jest.Mock;
  };
  let installationIngestion: { ingest: jest.Mock };
  let onboardingValidation: { handleWorkflowRun: jest.Mock };

  beforeEach(async () => {
    onboardingValidation = {
      handleWorkflowRun: jest.fn().mockResolvedValue(undefined),
    };
    deliveriesRepo = {
      findOne: jest.fn(),
      save: jest.fn((entity) => Promise.resolve(entity)),
    };
    commitIngestion = { ingestPush: jest.fn().mockResolvedValue(undefined) };
    releaseIngestion = {
      ingestDeployment: jest.fn().mockResolvedValue(undefined),
      ingestDeploymentStatus: jest.fn().mockResolvedValue(undefined),
    };
    installationIngestion = { ingest: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GithubWebhookProcessor,
        { provide: getRepositoryToken(WebhookDelivery), useValue: deliveriesRepo },
        { provide: CommitIngestionService, useValue: commitIngestion },
        { provide: ReleaseIngestionService, useValue: releaseIngestion },
        { provide: InstallationIngestionService, useValue: installationIngestion },
        { provide: OnboardingValidationService, useValue: onboardingValidation },
        // The @Processor decorator injects the queue name as a provider internally;
        // we don't need a real queue in unit tests.
        { provide: `BullQueue_${GITHUB_WEBHOOK_QUEUE}`, useValue: {} },
      ],
    }).compile();

    processor = module.get(GithubWebhookProcessor);
  });

  // ─── Missing delivery ─────────────────────────────────────────────────────

  it('throws UnrecoverableError when the delivery row is not found', async () => {
    deliveriesRepo.findOne.mockResolvedValue(null);

    await expect(processor.process(makeJob('missing'))).rejects.toBeInstanceOf(
      UnrecoverableError,
    );
  });

  // ─── Already-processed / ignored ─────────────────────────────────────────

  it('is a no-op for a PROCESSED delivery (idempotent replay)', async () => {
    deliveriesRepo.findOne.mockResolvedValue(
      makeDelivery({ status: WebhookDeliveryStatus.PROCESSED }),
    );

    await processor.process(makeJob('delivery-abc'));

    expect(commitIngestion.ingestPush).not.toHaveBeenCalled();
    expect(deliveriesRepo.save).not.toHaveBeenCalled();
  });

  it('is a no-op for an IGNORED delivery', async () => {
    deliveriesRepo.findOne.mockResolvedValue(
      makeDelivery({ status: WebhookDeliveryStatus.IGNORED }),
    );

    await processor.process(makeJob('delivery-abc'));

    expect(commitIngestion.ingestPush).not.toHaveBeenCalled();
  });

  // ─── push ─────────────────────────────────────────────────────────────────

  it('dispatches push events to CommitIngestionService and marks PROCESSED', async () => {
    const delivery = makeDelivery({ event: 'push' });
    deliveriesRepo.findOne.mockResolvedValue(delivery);

    await processor.process(makeJob(delivery.deliveryId));

    expect(commitIngestion.ingestPush).toHaveBeenCalledWith(
      delivery.payload,
      null, // no installation in payload
    );
    const lastSave = deliveriesRepo.save.mock.calls.at(-1)![0] as WebhookDelivery;
    expect(lastSave.status).toBe(WebhookDeliveryStatus.PROCESSED);
  });

  // ─── deployment ───────────────────────────────────────────────────────────

  it('dispatches deployment events to ReleaseIngestionService', async () => {
    const delivery = makeDelivery({
      event: 'deployment',
      payload: {
        repository: { id: '99' },
        deployment: { id: '55', sha: 'abc', ref: 'main', environment: 'prod' },
        installation: { id: '7' },
      },
    });
    deliveriesRepo.findOne.mockResolvedValue(delivery);

    await processor.process(makeJob(delivery.deliveryId));

    expect(releaseIngestion.ingestDeployment).toHaveBeenCalledWith(
      delivery.payload,
      '7',
    );
    const lastSave = deliveriesRepo.save.mock.calls.at(-1)![0] as WebhookDelivery;
    expect(lastSave.status).toBe(WebhookDeliveryStatus.PROCESSED);
  });

  // ─── deployment_status ────────────────────────────────────────────────────

  it('dispatches deployment_status events to ReleaseIngestionService', async () => {
    const delivery = makeDelivery({
      event: 'deployment_status',
      payload: {
        repository: { id: '99' },
        deployment: { id: '55', sha: 'abc' },
        deployment_status: { id: '88', state: 'success' },
      },
    });
    deliveriesRepo.findOne.mockResolvedValue(delivery);

    await processor.process(makeJob(delivery.deliveryId));

    expect(releaseIngestion.ingestDeploymentStatus).toHaveBeenCalledWith(
      delivery.payload,
      null,
    );
    const lastSave = deliveriesRepo.save.mock.calls.at(-1)![0] as WebhookDelivery;
    expect(lastSave.status).toBe(WebhookDeliveryStatus.PROCESSED);
  });

  // ─── installation ─────────────────────────────────────────────────────────

  it('dispatches installation events to InstallationIngestionService', async () => {
    const delivery = makeDelivery({
      event: 'installation',
      payload: {
        action: 'created',
        installation: { id: '7', account: { login: 'acme', type: 'Organization', id: '1' } },
      },
    });
    deliveriesRepo.findOne.mockResolvedValue(delivery);

    await processor.process(makeJob(delivery.deliveryId));

    expect(installationIngestion.ingest).toHaveBeenCalledWith(delivery.payload);
    const lastSave = deliveriesRepo.save.mock.calls.at(-1)![0] as WebhookDelivery;
    expect(lastSave.status).toBe(WebhookDeliveryStatus.PROCESSED);
  });

  // ─── unknown event ────────────────────────────────────────────────────────

  it('dispatches workflow_run events to OnboardingValidationService', async () => {
    const delivery = makeDelivery({
      event: 'workflow_run',
      payload: {
        action: 'completed',
        repository: { id: '99' },
        installation: { id: '7' },
        workflow_run: { id: 1, name: 'OpsIntel CI', head_branch: 'x', conclusion: 'success' },
      },
    });
    deliveriesRepo.findOne.mockResolvedValue(delivery);
    await processor.process(makeJob(delivery.deliveryId));
    expect(onboardingValidation.handleWorkflowRun).toHaveBeenCalledWith(
      delivery.payload,
      '7',
    );
    const lastSave = deliveriesRepo.save.mock.calls.at(-1)![0] as WebhookDelivery;
    expect(lastSave.status).toBe(WebhookDeliveryStatus.PROCESSED);
  });

  it('marks unknown events as IGNORED without calling any ingestion service', async () => {
    const delivery = makeDelivery({ event: 'star', status: WebhookDeliveryStatus.RECEIVED });
    deliveriesRepo.findOne.mockResolvedValue(delivery);

    await processor.process(makeJob(delivery.deliveryId));

    expect(commitIngestion.ingestPush).not.toHaveBeenCalled();
    expect(releaseIngestion.ingestDeployment).not.toHaveBeenCalled();
    expect(installationIngestion.ingest).not.toHaveBeenCalled();

    const lastSave = deliveriesRepo.save.mock.calls.at(-1)![0] as WebhookDelivery;
    expect(lastSave.status).toBe(WebhookDeliveryStatus.IGNORED);
  });

  // ─── Error handling ───────────────────────────────────────────────────────

  it('marks delivery as FAILED and rethrows when ingestion throws', async () => {
    const delivery = makeDelivery({ event: 'push' });
    deliveriesRepo.findOne.mockResolvedValue(delivery);
    commitIngestion.ingestPush.mockRejectedValue(new Error('DB exploded'));

    await expect(processor.process(makeJob(delivery.deliveryId))).rejects.toThrow(
      'DB exploded',
    );

    const lastSave = deliveriesRepo.save.mock.calls.at(-1)![0] as WebhookDelivery;
    expect(lastSave.status).toBe(WebhookDeliveryStatus.FAILED);
    expect(lastSave.errorMessage).toContain('DB exploded');
  });

  it('increments attempts on each processing attempt', async () => {
    const delivery = makeDelivery({ event: 'push', attempts: 2 });
    deliveriesRepo.findOne.mockResolvedValue(delivery);

    // Capture status at time of first save before it's mutated further
    const statusAtFirstSave: WebhookDeliveryStatus[] = [];
    const attemptsAtFirstSave: number[] = [];
    deliveriesRepo.save.mockImplementation((entity: WebhookDelivery) => {
      statusAtFirstSave.push(entity.status);
      attemptsAtFirstSave.push(entity.attempts);
      return Promise.resolve(entity);
    });

    await processor.process(makeJob(delivery.deliveryId));

    // First save must have been PROCESSING with attempts=3
    expect(attemptsAtFirstSave[0]).toBe(3);
    expect(statusAtFirstSave[0]).toBe(WebhookDeliveryStatus.PROCESSING);
    // Second save must be PROCESSED
    expect(statusAtFirstSave[1]).toBe(WebhookDeliveryStatus.PROCESSED);
    expect(deliveriesRepo.save).toHaveBeenCalledTimes(2);
  });
});
