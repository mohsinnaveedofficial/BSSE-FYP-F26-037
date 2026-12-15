import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { MailService } from '../auth/mail.service';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { UsersService } from '../users/users.service';
import { TeamInvitation } from './entities/team-invitation.entity';
import { Team } from './entities/team.entity';
import { TeamsService } from './teams.service';

describe('TeamsService', () => {
  let service: TeamsService;
  let teamsRepo: Record<string, jest.Mock>;
  let invitationsRepo: Record<string, jest.Mock>;
  let usersService: Record<string, jest.Mock>;
  let mailService: { sendMail: jest.Mock };

  const admin: User = {
    id: 'admin-1',
    email: 'admin@example.com',
    password: 'x',
    name: 'Dana Kovac',
    role: Role.ADMIN,
    isEmailVerified: true,
    teamId: 'team-1',
    githubId: null,
    githubLogin: null,
    hashedRefreshToken: null,
    githubAccessTokenEncrypted: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const team: Team = {
    id: 'team-1',
    name: 'Acme',
    ownerId: admin.id,
    onboardingCompletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    teamsRepo = {
      findOne: jest.fn().mockResolvedValue(team),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn((data) => Promise.resolve({ id: 'team-new', ...data })),
    };
    invitationsRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn(),
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn((data) => Promise.resolve({ id: 'inv-1', ...data })),
      delete: jest.fn().mockResolvedValue({ affected: 0 }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    usersService = {
      findByEmail: jest.fn().mockResolvedValue(null),
      findById: jest.fn().mockResolvedValue(admin),
      findByTeam: jest.fn().mockResolvedValue([admin]),
      assignTeam: jest.fn((id, teamId, role) =>
        Promise.resolve({ ...admin, id, teamId, role }),
      ),
    };
    mailService = { sendMail: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TeamsService,
        { provide: getRepositoryToken(Team), useValue: teamsRepo },
        { provide: getRepositoryToken(TeamInvitation), useValue: invitationsRepo },
        { provide: UsersService, useValue: usersService },
        { provide: MailService, useValue: mailService },
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue('https://app.example/') },
        },
      ],
    }).compile();
    service = module.get(TeamsService);
  });

  it('makes the signer-up admin of a new team named after them', async () => {
    const fresh = { ...admin, role: Role.TEAM_MEMBER, teamId: null };
    const { user } = await service.createForOwner(fresh);
    expect(teamsRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Dana's team", ownerId: admin.id }),
    );
    expect(user.role).toBe(Role.ADMIN);
  });

  it('gives platform owners no team', async () => {
    const owner = { ...admin, role: Role.SUPER_ADMIN, teamId: null };
    const { team, user } = await service.createForOwner(owner);
    expect(team).toBeNull();
    expect(user.role).toBe(Role.SUPER_ADMIN);
    expect(teamsRepo.create).not.toHaveBeenCalled();
  });

  describe('invite', () => {
    it('stores only a hash of the token and emails a link containing the raw token', async () => {
      await service.invite(admin, ' New@Example.com ');

      const saved = invitationsRepo.create.mock.calls[0][0];
      expect(saved.email).toBe('new@example.com');
      expect(saved.role).toBe(Role.TEAM_MEMBER);
      expect(saved.tokenHash).toMatch(/^[a-f0-9]{64}$/);

      const [to, subject, text, options] = mailService.sendMail.mock.calls[0];
      expect(to).toBe('new@example.com');
      expect(subject).toContain('Acme');
      const rawToken = /token=([a-f0-9]{64})/.exec(text)?.[1];
      expect(rawToken).toBeDefined();
      expect(createHash('sha256').update(rawToken!).digest('hex')).toBe(saved.tokenHash);
      expect(text).toContain('https://app.example/accept-invite?token=');
      expect(options.html).toContain('Accept invitation');
    });

    it('replaces an earlier pending invitation for the same email', async () => {
      await service.invite(admin, 'new@example.com');
      expect(invitationsRepo.delete).toHaveBeenCalledWith(
        expect.objectContaining({ teamId: team.id, email: 'new@example.com' }),
      );
    });

    it('refuses to invite an email that already has an account', async () => {
      usersService.findByEmail.mockResolvedValue({ ...admin, id: 'x', teamId: 'other' });
      await expect(service.invite(admin, 'taken@example.com')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(mailService.sendMail).not.toHaveBeenCalled();
    });

    it('refuses self-invites', async () => {
      await expect(service.invite(admin, admin.email)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('consumeInvitation', () => {
    it('rejects unknown or expired tokens', async () => {
      invitationsRepo.findOne.mockResolvedValue(null);
      await expect(service.consumeInvitation('a'.repeat(64))).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('can only be redeemed once', async () => {
      invitationsRepo.findOne.mockResolvedValue({ id: 'inv-1', teamId: team.id });
      invitationsRepo.update.mockResolvedValue({ affected: 0 });
      await expect(service.consumeInvitation('a'.repeat(64))).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  it('only lets admins with a team manage it', () => {
    expect(() => service.assertTeamAdmin({ ...admin, role: Role.TEAM_MEMBER })).toThrow(
      ForbiddenException,
    );
    expect(() => service.assertTeamAdmin(admin)).not.toThrow();
  });
});
