import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { Profile, Strategy } from 'passport-github2';
import { TeamsService } from '../../teams/teams.service';
import { User } from '../../users/entities/user.entity';
import { UsersService } from '../../users/users.service';
import { ACCESS_TOKEN_COOKIE } from '../auth.constants';
import { AuthService } from '../auth.service';

export type GithubAuthRequest = Request & {
  user: User;
  githubLink?: { userId: string; returnTo: string };
};

/**
 * Handles two flows that share one GitHub OAuth callback:
 *  - sign in / sign up with GitHub (no `state`)
 *  - "Connect GitHub" for an already signed-in user (signed `state`)
 */
@Injectable()
export class GithubStrategy extends PassportStrategy(Strategy, 'github') {
  constructor(
    configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly teamsService: TeamsService,
    private readonly authService: AuthService,
  ) {
    super({
      clientID: configService.getOrThrow<string>('GITHUB_CLIENT_ID'),
      clientSecret: configService.getOrThrow<string>('GITHUB_CLIENT_SECRET'),
      callbackURL: configService.getOrThrow<string>('GITHUB_CALLBACK_URL').trim(),
      scope: ['repo', 'read:user', 'user:email', 'read:org'],
      passReqToCallback: true,
    });
  }

  async validate(
    req: GithubAuthRequest,
    accessToken: string,
    _refreshToken: string,
    profile: Profile,
  ): Promise<User> {
    const githubId = String(profile.id);
    const githubLogin = profile.username ?? '';
    const state =
      typeof req.query?.state === 'string' ? req.query.state : undefined;
    const link = this.authService.verifyGithubLinkState(state);

    if (link) {
      return this.linkToSignedInUser(req, link, {
        githubId,
        githubLogin,
        accessToken,
      });
    }

    const email =
      profile.emails?.[0]?.value ?? `${profile.username}@github.noreply`;
    const name =
      (profile.displayName as string | undefined) ??
      (profile.username as string) ??
      email;

    let user =
      (await this.usersService.findByGithubId(githubId)) ??
      (await this.usersService.findByEmail(email));

    if (!user) {
      user = await this.usersService.createFromOAuth({
        email,
        name,
        githubId,
        githubLogin,
      });
      ({ user } = await this.teamsService.createForOwner(user));
    }

    await this.usersService.linkGithubAccount(user.id, {
      githubId,
      githubLogin,
      accessToken,
    });
    return user;
  }

  private async linkToSignedInUser(
    req: GithubAuthRequest,
    link: { userId: string; returnTo: string },
    github: { githubId: string; githubLogin: string; accessToken: string },
  ): Promise<User> {
    const sessionUserId = this.authService.sessionUserId(
      req.cookies?.[ACCESS_TOKEN_COOKIE],
    );
    if (sessionUserId !== link.userId) {
      throw new UnauthorizedException(
        'Your session changed while connecting GitHub. Sign in and try again.',
      );
    }

    const owner = await this.usersService.findByGithubId(github.githubId);
    if (owner && owner.id !== link.userId) {
      throw new ConflictException(
        'This GitHub account is already connected to another OpsIntel user.',
      );
    }

    await this.usersService.linkGithubAccount(link.userId, github);
    req.githubLink = link;
    return this.usersService.findOneOrFail(link.userId);
  }
}
