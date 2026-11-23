import {
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { GithubRepoSummary } from './github.types';

const GITHUB_API = 'https://api.github.com';
const EXPIRED_TOKEN_MESSAGE =
  'GitHub token expired, please log in with GitHub again';

type GithubRepoPayload = {
  id: number | string;
  name: string;
  full_name: string;
  private: boolean;
  default_branch?: string;
  language?: string | null;
  pushed_at?: string | null;
};

@Injectable()
export class GithubService {
  constructor(private readonly usersService: UsersService) {}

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
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
    );
    return this.toSummary(payload);
  }

  private async requireToken(userId: string): Promise<string> {
    const token = await this.usersService.getGithubAccessToken(userId);
    if (!token) {
      throw new UnauthorizedException(EXPIRED_TOKEN_MESSAGE);
    }
    return token;
  }

  private async githubJson<T>(token: string, path: string): Promise<T> {
    const response = await fetch(`${GITHUB_API}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'OpsIntel',
      },
    });
    this.throwIfGithubError(response);
    const text = await response.text();
    const withStringIds = text.replace(/"id"\s*:\s*(\d+)/g, '"id":"$1"');
    return JSON.parse(withStringIds) as T;
  }

  private throwIfGithubError(response: Response): void {
    if (response.ok) {
      return;
    }
    if (response.status === 401) {
      throw new UnauthorizedException(EXPIRED_TOKEN_MESSAGE);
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
