import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Release } from '../github/entities/release.entity';
import { ProjectsService } from '../projects/projects.service';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { Incident } from './entities/incident.entity';
import { IncidentSeverity } from './enums/incident-severity.enum';
import { IncidentState } from './enums/incident-state.enum';
import { IncidentsController } from './incidents.controller';
import { IncidentsService } from './incidents.service';

describe('IncidentsController (Ownership Isolation)', () => {
  let controller: IncidentsController;
  let incidentsService: any;
  let projectsService: any;
  let releasesRepo: any;

  const owner: User = {
    id: 'user-owner',
    email: 'owner@example.com',
    password: 'hash',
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

  const otherUser: User = {
    id: 'user-other',
    email: 'other@example.com',
    password: 'hash',
    name: 'Other',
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

  const fakeIncident: Incident = {
    id: 'inc-123',
    projectId: 'proj-1',
    project: { id: 'proj-1', ownerId: 'user-owner' } as any,
    releaseId: 'rel-1',
    release: null as any,
    title: 'Error spike',
    state: IncidentState.SUSPECT_FOUND,
    severity: IncidentSeverity.HIGH,
    fingerprints: ['fp-1'],
    errorGroups: [],
    suspects: [],
    evidence: { reason: '5xx spike' } as any,
    detectedAt: new Date(),
    resolvedAt: null,
    timeline: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    incidentsService = {
      listForProject: jest.fn().mockImplementation(async (projId, userId) => {
        if (userId !== 'user-owner') {
          throw new NotFoundException('Project not found');
        }
        return {
          items: [fakeIncident],
          total: 1,
          page: 1,
          perPage: 30,
        };
      }),
      findOne: jest.fn().mockImplementation(async (id, userId) => {
        if (userId !== 'user-owner') {
          throw new NotFoundException('Incident not found');
        }
        return fakeIncident;
      }),
      updateState: jest
        .fn()
        .mockImplementation(async (id, userId, state, reason) => {
          if (userId !== 'user-owner') {
            throw new NotFoundException('Incident not found');
          }
          return { ...fakeIncident, state };
        }),
      runDetectionCheck: jest.fn().mockResolvedValue({
        status: 'SUCCESS',
        incidentCreated: true,
        incidentId: 'inc-123',
      }),
    };

    projectsService = {
      findOne: jest.fn().mockImplementation(async (projId, userId) => {
        if (userId !== 'user-owner') {
          throw new NotFoundException('Project not found');
        }
        return { id: projId, ownerId: 'user-owner' };
      }),
    };

    releasesRepo = {
      findOne: jest.fn().mockImplementation(async ({ where }) => {
        if (where.id === 'rel-1') {
          return {
            id: 'rel-1',
            projectId: 'proj-1',
            project: { id: 'proj-1', ownerId: 'user-owner' },
          };
        }
        return null;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [IncidentsController],
      providers: [
        { provide: IncidentsService, useValue: incidentsService },
        { provide: ProjectsService, useValue: projectsService },
        { provide: getRepositoryToken(Release), useValue: releasesRepo },
      ],
    }).compile();

    controller = module.get(IncidentsController);
  });

  describe('GET /projects/:id/incidents', () => {
    it('allows owner to list incidents', async () => {
      const res = await controller.listForProject(owner, 'proj-1', {
        page: 1,
        perPage: 10,
      });
      expect(res.items).toHaveLength(1);
      expect(res.total).toBe(1);
    });

    it('returns 404 for another user accessing the project incidents', async () => {
      await expect(
        controller.listForProject(otherUser, 'proj-1', {}),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('GET /incidents/:id', () => {
    it('allows owner to view incident details', async () => {
      const res = await controller.findOne(owner, 'inc-123');
      expect(res.id).toBe('inc-123');
    });

    it('returns 404 when another user attempts to view incident', async () => {
      await expect(
        controller.findOne(otherUser, 'inc-123'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('PATCH /incidents/:id/state', () => {
    it('allows owner to update incident state (e.g. DISMISSED)', async () => {
      const res = await controller.updateState(owner, 'inc-123', {
        state: IncidentState.DISMISSED,
        reason: 'Known test deploy',
      });
      expect(res.state).toBe(IncidentState.DISMISSED);
    });

    it('returns 404 when another user attempts to update incident state', async () => {
      await expect(
        controller.updateState(otherUser, 'inc-123', {
          state: IncidentState.DISMISSED,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('POST /releases/:id/check', () => {
    it('allows owner to manually trigger detection check for their release', async () => {
      const res = await controller.triggerManualCheck(owner, 'rel-1');
      expect(res.status).toBe('SUCCESS');
      expect(res.incidentCreated).toBe(true);
    });

    it('returns 404 when another user attempts to check release', async () => {
      await expect(
        controller.triggerManualCheck(otherUser, 'rel-1'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
