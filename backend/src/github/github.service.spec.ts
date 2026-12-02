import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { UsersService } from '../users/users.service';
import { GithubInstallation } from './entities/github-installation.entity';
import {
  GITHUB_NOT_CONNECTED,
  GITHUB_TOKEN_REVOKED,
  GithubService,
} from './github.service';

describe('GithubService', () => {
  let service: GithubService;
  let usersService: {
    getGithubAccessToken: jest.Mock;
    clearGithubAccessToken: jest.Mock;
  };
  let installationsRepo: { find: jest.Mock };
  const originalFetch = global.fetch;

  const user: User = {
    id: 'user-1',
    email: 'dev@example.com',
    password: 'hashed',
    name: 'Dev',
    role: Role.TEAM_MEMBER,
    isEmailVerified: true,
    hashedRefreshToken: null,
    githubAccessTokenEncrypted: null,
    teamId: null,
    githubId: null,
    githubLogin: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    usersService = {
      getGithubAccessToken: jest.fn().mockResolvedValue('gho_secret'),
      clearGithubAccessToken: jest.fn().mockResolvedValue(undefined),
    };
    installationsRepo = { find: jest.fn().mockResolvedValue([]) };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GithubService,
        { provide: UsersService, useValue: usersService },
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue('opsintel-app') },
        },
        {
          provide: getRepositoryToken(GithubInstallation),
          useValue: installationsRepo,
        },
      ],
    }).compile();
    service = module.get(GithubService);
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('lists repos from GitHub and maps bigint ids to strings', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        '[{"id": 9007199254740993, "name": "opsintel", "full_name": "acme/opsintel", "private": true, "default_branch": "main", "language": "TypeScript", "pushed_at": "2026-01-01T00:00:00Z"}]',
    });

    const repos = await service.listUserRepos(user, { page: 1, perPage: 30 });
    expect(repos[0].id).toBe('9007199254740993');
    expect(repos[0].full_name).toBe('acme/opsintel');
    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/user/repos?'),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer gho_secret',
        }),
      }),
    );
  });

  it('returns 403 GITHUB_NOT_CONNECTED (not 401) when GitHub was never linked', async () => {
    usersService.getGithubAccessToken.mockResolvedValue(null);
    const error = await service
      .listUserRepos(user, { page: 1, perPage: 30 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getResponse()).toMatchObject({
      error: GITHUB_NOT_CONNECTED,
    });
  });

  it('clears the stored token and returns 403 when GitHub rejects it', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Headers(),
    });
    const error = await service
      .getRepo(user, 'acme/opsintel')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getResponse()).toMatchObject({
      error: GITHUB_TOKEN_REVOKED,
    });
    expect(usersService.clearGithubAccessToken).toHaveBeenCalledWith(user.id);
  });

  it('returns 429 when GitHub rate-limits the request', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 403,
      headers: new Headers({ 'x-ratelimit-remaining': '0' }),
    });
    await expect(service.getRepo(user, 'acme/opsintel')).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });
    await expect(service.getRepo(user, 'acme/opsintel')).rejects.toBeInstanceOf(
      HttpException,
    );
  });

  it('returns 404 when the repo is missing or inaccessible', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      headers: new Headers(),
    });
    await expect(service.getRepo(user, 'acme/missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  describe('getInstallationStatus', () => {
    it('matches installations on the user account or their orgs', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => '[{"login": "Acme"}]',
      });
      installationsRepo.find.mockResolvedValue([
        {
          installationId: '1',
          accountLogin: 'acme',
          accountType: 'Organization',
          repositorySelection: 'all',
          suspendedAt: null,
        },
        {
          installationId: '2',
          accountLogin: 'someone-else',
          accountType: 'User',
          repositorySelection: 'all',
          suspendedAt: null,
        },
      ]);

      const status = await service.getInstallationStatus({
        ...user,
        githubLogin: 'dev',
      });

      expect(status.installed).toBe(true);
      expect(status.installations.map((i) => i.installationId)).toEqual(['1']);
      expect(status.installUrl).toBe(
        'https://github.com/apps/opsintel-app/installations/new',
      );
    });

    it('reports not connected without calling GitHub when no token is stored', async () => {
      usersService.getGithubAccessToken.mockResolvedValue(null);
      global.fetch = jest.fn();
      const status = await service.getInstallationStatus(user);
      expect(status).toMatchObject({ connected: false, installed: false });
      expect(global.fetch).not.toHaveBeenCalled();
    });
  });
});
