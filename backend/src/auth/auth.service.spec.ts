import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { AuthService, safeReturnTo } from './auth.service';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from './auth.constants';
import { TeamsService } from '../teams/teams.service';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { UsersService } from '../users/users.service';
import { OtpService } from './otp.service';

describe('AuthService', () => {
  let authService: AuthService;
  let usersService: Partial<UsersService>;
  let jwtService: Partial<JwtService>;
  let configService: Partial<ConfigService>;
  let otpService: Partial<OtpService>;
  let teamsService: Record<string, jest.Mock>;

  const mockUser: User = {
    id: 'user-id-123',
    email: 'test@example.com',
    password: 'hashed-password',
    name: 'Test User',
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
      findByEmail: jest.fn(),
      create: jest.fn(),
      setRefreshToken: jest.fn().mockResolvedValue(undefined),
      validateRefreshToken: jest.fn(),
      markEmailVerified: jest.fn().mockResolvedValue(mockUser),
      updatePassword: jest.fn().mockResolvedValue(undefined),
      createInvited: jest.fn(),
      hasGithubAccessToken: jest.fn().mockResolvedValue(false),
    };

    teamsService = {
      createForOwner: jest.fn().mockResolvedValue({ team: {}, user: mockUser }),
      ensureTeam: jest.fn(),
      previewInvitation: jest.fn().mockResolvedValue({
        email: 'new@example.com',
        teamName: 'T',
        inviterName: 'A',
        expiresAt: new Date(),
      }),
      consumeInvitation: jest.fn(),
      toSummary: jest.fn((team) => team),
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('mocked-token'),
      verify: jest.fn(),
    };

    otpService = {
      generateAndSendOtp: jest.fn().mockResolvedValue(undefined),
      verifyOtp: jest.fn().mockResolvedValue(true),
    };

    configService = {
      get: jest.fn((key: string) => {
        if (key === 'JWT_ACCESS_EXPIRES_IN') return '15m';
        if (key === 'JWT_REFRESH_EXPIRES_IN') return '7d';
        return undefined;
      }),
      getOrThrow: jest.fn((key: string) => {
        if (key === 'JWT_ACCESS_SECRET') return 'access-secret';
        if (key === 'JWT_REFRESH_SECRET') return 'refresh-secret';
        return 'secret';
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: usersService },
        { provide: JwtService, useValue: jwtService },
        { provide: ConfigService, useValue: configService },
        { provide: OtpService, useValue: otpService },
        { provide: TeamsService, useValue: teamsService },
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
  });

  describe('register', () => {
    it('creates a team for the new account so the signer-up is its admin', async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(null);
      (usersService.create as jest.Mock).mockResolvedValue(mockUser);

      await authService.register({
        email: mockUser.email,
        name: mockUser.name,
        password: 'Password1!',
      });

      expect(teamsService.createForOwner).toHaveBeenCalledWith(mockUser);
      expect(otpService.generateAndSendOtp).toHaveBeenCalled();
    });

    it('rejects an email that is already registered', async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(mockUser);
      await expect(
        authService.register({
          email: mockUser.email,
          name: 'x',
          password: 'Password1!',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(teamsService.createForOwner).not.toHaveBeenCalled();
    });
  });

  describe('acceptInvitation', () => {
    const token = 'a'.repeat(64);

    it('creates a verified team member and signs them in', async () => {
      const mockRes: any = { cookie: jest.fn() };
      (usersService.findByEmail as jest.Mock).mockResolvedValue(null);
      (teamsService.consumeInvitation as jest.Mock).mockResolvedValue({
        email: 'new@example.com',
        teamId: 'team-1',
        role: Role.TEAM_MEMBER,
      });
      const member = { ...mockUser, id: 'member-1', teamId: 'team-1' };
      (usersService.createInvited as jest.Mock).mockResolvedValue(member);

      const result = await authService.acceptInvitation(
        { token, name: ' New Person ', password: 'Password1!' },
        mockRes,
      );

      expect(usersService.createInvited).toHaveBeenCalledWith({
        email: 'new@example.com',
        name: 'New Person',
        password: 'Password1!',
        teamId: 'team-1',
        role: Role.TEAM_MEMBER,
      });
      expect(result).toBe(member);
      expect(mockRes.cookie).toHaveBeenCalledTimes(2);
    });

    it('does not consume the invitation when the email already has an account', async () => {
      (usersService.findByEmail as jest.Mock).mockResolvedValue(mockUser);
      await expect(
        authService.acceptInvitation(
          { token, name: 'X Y', password: 'Password1!' },
          { cookie: jest.fn() } as any,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(teamsService.consumeInvitation).not.toHaveBeenCalled();
    });
  });

  describe('getProfile', () => {
    it('flags onboarding for an admin whose team has not finished it', async () => {
      const admin = { ...mockUser, role: Role.ADMIN, teamId: 'team-1' };
      (teamsService.ensureTeam as jest.Mock).mockResolvedValue({
        user: admin,
        team: { id: 'team-1', name: 'T', ownerId: admin.id, onboardingCompletedAt: null },
      });
      const profile = await authService.getProfile(admin);
      expect(profile.needsOnboarding).toBe(true);
      expect(profile.isTeamOwner).toBe(true);
      expect(profile.github.connected).toBe(false);
    });

    it('never sends team members to onboarding', async () => {
      const member = { ...mockUser, role: Role.TEAM_MEMBER, teamId: 'team-1' };
      (teamsService.ensureTeam as jest.Mock).mockResolvedValue({
        user: member,
        team: { id: 'team-1', name: 'T', ownerId: 'admin', onboardingCompletedAt: null },
      });
      const profile = await authService.getProfile(member);
      expect(profile.needsOnboarding).toBe(false);
    });
  });

  describe('GitHub link state', () => {
    it('round-trips the user id and return path', () => {
      (jwtService.verify as jest.Mock).mockReturnValue({
        sub: 'user-id-123',
        purpose: 'github-link',
        returnTo: '/onboarding',
      });
      expect(authService.verifyGithubLinkState('signed')).toEqual({
        userId: 'user-id-123',
        returnTo: '/onboarding',
      });
    });

    it('rejects tokens minted for a different purpose', () => {
      (jwtService.verify as jest.Mock).mockReturnValue({ sub: 'u', purpose: 'access' });
      expect(authService.verifyGithubLinkState('signed')).toBeNull();
    });
  });

  describe('safeReturnTo', () => {
    it.each([
      [undefined, '/dashboard'],
      ['https://evil.example', '/dashboard'],
      ['//evil.example', '/dashboard'],
      ['/\\evil.example', '/dashboard'],
      ['/onboarding?step=2', '/onboarding?step=2'],
    ])('maps %p to %p', (input, expected) => {
      expect(safeReturnTo(input)).toBe(expected);
    });
  });

  describe('login', () => {
    it('should generate tokens, set refresh token in DB, and set cookies', async () => {
      const mockRes: any = {
        cookie: jest.fn(),
      };

      const result = await authService.login(mockUser, mockRes);

      expect(result).toBe(mockUser);
      expect(usersService.setRefreshToken).toHaveBeenCalledWith(
        mockUser.id,
        'mocked-token',
      );
      expect(mockRes.cookie).toHaveBeenCalledWith(
        ACCESS_TOKEN_COOKIE,
        'mocked-token',
        expect.objectContaining({ httpOnly: true }),
      );
      expect(mockRes.cookie).toHaveBeenCalledWith(
        REFRESH_TOKEN_COOKIE,
        'mocked-token',
        expect.objectContaining({ httpOnly: true, path: '/auth/refresh' }),
      );
    });
  });

  describe('refreshTokens (Rotation)', () => {
    it('should rotate refresh token in DB and issue new cookies', async () => {
      const mockRes: any = {
        cookie: jest.fn(),
      };

      (usersService.validateRefreshToken as jest.Mock).mockResolvedValue(mockUser);

      const result = await authService.refreshTokens(
        mockUser.id,
        'incoming-refresh-token',
        mockRes,
      );

      expect(result).toBe(mockUser);
      expect(usersService.validateRefreshToken).toHaveBeenCalledWith(
        mockUser.id,
        'incoming-refresh-token',
      );
      expect(usersService.setRefreshToken).toHaveBeenCalledWith(
        mockUser.id,
        'mocked-token',
      );
      expect(mockRes.cookie).toHaveBeenCalledTimes(2);
    });

    it('should throw UnauthorizedException if refresh token is invalid', async () => {
      const mockRes: any = { cookie: jest.fn() };
      (usersService.validateRefreshToken as jest.Mock).mockResolvedValue(null);

      await expect(
        authService.refreshTokens(mockUser.id, 'invalid-token', mockRes),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('logout', () => {
    it('should clear refresh token in db and clear cookies', async () => {
      const mockRes: any = {
        clearCookie: jest.fn(),
      };

      const result = await authService.logout(mockUser.id, mockRes);

      expect(usersService.setRefreshToken).toHaveBeenCalledWith(mockUser.id, null);
      expect(mockRes.clearCookie).toHaveBeenCalledWith(
        ACCESS_TOKEN_COOKIE,
        expect.anything(),
      );
      expect(mockRes.clearCookie).toHaveBeenCalledWith(
        REFRESH_TOKEN_COOKIE,
        expect.anything(),
      );
      expect(result).toEqual({ message: 'Logged out' });
    });
  });
});

