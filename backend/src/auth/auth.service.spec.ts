import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from './auth.constants';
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

  const mockUser: User = {
    id: 'user-id-123',
    email: 'test@example.com',
    password: 'hashed-password',
    name: 'Test User',
    role: Role.TEAM_MEMBER,
    isEmailVerified: true,
    hashedRefreshToken: null,
    githubAccessTokenEncrypted: null,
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
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('mocked-token'),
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
      ],
    }).compile();

    authService = module.get<AuthService>(AuthService);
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

