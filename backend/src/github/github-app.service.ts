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

export type GithubRunJob = {
  id: string;
  name: string;
  conclusion: string | null;
};

export type OpenPullRequestInput = {
  baseBranch: string;
  headBranch: string;
  title: string;
  body: string;
  commitMessage: string;
  files: Array<{ path: string; content: string }>;
};

@Injectable()
export class GithubAppService {
  private readonly logger = new Logger(GithubAppService.name);
  private readonly tokenCache = new Map<string, InstallationTokenCache>();

  constructor(private readonly configService: ConfigService) { }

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

  /** Repository metadata. Throws when the App cannot see the repository. */
  async fetchRepo(
    installationId: string,
    fullName: string,
  ): Promise<{ fullName: string; defaultBranch: string }> {
    const token = await this.getInstallationToken(installationId);
    const payload = await this.githubJson<{
      full_name: string;
      default_branch: string;
    }>(token, `/repos/${repoPath(fullName)}`);
    return {
      fullName: payload.full_name,
      defaultBranch: payload.default_branch,
    };
  }

  /** Reads one file from a ref. Returns `null` when the file does not exist. */
  async fetchRepoFile(
    installationId: string,
    fullName: string,
    path: string,
    ref: string,
  ): Promise<string | null> {
    const token = await this.getInstallationToken(installationId);
    const payload = await this.githubJsonOrNull<{
      type?: string;
      content?: string;
      encoding?: string;
    }>(
      token,
      `/repos/${repoPath(fullName)}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`,
    );
    if (!payload || payload.type !== 'file' || typeof payload.content !== 'string') {
      return null;
    }
    // Files over 1 MB come back with empty content. The caller only needs to
    // know they exist in that case.
    if (payload.encoding === 'base64') {
      return Buffer.from(payload.content, 'base64').toString('utf8');
    }
    return payload.content;
  }

  /** Names of the files (not directories) at the repository root on a ref. */
  async fetchRepoRootFiles(
    installationId: string,
    fullName: string,
    ref: string,
  ): Promise<string[]> {
    const token = await this.getInstallationToken(installationId);
    const payload = await this.githubJsonOrNull<Array<{ name?: string; type?: string }>>(
      token,
      `/repos/${repoPath(fullName)}/contents?ref=${encodeURIComponent(ref)}`,
    );
    if (!Array.isArray(payload)) {
      return [];
    }
    return payload
      .filter((entry) => entry.type === 'file' && typeof entry.name === 'string')
      .map((entry) => entry.name as string);
  }

  /**
   * Commits `files` to a new branch cut from the base branch and opens a pull
   * request. The base branch is never written to.
   */
  async openPullRequest(
    installationId: string,
    fullName: string,
    input: OpenPullRequestInput,
  ): Promise<{ number: number; htmlUrl: string }> {
    if (input.headBranch === input.baseBranch) {
      throw new Error('Refusing to commit to the default branch');
    }
    if (input.files.length === 0) {
      throw new Error('No files to commit');
    }
    const token = await this.getInstallationToken(installationId);
    const repo = repoPath(fullName);

    const ref = await this.githubJson<{ object: { sha: string } }>(
      token,
      `/repos/${repo}/git/ref/heads/${encodeURIComponent(input.baseBranch)}`,
    );
    const baseSha = ref.object.sha;
    const baseCommit = await this.githubJson<{ tree: { sha: string } }>(
      token,
      `/repos/${repo}/git/commits/${baseSha}`,
    );
    const blobs = await Promise.all(
      input.files.map((file) =>
        this.githubJson<{ sha: string }>(
          token,
          `/repos/${repo}/git/blobs`,
          postJson({ content: file.content, encoding: 'utf-8' }),
        ),
      ),
    );
    const tree = await this.githubJson<{ sha: string }>(
      token,
      `/repos/${repo}/git/trees`,
      postJson({
        base_tree: baseCommit.tree.sha,
        tree: input.files.map((file, index) => ({
          path: file.path,
          mode: '100644',
          type: 'blob',
          sha: blobs[index].sha,
        })),
      }),
    );
    const commit = await this.githubJson<{ sha: string }>(
      token,
      `/repos/${repo}/git/commits`,
      postJson({
        message: input.commitMessage,
        tree: tree.sha,
        parents: [baseSha],
      }),
    );
    await this.githubJson(
      token,
      `/repos/${repo}/git/refs`,
      postJson({ ref: `refs/heads/${input.headBranch}`, sha: commit.sha }),
    );
    const pull = await this.githubJson<{ number: number; html_url: string }>(
      token,
      `/repos/${repo}/pulls`,
      postJson({
        title: input.title,
        head: input.headBranch,
        base: input.baseBranch,
        body: input.body,
        maintainer_can_modify: false,
      }),
    );
    return { number: pull.number, htmlUrl: pull.html_url };
  }

