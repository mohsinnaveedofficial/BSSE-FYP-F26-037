import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { GithubAppService } from './github-app.service';

type Route = { status?: number; json?: unknown; text?: string };
type Recorded = { method: string; path: string; body: Record<string, unknown> | undefined };

describe('GithubAppService (GitHub mocked at fetch)', () => {
  let service: GithubAppService;
  let routes: Map<string, Route>;
  let recorded: Recorded[];

  const REPO = '/repos/acme/shop-api';

  beforeEach(async () => {
    routes = new Map();
    recorded = [];
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GithubAppService,
        { provide: ConfigService, useValue: { get: jest.fn(), getOrThrow: jest.fn() } },
      ],
    }).compile();
    service = module.get(GithubAppService);
    jest.spyOn(service, 'getInstallationToken').mockResolvedValue('installation-token');

    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      const path = `${url.pathname}${url.search}`;
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      recorded.push({ method, path, body });
      const route = routes.get(`${method} ${path}`);
      if (!route) {
        throw new Error(`unexpected request: ${method} ${path}`);
      }
      return new Response(route.text ?? JSON.stringify(route.json ?? {}), {
        status: route.status ?? 200,
        headers: { 'content-type': route.text !== undefined ? 'text/plain' : 'application/json' },
      });
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function route(method: string, path: string, response: Route): void {
    routes.set(`${method} ${path}`, response);
  }

  describe('openPullRequest', () => {
    const input = {
      baseBranch: 'main',
      headBranch: 'opsintel/onboarding-20260101000000',
      title: 'Add OpsIntel onboarding',
      body: 'body',
      commitMessage: 'Add OpsIntel onboarding',
      files: [
        { path: 'Dockerfile', content: 'FROM node:22' },
        { path: '.github/workflows/opsintel-ci.yml', content: 'name: OpsIntel CI' },
      ],
    };

    beforeEach(() => {
      route('GET', `${REPO}/git/ref/heads/main`, { json: { object: { sha: 'base-sha' } } });
      route('GET', `${REPO}/git/commits/base-sha`, { json: { tree: { sha: 'base-tree' } } });
      route('POST', `${REPO}/git/blobs`, { json: { sha: 'blob-sha' } });
      route('POST', `${REPO}/git/trees`, { json: { sha: 'new-tree' } });
      route('POST', `${REPO}/git/commits`, { json: { sha: 'new-commit' } });
      route('POST', `${REPO}/git/refs`, { status: 201, json: { ref: 'refs/heads/x' } });
      route('POST', `${REPO}/pulls`, { status: 201, json: { number: 12, html_url: 'https://github.com/acme/shop-api/pull/12' } });
    });

    it('creates the branch from the base commit and never writes to the default branch', async () => {
      const result = await service.openPullRequest('900', 'acme/shop-api', input);

      expect(result).toEqual({ number: 12, htmlUrl: 'https://github.com/acme/shop-api/pull/12' });
      const refCall = recorded.find((call) => call.path === `${REPO}/git/refs`);
      expect(refCall?.body).toEqual({
        ref: 'refs/heads/opsintel/onboarding-20260101000000',
        sha: 'new-commit',
      });
      expect(JSON.stringify(recorded)).not.toContain('refs/heads/main');
    });

    it('builds one commit on top of the base tree with each file as a blob', async () => {
      await service.openPullRequest('900', 'acme/shop-api', input);

      const tree = recorded.find((call) => call.path === `${REPO}/git/trees`);
      expect(tree?.body).toEqual({
        base_tree: 'base-tree',
        tree: [
          { path: 'Dockerfile', mode: '100644', type: 'blob', sha: 'blob-sha' },
          { path: '.github/workflows/opsintel-ci.yml', mode: '100644', type: 'blob', sha: 'blob-sha' },
        ],
      });
      const commit = recorded.find((call) => call.path === `${REPO}/git/commits`);
      expect(commit?.body).toEqual({
        message: 'Add OpsIntel onboarding',
        tree: 'new-tree',
        parents: ['base-sha'],
      });
    });

    it('opens the pull request from the new branch into the default branch', async () => {
      await service.openPullRequest('900', 'acme/shop-api', input);

      const pull = recorded.find((call) => call.path === `${REPO}/pulls`);
      expect(pull?.body).toMatchObject({
        head: 'opsintel/onboarding-20260101000000',
        base: 'main',
        title: 'Add OpsIntel onboarding',
        maintainer_can_modify: false,
      });
    });

    it('refuses to commit to the default branch before making any request', async () => {
      await expect(
        service.openPullRequest('900', 'acme/shop-api', { ...input, headBranch: 'main' }),
      ).rejects.toThrow('Refusing to commit to the default branch');
      expect(recorded).toHaveLength(0);
    });
  });

  describe('fetchRepoFile', () => {
    it('decodes base64 content from the contents API', async () => {
      route('GET', `${REPO}/contents/package.json?ref=main`, {
        json: {
          type: 'file',
          encoding: 'base64',
          content: Buffer.from('{"name":"shop-api"}').toString('base64'),
        },
      });
      await expect(
        service.fetchRepoFile('900', 'acme/shop-api', 'package.json', 'main'),
      ).resolves.toBe('{"name":"shop-api"}');
    });

    it('returns null for a file that does not exist', async () => {
      route('GET', `${REPO}/contents/Dockerfile?ref=main`, { status: 404, json: { message: 'Not Found' } });
      await expect(
        service.fetchRepoFile('900', 'acme/shop-api', 'Dockerfile', 'main'),
      ).resolves.toBeNull();
    });

    it('encodes each path segment separately', async () => {
      route('GET', `${REPO}/contents/src/app%20one/main.ts?ref=main`, { status: 404 });
      await service.fetchRepoFile('900', 'acme/shop-api', 'src/app one/main.ts', 'main');
      expect(recorded[0].path).toBe(`${REPO}/contents/src/app%20one/main.ts?ref=main`);
    });
  });

  describe('fetchRepoRootFiles', () => {
    it('returns the names of files at the root and skips directories', async () => {
      route('GET', `${REPO}/contents?ref=main`, {
        json: [
          { name: 'Shop.csproj', type: 'file' },
          { name: 'src', type: 'dir' },
          { name: 'README.md', type: 'file' },
          { name: 'linked', type: 'symlink' },
        ],
      });
      await expect(
        service.fetchRepoRootFiles('900', 'acme/shop-api', 'main'),
      ).resolves.toEqual(['Shop.csproj', 'README.md']);
    });

    it('returns an empty list when the repository is empty or the listing is missing', async () => {
      route('GET', `${REPO}/contents?ref=main`, { status: 404, json: { message: 'Not Found' } });
      await expect(
        service.fetchRepoRootFiles('900', 'acme/shop-api', 'main'),
      ).resolves.toEqual([]);
    });
  });

  describe('workflow runs', () => {
    it('lists jobs with string ids', async () => {
      route('GET', `${REPO}/actions/runs/7001/jobs?filter=latest&per_page=100`, {
        json: { jobs: [{ id: 31, name: 'build-and-deploy', conclusion: 'failure' }] },
      });
      await expect(service.fetchRunJobs('900', 'acme/shop-api', '7001')).resolves.toEqual([
        { id: '31', name: 'build-and-deploy', conclusion: 'failure' },
      ]);
    });

    it('returns the job log as plain text without rewriting numbers in it', async () => {
      route('GET', `${REPO}/actions/jobs/31/logs`, { text: '{"id": 5} failed\n' });
      await expect(service.fetchJobLogText('900', 'acme/shop-api', '31')).resolves.toBe(
        '{"id": 5} failed\n',
      );
    });
  });
});
