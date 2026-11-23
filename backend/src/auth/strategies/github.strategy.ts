import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Profile, Strategy } from 'passport-github2';
import { UsersService } from '../../users/users.service';
import { User } from '../../users/entities/user.entity';

@Injectable()
export class GithubStrategy extends PassportStrategy(Strategy, 'github') {
  constructor(
    configService: ConfigService,
    private readonly usersService: UsersService,
  ) {
    super({
      clientID: configService.getOrThrow<string>('GITHUB_CLIENT_ID'),
      clientSecret: configService.getOrThrow<string>('GITHUB_CLIENT_SECRET'),
      callbackURL: configService.getOrThrow<string>('GITHUB_CALLBACK_URL'),
      scope: ['repo', 'read:user', 'user:email'],
    });
  }

  async validate(
    accessToken: string,
    _refreshToken: string,
    profile: Profile,
  ): Promise<User> {
    const email =
      profile.emails?.[0]?.value ??
      `${profile.username}@github.noreply`;

    const name =
      (profile.displayName as string | undefined) ??
      (profile.username as string) ??
      email;

    let user = await this.usersService.findByEmail(email);

    if (!user) {
      user = await this.usersService.createFromOAuth({ email, name });
    }

    await this.usersService.setGithubAccessToken(user.id, accessToken);
    return user;
  }
}

