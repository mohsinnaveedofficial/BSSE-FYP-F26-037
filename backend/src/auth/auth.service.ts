import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { CookieOptions, Response } from 'express';
import { AcceptInvitationDto } from '../teams/dto/team.dto';
import { TeamSummary, TeamsService } from '../teams/teams.service';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { UsersService } from '../users/users.service';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from './auth.constants';
import { LoginOtpDto } from './dto/login-otp.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailOtpDto } from './dto/verify-email-otp.dto';
import { OtpType } from './entities/otp.entity';
import { OtpService } from './otp.service';

const GITHUB_LINK_PURPOSE = 'github-link';

export type AuthProfile = {
  id: string;
  email: string;
  name: string;
  role: Role;
  isEmailVerified: boolean;
  createdAt: Date;
  /** Null for platform owners (super_admin), who have no workspace. */
  team: TeamSummary | null;
  isTeamOwner: boolean;
  github: { connected: boolean; login: string | null };
  needsOnboarding: boolean;
};

/** Only allow same-app relative paths, so redirects can't leave the frontend. */
export function safeReturnTo(path: string | undefined): string {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
    return '/dashboard';
  }
  return path;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly otpService: OtpService,
    private readonly teamsService: TeamsService,
  ) { }

  /**
   * What the frontend needs to render the signed-in shell: the account, its
   * team, whether GitHub is linked, and whether the admin still has to finish
   * onboarding. Accounts created before teams existed get a team here.
   */
  async getProfile(current: User): Promise<AuthProfile> {
    const { team, user } = await this.teamsService.ensureTeam(current);
    const githubConnected = await this.usersService.hasGithubAccessToken(
      user.id,
    );
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      isEmailVerified: user.isEmailVerified,
      createdAt: user.createdAt,
      team: team ? this.teamsService.toSummary(team) : null,
      isTeamOwner: team ? team.ownerId === user.id : false,
      github: { connected: githubConnected, login: user.githubLogin ?? null },
      // Only team admins run onboarding. Platform owners have no workspace.
      needsOnboarding: user.role === Role.ADMIN && !team?.onboardingCompletedAt,
    };
  }

  async previewInvitation(token: string) {
    return this.teamsService.previewInvitation(token);
  }

  async acceptInvitation(dto: AcceptInvitationDto, res: Response): Promise<User> {
    const preview = await this.teamsService.previewInvitation(dto.token);
    if (await this.usersService.findByEmail(preview.email)) {
      throw new ConflictException(
        'An account already exists for this email. Sign in instead.',
      );
    }
    const invitation = await this.teamsService.consumeInvitation(dto.token);
    const user = await this.usersService.createInvited({
      email: invitation.email,
      name: dto.name.trim(),
      password: dto.password,
      teamId: invitation.teamId,
      role: invitation.role,
    });
    return this.login(user, res);
  }

  /**
   * Signed, short-lived `state` for linking GitHub to the signed-in account.
   * The callback only links when the state's user matches the session cookie.
   */
  createGithubLinkState(userId: string, returnTo?: string): string {
    return this.jwtService.sign(
      { sub: userId, purpose: GITHUB_LINK_PURPOSE, returnTo: safeReturnTo(returnTo) },
      {
        secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
        expiresIn: '10m',
      },
    );
  }

  verifyGithubLinkState(
    state: string | undefined,
  ): { userId: string; returnTo: string } | null {
    if (!state) {
      return null;
    }
    try {
      const payload = this.jwtService.verify<{
        sub: string;
        purpose: string;
        returnTo?: string;
      }>(state, {
        secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
      });
      if (payload.purpose !== GITHUB_LINK_PURPOSE || !payload.sub) {
        return null;
      }
      return { userId: payload.sub, returnTo: safeReturnTo(payload.returnTo) };
    } catch {
      return null;
    }
  }

  /** Reads the user id from the access-token cookie without failing. */
  sessionUserId(accessToken: string | undefined): string | null {
    if (!accessToken) {
      return null;
    }
    try {
      const payload = this.jwtService.verify<{ sub: string }>(accessToken, {
        secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
      });
      return payload.sub ?? null;
    } catch {
      return null;
    }
  }

  frontendUrl(path = '/'): string {
    const base = (
      this.configService.get<string>('FRONTEND_URL') ?? 'http://localhost:3000'
    ).replace(/\/+$/, '');
    return `${base}${safeReturnTo(path)}`;
  }

  async validateUser(email: string, password: string): Promise<User | null> {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      return null;
    }
    const matches = await bcrypt.compare(password, user.password);
    if (!matches) {
      return null;
    }
    if (!user.isEmailVerified) {
      throw new UnauthorizedException('Please verify your email before logging in');
    }
    return user;
  }

  async register(
    dto: RegisterDto,
  ): Promise<{ message: string; email: string }> {
    const existing = await this.usersService.findByEmail(dto.email);
    if (existing) {
      throw new ConflictException('Email already in use');
    }
    const user = await this.usersService.create(dto);
    await this.teamsService.createForOwner(user);
    await this.otpService.generateAndSendOtp(
      user.email,
      OtpType.EMAIL_VERIFICATION,
    );
    return {
      message: 'Verification OTP sent to your email. Please verify to complete login.',
      email: user.email,
    };
  }

  async verifyEmailOtp(dto: VerifyEmailOtpDto, res: Response): Promise<User> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      throw new BadRequestException('Invalid email or OTP');
    }

    const isValid = await this.otpService.verifyOtp(
      dto.email,
      dto.otp,
      OtpType.EMAIL_VERIFICATION,
    );
    if (!isValid) {
      throw new BadRequestException('Invalid or expired verification OTP');
    }

    const verifiedUser = await this.usersService.markEmailVerified(user.id);
    return this.login(verifiedUser, res);
  }

  async resendVerificationOtp(
    email: string,
  ): Promise<{ message: string }> {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      return { message: 'If the email exists, a verification OTP has been sent' };
    }
    if (user.isEmailVerified) {
      throw new BadRequestException('Email is already verified');
    }
    await this.otpService.generateAndSendOtp(
      user.email,
      OtpType.EMAIL_VERIFICATION,
    );
    return { message: 'Verification OTP has been resent' };
  }

  async sendLoginOtp(email: string): Promise<{ message: string }> {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (!user.isEmailVerified) {
      throw new UnauthorizedException('Please verify your email before logging in');
    }

    await this.otpService.generateAndSendOtp(user.email, OtpType.LOGIN);
    return { message: 'Login OTP sent to your email' };
  }

  async loginWithOtp(dto: LoginOtpDto, res: Response): Promise<User> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      throw new UnauthorizedException('Invalid email or OTP');
    }

    const isValid = await this.otpService.verifyOtp(
      dto.email,
      dto.otp,
      OtpType.LOGIN,
    );
    if (!isValid) {
      throw new UnauthorizedException('Invalid or expired OTP');
    }

    return this.login(user, res);
  }

  async forgotPassword(email: string): Promise<{ message: string }> {
    const user = await this.usersService.findByEmail(email);
    if (user) {
      await this.otpService.generateAndSendOtp(
        user.email,
        OtpType.PASSWORD_RESET,
      );
    }
    return { message: 'If the email exists, a password reset OTP has been sent' };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      throw new BadRequestException('Invalid email or OTP');
    }

    const isValid = await this.otpService.verifyOtp(
      dto.email,
      dto.otp,
      OtpType.PASSWORD_RESET,
    );
    if (!isValid) {
      throw new BadRequestException('Invalid or expired OTP');
    }

    await this.usersService.updatePassword(user.id, dto.newPassword);
    return { message: 'Password has been reset successfully. Please log in.' };
  }

  async login(user: User, res: Response): Promise<User> {
    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const { accessToken, refreshToken } = await this.generateTokens(user);

    await this.usersService.setRefreshToken(user.id, refreshToken);

    res.cookie(ACCESS_TOKEN_COOKIE, accessToken, this.accessCookieOptions());
    res.cookie(REFRESH_TOKEN_COOKIE, refreshToken, this.refreshCookieOptions());

    return user;
  }

  async refreshTokens(
    userId: string,
    rawRefreshToken: string,
    res: Response,
  ): Promise<User> {
    const user = await this.usersService.validateRefreshToken(
      userId,
      rawRefreshToken,
    );
    if (!user) {
      throw new UnauthorizedException('Refresh token is invalid or expired');
    }

    const { accessToken, refreshToken: newRefreshToken } =
      await this.generateTokens(user);

    await this.usersService.setRefreshToken(user.id, newRefreshToken);

    res.cookie(ACCESS_TOKEN_COOKIE, accessToken, this.accessCookieOptions());
    res.cookie(
      REFRESH_TOKEN_COOKIE,
      newRefreshToken,
      this.refreshCookieOptions(),
    );

    return user;
  }

  async logout(userId: string, res: Response): Promise<{ message: string }> {
    await this.usersService.setRefreshToken(userId, null);

    res.clearCookie(ACCESS_TOKEN_COOKIE, this.accessCookieOptions());
    res.clearCookie(REFRESH_TOKEN_COOKIE, this.refreshCookieOptions());
    return { message: 'Logged out' };
  }

  private async generateTokens(
    user: User,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const payload = { sub: user.id, email: user.email, role: user.role };

    const accessToken = this.jwtService.sign(payload, {
      secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
      expiresIn: (this.configService.get<string>('JWT_ACCESS_EXPIRES_IN') ?? '15m') as any,
    });

    const refreshToken = this.jwtService.sign(
      { ...payload, jti: randomUUID() },
      {
        secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: (this.configService.get<string>('JWT_REFRESH_EXPIRES_IN') ?? '7d') as any,
      },
    );

    return { accessToken, refreshToken };
  }

  /**
   * Production runs on a different site than the frontend, so browsers only send the
   * cookies with SameSite=None, which they accept only together with Secure.
   */
  private cookieSameSite(): 'none' | 'lax' {
    return this.configService.get('NODE_ENV') === 'production' ? 'none' : 'lax';
  }

  private accessCookieOptions(): CookieOptions {
    const expiresIn =
      this.configService.get<string>('JWT_ACCESS_EXPIRES_IN') ?? '15m';
    return {
      httpOnly: true,
      secure: this.configService.get('NODE_ENV') === 'production',
      sameSite: this.cookieSameSite(),
      path: '/',
      maxAge: this.toMilliseconds(expiresIn),
    };
  }

  private refreshCookieOptions(): CookieOptions {
    const expiresIn =
      this.configService.get<string>('JWT_REFRESH_EXPIRES_IN') ?? '7d';
    return {
      httpOnly: true,
      secure: this.configService.get('NODE_ENV') === 'production',
      sameSite: this.cookieSameSite(),
      path: '/auth/refresh',
      maxAge: this.toMilliseconds(expiresIn),
    };
  }

  private toMilliseconds(expiresIn: string): number {
    const match = /^(\d+)([smhd])$/.exec(expiresIn);
    if (!match) {
      return 24 * 60 * 60 * 1000;
    }
    const value = Number(match[1]);
    const unit = match[2];
    const unitMs: Record<string, number> = {
      s: 1000,
      m: 60_000,
      h: 3_600_000,
      d: 86_400_000,
    };
    return value * unitMs[unit];
  }
}
