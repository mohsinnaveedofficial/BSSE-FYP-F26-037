import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { GithubInstallation } from './entities/github-installation.entity';
import { GithubRepoSummary } from './github.types';

const GITHUB_API = 'https://api.github.com';

/** Error codes the frontend uses to show a "Connect GitHub" action. */
export const GITHUB_NOT_CONNECTED = 'GITHUB_NOT_CONNECTED';
export const GITHUB_TOKEN_REVOKED = 'GITHUB_TOKEN_REVOKED';

const NOT_CONNECTED_MESSAGE =
  'Your account is not connected to GitHub yet. Connect GitHub to continue.';
const REVOKED_MESSAGE =
  'GitHub access was revoked or has expired. Reconnect GitHub to continue.';

type GithubRepoPayload = {
  id: number | string;
  name: string;
  full_name: string;
  private: boolean;
  default_branch?: string;
  language?: string | null;
  pushed_at?: string | null;
};

export type GithubInstallationStatus = {
  connected: boolean;
  login: string | null;
  installUrl: string | null;
  installed: boolean;
  installations: Array<{
    installationId: string;
    accountLogin: string;
    accountType: string;
    repositorySelection: string | null;
    suspended: boolean;
  }>;
};

@Injectable()
export class GithubService {
  constructor(
    private readonly usersService: UsersService,
    private readonly configService: ConfigService,
    @InjectRepository(GithubInstallation)
    private readonly installationsRepository: Repository<GithubInstallation>,
  ) { }

  async listUserRepos(
    user: User,
    options: { page: number; perPage: number; search?: string },
  ): Promise<GithubRepoSummary[]> {
    const token = await this.requireToken(user.id);
    const params = new URLSearchParams({
      page: String(options.page),
      per_page: String(options.perPage),
      sort: 'pushed',
      affiliation: 'owner,collaborator,organization_member',
    });
    const payload = await this.githubJson<GithubRepoPayload[]>(
      user.id,
      token,
      `/user/repos?${params.toString()}`,
    );
    const repos = payload.map((repo) => this.toSummary(repo));
    const search = options.search?.trim().toLowerCase();
    if (!search) {
      return repos;
    }
    return repos.filter(
      (repo) =>
        repo.name.toLowerCase().includes(search) ||
        repo.full_name.toLowerCase().includes(search),
    );
  }

  async getRepo(user: User, fullName: string): Promise<GithubRepoSummary> {
    const token = await this.requireToken(user.id);
    const [owner, repo] = fullName.split('/');
    if (!owner || !repo) {
      throw new NotFoundException(
        'GitHub repository not found or you do not have access',
      );
    }
    const payload = await this.githubJson<GithubRepoPayload>(
      user.id,
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    );
    return this.toSummary(payload);
  }

  /**
   * Whether the OpsIntel GitHub App is installed on the user's account or one
   * of their organisations. Installations arrive through the `installation`
   * webhook, so this reflects what GitHub has reported to us.
   */
  async getInstallationStatus(user: User): Promise<GithubInstallationStatus> {
    const installUrl = this.installUrl();
    const token = await this.usersService.getGithubAccessToken(user.id);
    if (!token || !user.githubLogin) {
      return {
        connected: Boolean(token),
        login: user.githubLogin ?? null,
        installUrl,
        installed: false,
        installations: [],
      };
    }

    const logins = new Set<string>([user.githubLogin.toLowerCase()]);
    try {
      const orgs = await this.githubJson<Array<{ login: string }>>(
        user.id,
        token,
        '/user/orgs?per_page=100',
      );
      orgs.forEach((org) => logins.add(org.login.toLowerCase()));
    } catch (error) {
      if (error instanceof ForbiddenException) {
        throw error;
      }
      // Org lookup is best-effort; the personal account is still checked.
    }

    const rows = await this.installationsRepository.find({
      where: { deletedAt: IsNull() },
    });
    const installations = rows
      .filter((row) => logins.has(row.accountLogin.toLowerCase()))
      .map((row) => ({
        installationId: row.installationId,
        accountLogin: row.accountLogin,
        accountType: row.accountType,
        repositorySelection: row.repositorySelection,
        suspended: Boolean(row.suspendedAt),
      }));

    return {
      connected: true,
      login: user.githubLogin,
      installUrl,
      installed: installations.some((item) => !item.suspended),
      installations,
    };
  }

  private installUrl(): string | null {
    const slug = this.configService.get<string>('GITHUB_APP_SLUG')?.trim();
    return slug
      ? `https://github.com/apps/${encodeURIComponent(slug)}/installations/new`
      : null;
  }

  private async requireToken(userId: string): Promise<string> {
    const token = await this.usersService.getGithubAccessToken(userId);
    if (!token) {
      throw new ForbiddenException({
        statusCode: HttpStatus.FORBIDDEN,
        error: GITHUB_NOT_CONNECTED,
        message: NOT_CONNECTED_MESSAGE,
      });
    }
    return token;
  }

  private async githubJson<T>(
    userId: string,
    token: string,
    path: string,
  ): Promise<T> {
    const response = await fetch(`${GITHUB_API}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'OpsIntel',
      },
    });
    await this.throwIfGithubError(userId, response);
    const text = await response.text();
    const withStringIds = text.replace(/"id"\s*:\s*(\d+)/g, '"id":"$1"');
    return JSON.parse(withStringIds) as T;
  }

  private async throwIfGithubError(
    userId: string,
    response: Response,
  ): Promise<void> {
    if (response.ok) {
      return;
    }
    if (response.status === 401) {
      // The stored token is dead; forget it so the UI offers "Reconnect".
      await this.usersService.clearGithubAccessToken(userId);
      // 403, not 401: a 401 would make the frontend think the OpsIntel
      // session itself expired.
      throw new ForbiddenException({
        statusCode: HttpStatus.FORBIDDEN,
        error: GITHUB_TOKEN_REVOKED,
        message: REVOKED_MESSAGE,
      });
    }
    if (response.status === 429 || this.isRateLimited(response)) {
      throw new HttpException(
        'GitHub API rate limit exceeded',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (response.status === 404) {
      throw new NotFoundException(
        'GitHub repository not found or you do not have access',
      );
    }
    throw new HttpException('GitHub API request failed', response.status);
  }

  private isRateLimited(response: Response): boolean {
    if (response.status !== 403) {
      return false;
    }
    const remaining = response.headers.get('x-ratelimit-remaining');
    return remaining === '0';
  }

  private toSummary(repo: GithubRepoPayload): GithubRepoSummary {
    return {
      id: String(repo.id),
      name: repo.name,
      full_name: repo.full_name,
      private: repo.private,
      default_branch: repo.default_branch ?? 'main',
      language: repo.language ?? null,
      pushed_at: repo.pushed_at ?? null,
    };
  }
}
