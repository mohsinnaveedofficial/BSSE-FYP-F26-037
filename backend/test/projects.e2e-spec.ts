jest.mock('@nestjs/typeorm', () => {
  const { Inject } = jest.requireActual('@nestjs/common');
  return {
    InjectRepository: (entity: { name: string }) =>
      Inject(`${entity.name}Repository`),
    getRepositoryToken: (entity: { name: string }) => `${entity.name}Repository`,
  };
});

import {
  INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { GithubService } from '../src/github/github.service';
import { GithubController } from '../src/github/github.controller';
import { Project } from '../src/projects/entities/project.entity';
import { ProjectStack } from '../src/projects/enums/project-stack.enum';
import { ProjectsController } from '../src/projects/projects.controller';
import { ProjectsService } from '../src/projects/projects.service';
import { User } from '../src/users/entities/user.entity';
import { Role } from '../src/users/enums/role.enum';

describe('Projects (e2e)', () => {
  let app: INestApplication;
  let authenticated = true;
  const ownerId = '11111111-1111-1111-1111-111111111111';
  const otherProjectId = '22222222-2222-2222-2222-222222222222';
  const ownProjectId = '33333333-3333-3333-3333-333333333333';

  const currentUser: User = {
    id: ownerId,
    email: 'owner@example.com',
    password: 'hashed',
    name: 'Owner',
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

  const ownProject: Partial<Project> = {
    id: ownProjectId,
    name: 'opsintel',
    githubRepoId: '99',
    githubRepoFullName: 'acme/opsintel',
    defaultBranch: 'main',
    isPrivate: true,
    stack: ProjectStack.UNKNOWN,
    lokiLabels: null,
    prometheusJob: null,
    ownerId,
  };

  const foreignProject: Partial<Project> = {
    ...ownProject,
    id: otherProjectId,
    ownerId: '99999999-9999-9999-9999-999999999999',
  };

  const mockGithub = {
    listUserRepos: jest.fn(),
    getRepo: jest.fn(),
  };

  const mockRepo = {
    findOne: jest.fn(),
    find: jest.fn(),
    findAndCount: jest.fn(),
    create: jest.fn((data) => ({ ...ownProject, ...data })),
    save: jest.fn((entity) => Promise.resolve({ ...ownProject, ...entity })),
    remove: jest.fn().mockResolvedValue(undefined),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [ProjectsController, GithubController],
      providers: [
        ProjectsService,
        { provide: GithubService, useValue: mockGithub },
        { provide: getRepositoryToken(Project), useValue: mockRepo },
        {
          provide: APP_GUARD,
          useValue: {
            canActivate: (context: {
              switchToHttp: () => { getRequest: () => { user?: User } };
            }) => {
              if (!authenticated) {
                throw new UnauthorizedException();
              }
              context.switchToHttp().getRequest().user = currentUser;
              return true;
            },
          },
        },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    authenticated = true;
    jest.clearAllMocks();
    mockGithub.listUserRepos.mockResolvedValue([
      {
        id: '99',
        name: 'opsintel',
        full_name: 'acme/opsintel',
        private: true,
        default_branch: 'main',
        language: 'TypeScript',
        pushed_at: '2026-01-01T00:00:00Z',
      },
      {
        id: '100',
        name: 'other',
        full_name: 'acme/other',
        private: false,
        default_branch: 'main',
        language: 'Python',
        pushed_at: '2026-01-02T00:00:00Z',
      },
    ]);
    mockGithub.getRepo.mockResolvedValue({
      id: '99',
      name: 'opsintel',
      full_name: 'acme/opsintel',
      private: true,
      default_branch: 'main',
      language: 'TypeScript',
      pushed_at: '2026-01-01T00:00:00Z',
    });
    mockRepo.find.mockResolvedValue([{ githubRepoId: '99' }]);
    mockRepo.findOne.mockResolvedValue(null);
    mockRepo.findAndCount.mockResolvedValue([[ownProject], 1]);
  });

  it('GET /github/repos flags already connected repositories', async () => {
    const res = await request(app.getHttpServer()).get('/github/repos').expect(200);
    expect(res.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ full_name: 'acme/opsintel', connected: true }),
        expect.objectContaining({ full_name: 'acme/other', connected: false }),
      ]),
    );
    expect(mockGithub.listUserRepos).toHaveBeenCalled();
  });

  it('POST /projects creates from GitHub metadata', async () => {
    const res = await request(app.getHttpServer())
      .post('/projects')
      .send({ githubRepoFullName: 'acme/opsintel' })
      .expect(201);

    expect(mockGithub.getRepo).toHaveBeenCalledWith(
      expect.objectContaining({ id: ownerId }),
      'acme/opsintel',
    );
    expect(res.body.githubRepoFullName).toBe('acme/opsintel');
    expect(res.body.githubRepoId).toBe('99');
  });

  it('POST /projects returns 409 for duplicates', async () => {
    mockRepo.findOne.mockResolvedValue(ownProject);
    await request(app.getHttpServer())
      .post('/projects')
      .send({ githubRepoFullName: 'acme/opsintel' })
      .expect(409);
  });

  it('POST /projects rejects unknown fields', async () => {
    await request(app.getHttpServer())
      .post('/projects')
      .send({ githubRepoFullName: 'acme/opsintel', stack: 'NESTJS' })
      .expect(400);
  });

  it('GET /projects lists the current user\'s projects', async () => {
    const res = await request(app.getHttpServer()).get('/projects').expect(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].id).toBe(ownProjectId);
    expect(mockRepo.findAndCount).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ownerId },
      }),
    );
  });

  it('GET /projects/:id returns 404 for another user\'s project', async () => {
    mockRepo.findOne.mockResolvedValue(foreignProject);
    await request(app.getHttpServer())
      .get(`/projects/${otherProjectId}`)
      .expect(404);
  });

  it('PATCH /projects/:id updates only whitelisted fields', async () => {
    mockRepo.findOne.mockResolvedValue({ ...ownProject });
    const res = await request(app.getHttpServer())
      .patch(`/projects/${ownProjectId}`)
      .send({
        name: 'OpsIntel API',
        stack: 'NESTJS',
        prometheusJob: 'opsintel-api',
        lokiLabels: { app: 'opsintel' },
      })
      .expect(200);
    expect(res.body.name).toBe('OpsIntel API');
    expect(res.body.stack).toBe('NESTJS');
  });

  it('PATCH /projects/:id rejects non-whitelisted fields', async () => {
    await request(app.getHttpServer())
      .patch(`/projects/${ownProjectId}`)
      .send({ githubRepoId: 'hacked' })
      .expect(400);
  });

  it('DELETE /projects/:id returns 204 for the owner', async () => {
    mockRepo.findOne.mockResolvedValue({ ...ownProject });
    await request(app.getHttpServer())
      .delete(`/projects/${ownProjectId}`)
      .expect(204);
  });

  it('rejects unauthenticated requests', async () => {
    authenticated = false;
    await request(app.getHttpServer()).get('/projects').expect(401);
  });
});
