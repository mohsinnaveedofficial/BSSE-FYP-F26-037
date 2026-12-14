import { mkdir, mkdtemp, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CommandOutcome, CommandRunner } from './command-runner';
import { GitRepoSource } from './repo-source';

const SHA = 'a'.repeat(40);
const TOKEN = 'ghs_TESTTOKEN_not_real_123456';

describe('GitRepoSource', () => {
  let target: string;

  beforeEach(async () => {
    target = await mkdtemp(join(tmpdir(), 'opsintel-repo-test-'));
    // Simulate git leaving its metadata behind, as a real init would.
    await mkdir(join(target, '.git'), { recursive: true });
    await writeFile(join(target, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  });

  afterEach(async () => {
    await rm(target, { recursive: true, force: true });
  });

  function recorder(outcome: (args: readonly string[]) => Partial<CommandOutcome> = () => ({})) {
    const calls: Array<{ args: string[]; env: NodeJS.ProcessEnv | undefined }> = [];
    const exec: CommandRunner = async (_file, args, options) => {
      calls.push({ args: [...args], env: options.env });
      return {
        exitCode: 0,
        stdout: '',
        stderr: '',
        timedOut: false,
        truncated: false,
        spawnError: null,
        ...outcome(args),
      };
    };
    return { exec, calls };
  }

  it('passes the token only through the environment, never in an argument', async () => {
    const { exec, calls } = recorder();
    await new GitRepoSource(exec).fetchAt({ repoFullName: 'acme/shop', sha: SHA, token: TOKEN, targetDir: target });
    for (const call of calls) {
      expect(call.args.join(' ')).not.toContain(TOKEN);
      expect(call.args.join(' ')).not.toContain('x-access-token');
    }
    const fetch = calls.find((c) => c.args.includes('fetch'));
    expect(fetch?.env?.GIT_CONFIG_KEY_0).toBe('http.https://github.com/.extraheader');
    expect(fetch?.env?.GIT_CONFIG_VALUE_0).toBe(`AUTHORIZATION: basic ${Buffer.from(`x-access-token:${TOKEN}`).toString('base64')}`);
    expect(fetch?.env?.GIT_TERMINAL_PROMPT).toBe('0');
  });

  it('fetches one commit with no history, and checks it out detached', async () => {
    const { exec, calls } = recorder();
    await new GitRepoSource(exec).fetchAt({ repoFullName: 'acme/shop', sha: SHA, token: TOKEN, targetDir: target });
    const fetch = calls.find((c) => c.args.includes('fetch'))!;
    expect(fetch.args).toEqual(expect.arrayContaining(['--depth', '1', 'origin', SHA]));
    const checkout = calls.find((c) => c.args.includes('checkout'))!;
    expect(checkout.args).toEqual(['-c', 'core.autocrlf=false', 'checkout', '-q', '--detach', 'FETCH_HEAD']);
  });

  it('sets the remote to the public GitHub URL of the repository, without the token', async () => {
    const { exec, calls } = recorder();
    await new GitRepoSource(exec).fetchAt({ repoFullName: 'acme/shop', sha: SHA, token: TOKEN, targetDir: target });
    const remote = calls.find((c) => c.args.includes('remote'))!;
    expect(remote.args).toEqual(['remote', 'add', 'origin', 'https://github.com/acme/shop.git']);
  });

  it('removes .git after checkout, so the sandbox sees only the tree', async () => {
    const { exec } = recorder();
    await new GitRepoSource(exec).fetchAt({ repoFullName: 'acme/shop', sha: SHA, token: TOKEN, targetDir: target });
    await expect(access(join(target, '.git'))).rejects.toBeDefined();
  });

  it('fails with the step and exit code only, and never echoes the token', async () => {
    const { exec } = recorder((args) => (args.includes('fetch') ? { exitCode: 128, stderr: `fatal: could not read ${TOKEN}` } : {}));
    let error: Error | undefined;
    try {
      await new GitRepoSource(exec).fetchAt({ repoFullName: 'acme/shop', sha: SHA, token: TOKEN, targetDir: target });
    } catch (e) {
      error = e as Error;
    }
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toBe('git fetch failed (exit 128)');
    expect(error?.message).not.toContain(TOKEN);
  });

  it('reports a timeout as a failed step', async () => {
    const { exec } = recorder((args) => (args.includes('fetch') ? { exitCode: null, timedOut: true } : {}));
    await expect(
      new GitRepoSource(exec).fetchAt({ repoFullName: 'acme/shop', sha: SHA, token: TOKEN, targetDir: target }),
    ).rejects.toThrow('git fetch failed (exit none, timed out)');
  });

  it('refuses a repository name or SHA that is not well formed, before running git', async () => {
    const { exec, calls } = recorder();
    const source = new GitRepoSource(exec);
    await expect(source.fetchAt({ repoFullName: 'acme/../x', sha: SHA, token: TOKEN, targetDir: target })).rejects.toThrow(/invalid repository name/);
    await expect(source.fetchAt({ repoFullName: 'acme/shop', sha: 'main', token: TOKEN, targetDir: target })).rejects.toThrow(/invalid commit SHA/);
    expect(calls).toHaveLength(0);
  });
});
