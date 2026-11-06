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
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from './auth.constants';
import { LoginOtpDto } from './dto/login-otp.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyEmailOtpDto } from './dto/verify-email-otp.dto';
import { OtpType } from './entities/otp.entity';
import { OtpService } from './otp.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly otpService: OtpService,
  ) {}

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

  private accessCookieOptions(): CookieOptions {
    const expiresIn =
      this.configService.get<string>('JWT_ACCESS_EXPIRES_IN') ?? '15m';
    return {
      httpOnly: true,
      secure: this.configService.get('NODE_ENV') === 'production',
      sameSite: 'lax',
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
      sameSite: 'lax',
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
