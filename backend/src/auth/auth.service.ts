import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { CookieOptions, Response } from 'express';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from './auth.constants';
import { RegisterDto } from './dto/register.dto';
import { randomUUID } from 'crypto';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async validateUser(email: string, password: string): Promise<User | null> {
    const user = await this.usersService.findByEmail(email);
    if (!user) {
      return null;
    }
    const matches = await bcrypt.compare(password, user.password);
    return matches ? user : null;
  }

  async register(dto: RegisterDto, res: Response): Promise<User> {
    const existing = await this.usersService.findByEmail(dto.email);
    if (existing) {
      throw new ConflictException('Email already in use');
    }
    const user = await this.usersService.create(dto);
    return this.login(user, res);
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

