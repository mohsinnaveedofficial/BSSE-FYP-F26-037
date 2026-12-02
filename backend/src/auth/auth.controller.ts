import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AcceptInvitationDto } from '../teams/dto/team.dto';
import { User } from '../users/entities/user.entity';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { LoginOtpDto } from './dto/login-otp.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { SendOtpDto } from './dto/send-otp.dto';
import { GithubConnectDto } from './dto/github-connect.dto';
import { VerifyEmailOtpDto } from './dto/verify-email-otp.dto';
import { GithubCallbackFilter } from './filters/github-callback.filter';
import { GithubAuthGuard } from './guards/github-auth.guard';
import { JwtRefreshGuard } from './guards/jwt-refresh.guard';
import { LocalAuthGuard } from './guards/local-auth.guard';
import type { GithubAuthRequest } from './strategies/github.strategy';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('verify-email-otp')
  verifyEmailOtp(
    @Body() dto: VerifyEmailOtpDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.verifyEmailOtp(dto, res);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('resend-verification-otp')
  resendVerificationOtp(@Body() dto: SendOtpDto) {
    return this.authService.resendVerificationOtp(dto.email);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('login-otp/send')
  sendLoginOtp(@Body() dto: SendOtpDto) {
    return this.authService.sendLoginOtp(dto.email);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('login-otp/verify')
  loginWithOtp(
    @Body() dto: LoginOtpDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.loginWithOtp(dto, res);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('forgot-password')
  forgotPassword(@Body() dto: SendOtpDto) {
    return this.authService.forgotPassword(dto.email);
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Public()
  @UseGuards(LocalAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Post('login')
  login(
    @Body() _dto: LoginDto,
    @CurrentUser() user: User,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.login(user, res);
  }

  @Public()
  @UseGuards(JwtRefreshGuard)
  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  refresh(
    @Req() req: Request & { user: { userId: string; refreshToken: string } },
    @Res({ passthrough: true }) res: Response,
  ) {
    const { userId, refreshToken } = req.user;
    return this.authService.refreshTokens(userId, refreshToken, res);
  }

  @HttpCode(HttpStatus.OK)
  @Post('logout')
  logout(
    @CurrentUser() user: User,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.logout(user.id, res);
  }

  @Get('me')
  me(@CurrentUser() user: User) {
    return this.authService.getProfile(user);
  }

  @Public()
  @Get('invitations/:token')
  previewInvitation(@Param('token') token: string) {
    return this.authService.previewInvitation(this.assertInviteToken(token));
  }

  @Public()
  @HttpCode(HttpStatus.OK)
  @Post('invitations/accept')
  acceptInvitation(
    @Body() dto: AcceptInvitationDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.assertInviteToken(dto.token);
    return this.authService.acceptInvitation(dto, res);
  }

  /**
   * Returns the GitHub authorize URL for linking GitHub to the signed-in
   * account. Called with fetch (so an expired access token is refreshed
   * first); the browser then navigates to the returned URL.
   */
  @HttpCode(HttpStatus.OK)
  @Post('github/connect-url')
  githubConnectUrl(
    @CurrentUser() user: User,
    @Body() dto: GithubConnectDto,
    @Req() req: Request,
  ) {
    const state = this.authService.createGithubLinkState(user.id, dto.returnTo);
    const base = `${req.protocol}://${req.get('host')}`;
    return { url: `${base}/auth/github?state=${encodeURIComponent(state)}` };
  }

  @Public()
  @UseGuards(GithubAuthGuard)
  @Get('github')
  githubLogin() {
    return;
  }

  @Public()
  @UseFilters(GithubCallbackFilter)
  @UseGuards(GithubAuthGuard)
  @Get('github/callback')
  async githubCallback(@Req() req: GithubAuthRequest, @Res() res: Response) {
    if (req.githubLink) {
      const { returnTo } = req.githubLink;
      const separator = returnTo.includes('?') ? '&' : '?';
      return res.redirect(
        this.authService.frontendUrl(`${returnTo}${separator}github=connected`),
      );
    }
    await this.authService.login(req.user, res);
    return res.redirect(this.authService.frontendUrl('/dashboard'));
  }

  private assertInviteToken(token: string): string {
    if (!/^[a-f0-9]{64}$/.test(token ?? '')) {
      throw new BadRequestException('This invitation link is invalid.');
    }
    return token;
  }
}