  /**
   * Triggers a workflow_dispatch event on one ref (GitHub returns 204). The
   * workflow must declare the inputs it receives.
   */
  async dispatchWorkflow(
    installationId: string,
    fullName: string,
    workflowFile: string,
    ref: string,
    inputs: Record<string, string>,
  ): Promise<void> {
    const token = await this.getInstallationToken(installationId);
    await this.githubJson(
      token,
      `/repos/${repoPath(fullName)}/actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`,
      postJson({ ref, inputs }),
    );
  }

  /** Jobs of one workflow run. Used to name the job that failed. */
  async fetchRunJobs(
    installationId: string,
    fullName: string,
    runId: string,
  ): Promise<GithubRunJob[]> {
    const token = await this.getInstallationToken(installationId);
    const payload = await this.githubJson<{
      jobs?: Array<{ id: string; name: string; conclusion: string | null }>;
    }>(
      token,
      `/repos/${repoPath(fullName)}/actions/runs/${encodeURIComponent(runId)}/jobs?filter=latest&per_page=100`,
    );
    return (payload.jobs ?? []).map((job) => ({
      id: String(job.id),
      name: job.name,
      conclusion: job.conclusion,
    }));
  }

  /** Plain-text log of one job. GitHub redirects to a log host, which fetch follows. */
  async fetchJobLogText(
    installationId: string,
    fullName: string,
    jobId: string,
  ): Promise<string> {
    const token = await this.getInstallationToken(installationId);
    return this.githubText(
      token,
      `/repos/${repoPath(fullName)}/actions/jobs/${encodeURIComponent(jobId)}/logs`,
    );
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
    const response = await this.send(token, path, init);
    await this.assertOk(response, path);
    return parseJsonBody<T>(await response.text());
  }

  /** Like githubJson, but a 404 returns `null` instead of throwing. */
  private async githubJsonOrNull<T>(
    token: string,
    path: string,
    init: RequestInit = {},
  ): Promise<T | null> {
    const response = await this.send(token, path, init);
    if (response.status === 404) {
      return null;
    }
    await this.assertOk(response, path);
    return parseJsonBody<T>(await response.text());
  }

  private async githubText(
    token: string,
    path: string,
    init: RequestInit = {},
  ): Promise<string> {
    const response = await this.send(token, path, init);
    await this.assertOk(response, path);
    return response.text();
  }

  private send(token: string, path: string, init: RequestInit): Promise<Response> {
    return fetch(`${GITHUB_API}${path}`, {
      ...init,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'OpsIntel',
        ...(init.headers ?? {}),
      },
    });
  }

  private async assertOk(response: Response, path: string): Promise<void> {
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
  }
}

function repoPath(fullName: string): string {
  const [owner, repo] = fullName.split('/');
  return `${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

function postJson(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function parseJsonBody<T>(text: string): T {
  if (!text) {
    return {} as T;
  }
  const withStringIds = text.replace(/"id"\s*:\s*(\d+)/g, '"id":"$1"');
  return JSON.parse(withStringIds) as T;
}
