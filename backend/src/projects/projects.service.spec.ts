import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { GithubService } from '../github/github.service';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { Project } from './entities/project.entity';
import { ProjectStack } from './enums/project-stack.enum';
import { ProjectsService } from './projects.service';

describe('ProjectsService', () => {
  let service: ProjectsService;
  let mockRepo: {
    findOne: jest.Mock;
    find: jest.Mock;
    findAndCount: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
    remove: jest.Mock;
  };
  let githubService: { getRepo: jest.Mock; listUserRepos: jest.Mock };

  const owner: User = {
    id: 'owner-id',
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

  const githubRepo = {
    id: '123456789012345',
    name: 'opsintel',
    full_name: 'acme/opsintel',
    private: true,
    default_branch: 'main',
    language: 'TypeScript',
    pushed_at: '2026-01-01T00:00:00Z',
  };

  const project: Project = {
    id: 'project-id',
    name: 'opsintel',
    githubRepoId: githubRepo.id,
    githubRepoFullName: githubRepo.full_name,
    defaultBranch: 'main',
    isPrivate: true,
    stack: ProjectStack.UNKNOWN,
    lokiLabels: null,
    prometheusJob: null,
    ownerId: owner.id,
    owner,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    mockRepo = {
      findOne: jest.fn(),
      find: jest.fn(),
      findAndCount: jest.fn(),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn((entity) =>
        Promise.resolve({ ...project, ...entity, id: entity.id ?? 'project-id' }),
      ),
      remove: jest.fn().mockResolvedValue(undefined),
    };
    githubService = {
      getRepo: jest.fn().mockResolvedValue(githubRepo),
      listUserRepos: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProjectsService,
        { provide: getRepositoryToken(Project), useValue: mockRepo },
        { provide: GithubService, useValue: githubService },
      ],
    }).compile();

    service = module.get(ProjectsService);
  });

  describe('create', () => {
    it('creates a project from GitHub repo data, not the client payload', async () => {
      mockRepo.findOne.mockResolvedValue(null);

      const created = await service.create(owner, {
        githubRepoFullName: 'wrong/name',
      });

      expect(githubService.getRepo).toHaveBeenCalledWith(owner, 'wrong/name');
      expect(mockRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'opsintel',
          githubRepoId: githubRepo.id,
          githubRepoFullName: 'acme/opsintel',
          defaultBranch: 'main',
          isPrivate: true,
          stack: ProjectStack.UNKNOWN,
          ownerId: owner.id,
        }),
      );
      expect(created.githubRepoFullName).toBe('acme/opsintel');
    });

    it('rejects a duplicate repo for the same owner with 409', async () => {
      mockRepo.findOne.mockResolvedValue(project);

      await expect(
        service.create(owner, { githubRepoFullName: 'acme/opsintel' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(mockRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('ownership isolation', () => {
    it('returns 404 when fetching another user\'s project', async () => {
      mockRepo.findOne.mockResolvedValue(project);

      await expect(service.findOne(project.id, 'other-user')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('returns 404 when updating another user\'s project', async () => {
      mockRepo.findOne.mockResolvedValue(project);

      await expect(
        service.update(project.id, 'other-user', { name: 'hacked' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(mockRepo.save).not.toHaveBeenCalled();
    });

    it('returns 404 when deleting another user\'s project', async () => {
      mockRepo.findOne.mockResolvedValue(project);

      await expect(service.remove(project.id, 'other-user')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(mockRepo.remove).not.toHaveBeenCalled();
    });

    it('returns 404 when the project does not exist', async () => {
      mockRepo.findOne.mockResolvedValue(null);

      await expect(service.findOne('missing', owner.id)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('allows the owner to read their project', async () => {
      mockRepo.findOne.mockResolvedValue(project);

      await expect(service.findOne(project.id, owner.id)).resolves.toEqual(project);
    });
  });
});
