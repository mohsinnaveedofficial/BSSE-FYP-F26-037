import { OnboardingState } from './enums/onboarding-state.enum';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { Project } from './entities/project.entity';
import { ProjectMember } from './entities/project-member.entity';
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
  let mockMemberRepo: {
    findOne: jest.Mock;
    find: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
  let mockUserRepo: {
    findOne: jest.Mock;
    find: jest.Mock;
  };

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
    deployTargetType: null,
    rollbackWorkflowFile: null,
    healthUrl: null,
    stackDetection: null,
    onboardingState: OnboardingState.NOT_STARTED,
    onboardingBranch: null,
    onboardingPrNumber: null,
    onboardingPrUrl: null,
    onboardingStartedAt: null,
    onboardingFailureReason: null,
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

    mockMemberRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn((entity) => Promise.resolve({ id: 'member-id', ...entity })),
    };

    mockUserRepo = {
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProjectsService,
        { provide: getRepositoryToken(Project), useValue: mockRepo },
        { provide: getRepositoryToken(ProjectMember), useValue: mockMemberRepo },
        { provide: getRepositoryToken(User), useValue: mockUserRepo },
      ],
    }).compile();

    service = module.get(ProjectsService);
  });

  describe('create', () => {
    it('creates a project from GitHub repo metadata', async () => {
      mockRepo.findOne.mockResolvedValue(null);

      const created = await service.create(owner, { githubRepoFullName: 'acme/opsintel' }, githubRepo);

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
        service.create(owner, { githubRepoFullName: 'acme/opsintel' }, githubRepo),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(mockRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('telemetry scope', () => {
    const scoped = () => ({ ...project, prometheusJob: 'orders', lokiLabels: { app: 'orders' } });

    it('returns the stored Prometheus job and Loki labels from GET (findOne)', async () => {
      mockRepo.findOne.mockResolvedValue(scoped());
      await expect(service.findOne(project.id, owner.id)).resolves.toMatchObject({
        prometheusJob: 'orders',
        lokiLabels: { app: 'orders' },
      });
    });

    it('lets an admin set the Prometheus job and Loki labels', async () => {
      mockRepo.findOne.mockResolvedValue({ ...project });
      mockRepo.save.mockImplementation(async (entity) => entity);
      const saved = await service.update(
        project.id,
        owner.id,
        { prometheusJob: 'orders', lokiLabels: { app: 'orders' } },
        Role.ADMIN,
      );
      expect(saved).toMatchObject({ prometheusJob: 'orders', lokiLabels: { app: 'orders' } });
    });

    it('lets a super admin clear the scope with an empty job and empty labels', async () => {
      mockRepo.findOne.mockResolvedValue(scoped());
      mockRepo.save.mockImplementation(async (entity) => entity);
      const saved = await service.update(
        project.id,
        owner.id,
        { prometheusJob: '', lokiLabels: {} },
        Role.SUPER_ADMIN,
      );
      expect(saved).toMatchObject({ prometheusJob: null, lokiLabels: null });
    });

    it('refuses a member who changes the job or labels, and saves nothing', async () => {
      mockRepo.findOne.mockResolvedValue({ ...project });
      await expect(
        service.update(project.id, owner.id, { prometheusJob: 'orders' }, Role.TEAM_MEMBER),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.update(project.id, owner.id, { lokiLabels: { app: 'x' } }, Role.TEAM_MEMBER),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(mockRepo.save).not.toHaveBeenCalled();
    });

    it('refuses a member who clears the scope', async () => {
      mockRepo.findOne.mockResolvedValue(scoped());
      await expect(
        service.update(project.id, owner.id, { prometheusJob: null }, Role.TEAM_MEMBER),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('lets a member save other settings while the telemetry values stay the same', async () => {
      mockRepo.findOne.mockResolvedValue(scoped());
      mockRepo.save.mockImplementation(async (entity) => entity);
      const saved = await service.update(
        project.id,
        owner.id,
        { name: 'renamed', prometheusJob: 'orders', lokiLabels: { app: 'orders' } },
        Role.TEAM_MEMBER,
      );
      expect(saved).toMatchObject({ name: 'renamed', prometheusJob: 'orders' });
    });

    it.each([
      ['a job that can break out of the selector', { prometheusJob: 'x"} or vector(1) #' }],
      ['a label name with a dash', { lokiLabels: { 'bad-name': 'x' } }],
      ['a label value with a newline', { lokiLabels: { app: 'a\nb' } }],
      ['more than eight labels', { lokiLabels: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`l${i}`, 'v'])) }],
    ])('refuses %s with 400 before anything is saved', async (_name, dto) => {
      mockRepo.findOne.mockResolvedValue({ ...project });
      await expect(service.update(project.id, owner.id, dto, Role.ADMIN)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(mockRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('ownership isolation', () => {
    it("returns 404 when fetching another user's project", async () => {
      mockRepo.findOne.mockResolvedValue(project);

      await expect(service.findOne(project.id, 'other-user')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it("returns 404 when updating another user's project", async () => {
      mockRepo.findOne.mockResolvedValue(project);

      await expect(
        service.update(project.id, 'other-user', { name: 'hacked' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(mockRepo.save).not.toHaveBeenCalled();
    });

    it("returns 404 when deleting another user's project", async () => {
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

    it('allows a teammate in the same team to read the project', async () => {
      mockRepo.findOne.mockResolvedValue(project);
      mockUserRepo.findOne
        .mockResolvedValueOnce({ id: 'teammate-id', teamId: 'team-1' })
        .mockResolvedValueOnce({ id: owner.id, teamId: 'team-1' });

      await expect(service.findOne(project.id, 'teammate-id')).resolves.toEqual(project);
    });

    it('allows an explicit ProjectMember to read the project', async () => {
      mockRepo.findOne.mockResolvedValue(project);
      mockMemberRepo.findOne.mockResolvedValue({
        id: 'pm-1',
        projectId: project.id,
        userId: 'explicit-member',
        role: 'member',
      });

      await expect(service.findOne(project.id, 'explicit-member')).resolves.toEqual(project);
    });
  });
});
