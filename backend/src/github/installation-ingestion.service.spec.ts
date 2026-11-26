import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { GithubInstallation } from './entities/github-installation.entity';
import { InstallationIngestionService } from './installation-ingestion.service';

function makeUniqueViolationError(): QueryFailedError {
  const err = Object.create(QueryFailedError.prototype) as QueryFailedError & {
    driverError: { code: string };
  };
  err.message = 'duplicate key value';
  err.driverError = { code: '23505' };
  return err;
}

const baseInstallationPayload = {
  installation: {
    id: 7,
    account: { login: 'acme', type: 'Organization', id: 1 },
    repository_selection: 'all',
    suspended_at: null,
  },
};

describe('InstallationIngestionService', () => {
  let service: InstallationIngestionService;
  let installationsRepo: {
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };

  beforeEach(async () => {
    installationsRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn((entity) => Promise.resolve({ ...entity, id: entity.id ?? 'install-row' })),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InstallationIngestionService,
        {
          provide: getRepositoryToken(GithubInstallation),
          useValue: installationsRepo,
        },
      ],
    }).compile();

    service = module.get(InstallationIngestionService);
  });

  it('creates a new installation row on "created" action', async () => {
    await service.ingest({ ...baseInstallationPayload, action: 'created' });

    expect(installationsRepo.save).toHaveBeenCalledTimes(1);
    const saved = installationsRepo.save.mock.calls[0][0] as GithubInstallation;
    expect(saved.installationId).toBe('7');
    expect(saved.accountLogin).toBe('acme');
    expect(saved.deletedAt).toBeNull();
  });

  it('marks an installation as deleted on "deleted" action', async () => {
    const existing: Partial<GithubInstallation> = {
      installationId: '7',
      accountLogin: 'acme',
      accountType: 'Organization',
      accountId: '1',
      deletedAt: null,
    };
    installationsRepo.findOne.mockResolvedValue(existing);

    await service.ingest({ ...baseInstallationPayload, action: 'deleted' });

    const saved = installationsRepo.save.mock.calls[0][0] as GithubInstallation;
    expect(saved.deletedAt).toBeInstanceOf(Date);
  });

  it('sets suspendedAt on "suspend" action', async () => {
    await service.ingest({
      ...baseInstallationPayload,
      action: 'suspend',
      installation: {
        ...baseInstallationPayload.installation,
        suspended_at: '2026-06-01T00:00:00Z',
      },
    });

    const saved = installationsRepo.save.mock.calls[0][0] as GithubInstallation;
    expect(saved.suspendedAt).toBeInstanceOf(Date);
    expect(saved.deletedAt).toBeNull();
  });

  it('clears suspendedAt on "unsuspend" action', async () => {
    const existing: Partial<GithubInstallation> = {
      installationId: '7',
      suspendedAt: new Date('2026-06-01'),
      deletedAt: null,
    };
    installationsRepo.findOne.mockResolvedValue(existing);

    await service.ingest({ ...baseInstallationPayload, action: 'unsuspend' });

    const saved = installationsRepo.save.mock.calls[0][0] as GithubInstallation;
    expect(saved.suspendedAt).toBeNull();
  });

  it('is a no-op when payload has no installation.id', async () => {
    await service.ingest({ action: 'created', installation: {} });

    expect(installationsRepo.save).not.toHaveBeenCalled();
  });

  it('swallows unique-constraint violations (concurrent ingestion)', async () => {
    installationsRepo.save.mockRejectedValue(makeUniqueViolationError());

    await expect(
      service.ingest({ ...baseInstallationPayload, action: 'created' }),
    ).resolves.toBeUndefined();
  });
});

