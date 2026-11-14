import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createSign } from 'crypto';
import { UnrecoverableError } from 'bullmq';
import {
  GITHUB_API,
  MAX_COMMIT_FILES,
  MAX_COMMIT_PATCH_CHARS,
} from './github.constants';
import { CommitFileChange } from './entities/commit.entity';

type InstallationTokenCache = {
  token: string;
  expiresAt: number;
};

type GithubCommitFile = {
  filename: string;
  status?: string;
  patch?: string;
};

type GithubCommitResponse = {
  files?: GithubCommitFile[];
};

type GithubCompareResponse = {
  files?: GithubCommitFile[];
};

type InstallationTokenResponse = {
  token: string;
  expires_at: string;
};

@Injectable()
export class GithubAppService {
  private readonly logger = new Logger(GithubAppService.name);
  private readonly tokenCache = new Map<string, InstallationTokenCache>();

  constructor(private readonly configService: ConfigService) {}

  async getInstallationToken(installationId: string): Promise<string> {
    const cached = this.tokenCache.get(installationId);
    if (cached && cached.expiresAt > Date.now() + 60_000) {
      return cached.token;
    }
    const jwt = this.createAppJwt();
    const payload = await this.githubJson<InstallationTokenResponse>(
      jwt,
      `/app/installations/${installationId}/access_tokens`,
      { method: 'POST' },
    );
    const expiresAt = Date.parse(payload.expires_at);
    this.tokenCache.set(installationId, {
      token: payload.token,
      expiresAt,
    });
    return payload.token;
  }

  async fetchCommitFiles(
    installationId: string,
    fullName: string,
    sha: string,
  ): Promise<CommitFileChange[]> {
    const [owner, repo] = fullName.split('/');
    const token = await this.getInstallationToken(installationId);
    const payload = await this.githubJson<GithubCommitResponse>(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(sha)}`,
    );
    return this.capFiles(payload.files ?? []);
  }

  async fetchCompareFiles(
    installationId: string,
    fullName: string,
    baseSha: string,
    headSha: string,
  ): Promise<CommitFileChange[]> {
    const [owner, repo] = fullName.split('/');
    const token = await this.getInstallationToken(installationId);
    const payload = await this.githubJson<GithubCompareResponse>(
      token,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/compare/${encodeURIComponent(baseSha)}...${encodeURIComponent(headSha)}`,
    );
    return this.capFiles(payload.files ?? []);
  }

  private capFiles(files: GithubCommitFile[]): CommitFileChange[] {
    return files.slice(0, MAX_COMMIT_FILES).map((file) => {
      const patch = file.patch ?? null;
      const truncated = Boolean(patch && patch.length > MAX_COMMIT_PATCH_CHARS);
      return {
        filename: file.filename,
        status: file.status ?? 'modified',
        patch: truncated
          ? patch!.slice(0, MAX_COMMIT_PATCH_CHARS)
          : patch,
        truncated,
      };
    });
  }

  private createAppJwt(): string {
    const appId = this.configService.getOrThrow<string>('GITHUB_APP_ID');
    const pem = this.readPrivateKey();
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(
      JSON.stringify({ alg: 'RS256', typ: 'JWT' }),
    ).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        iat: now - 60,
        exp: now + 540,
        iss: appId,
      }),
    ).toString('base64url');
    const unsigned = `${header}.${payload}`;
    const signer = createSign('RSA-SHA256');
    signer.update(unsigned);
    const signature = signer.sign(pem, 'base64url');
    return `${unsigned}.${signature}`;
  }

  private readPrivateKey(): string {
    const raw = this.configService.getOrThrow<string>(
      'GITHUB_APP_PRIVATE_KEY',
    );
    return raw.replace(/\\n/g, '\n').replace(/^"|"$/g, '');
  }

  private async githubJson<T>(
    token: string,
    path: string,
    init: RequestInit = {},
  ): Promise<T> {
    const response = await fetch(`${GITHUB_API}${path}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'OpsIntel',
        ...(init.headers ?? {}),
      },
    });
    if (response.status === 429) {
      throw new Error('GitHub API rate limit exceeded');
    }
    if (response.status === 403) {
      const remaining = response.headers.get('x-ratelimit-remaining');
      if (remaining === '0') {
        throw new Error('GitHub API rate limit exceeded');
      }
    }
    if (response.status === 401 || response.status === 403) {
      throw new UnrecoverableError(
        `GitHub App request forbidden (${response.status})`,
      );
    }
    if (response.status === 404) {
      throw new UnrecoverableError('GitHub resource not found');
    }
    if (!response.ok) {
      this.logger.warn(`GitHub App API ${response.status} for ${path}`);
      throw new Error(`GitHub App API request failed (${response.status})`);
    }
    const text = await response.text();
    if (!text) {
      return {} as T;
    }
    const withStringIds = text.replace(/"id"\s*:\s*(\d+)/g, '"id":"$1"');
    return JSON.parse(withStringIds) as T;
  }
}
