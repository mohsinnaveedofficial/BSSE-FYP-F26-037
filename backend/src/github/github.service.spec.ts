import {
  HttpException,
  HttpStatus,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { UsersService } from '../users/users.service';
import { GithubService } from './github.service';

describe('GithubService', () => {
  let service: GithubService;
  let usersService: { getGithubAccessToken: jest.Mock };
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
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    usersService = {
      getGithubAccessToken: jest.fn().mockResolvedValue('gho_secret'),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GithubService,
        { provide: UsersService, useValue: usersService },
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

  it('returns 401 when the GitHub token is missing', async () => {
    usersService.getGithubAccessToken.mockResolvedValue(null);
    await expect(
      service.listUserRepos(user, { page: 1, perPage: 30 }),
    ).rejects.toMatchObject({
      message: 'GitHub token expired, please log in with GitHub again',
    });
    await expect(
      service.listUserRepos(user, { page: 1, perPage: 30 }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('returns 401 when GitHub reports an expired token', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Headers(),
    });
    await expect(service.getRepo(user, 'acme/opsintel')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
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
});
