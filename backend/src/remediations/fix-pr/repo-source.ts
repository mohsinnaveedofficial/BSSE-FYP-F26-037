import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { CommandRunner, runCommand } from './command-runner';

export interface RepoFetchInput {
  /** owner/name */
  repoFullName: string;
  /** Full commit SHA of the suspect release. */
  sha: string;
  /** Short-lived GitHub App installation token. Passed to git through its environment only. */
  token: string;
  /** Empty directory that receives the working tree. */
  targetDir: string;
}

export interface RepoSource {
  /** Writes the repository tree at `sha` into `targetDir`, with no git history. */
  fetchAt(input: RepoFetchInput): Promise<void>;
}

const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const SHA = /^[0-9a-f]{40}$/;

/**
 * Shallow fetch of one commit from GitHub. The token goes into git's header
 * configuration through GIT_CONFIG_* variables, so it never appears in a URL, a
 * command line or an error message. Errors report the step and exit code only.
 */
export class GitRepoSource implements RepoSource {
  constructor(
    private readonly exec: CommandRunner = runCommand,
    private readonly gitBin: string = 'git',
  ) {}

  async fetchAt(input: RepoFetchInput): Promise<void> {
    if (!REPO.test(input.repoFullName)) throw new Error('invalid repository name');
    if (!SHA.test(input.sha)) throw new Error('invalid commit SHA');
    const cwd = input.targetDir;
    const header = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${input.token}`).toString('base64')}`;
    const env = {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: header,
    };
    const steps: Array<{ name: string; args: string[]; env?: NodeJS.ProcessEnv }> = [
      { name: 'init', args: ['init', '-q'] },
      { name: 'remote', args: ['remote', 'add', 'origin', `https://github.com/${input.repoFullName}.git`] },
      {
        name: 'fetch',
        args: ['-c', 'protocol.version=2', 'fetch', '--depth', '1', '--no-tags', '--quiet', 'origin', input.sha],
        env,
      },
      { name: 'checkout', args: ['-c', 'core.autocrlf=false', 'checkout', '-q', '--detach', 'FETCH_HEAD'] },
    ];
    for (const step of steps) {
      const outcome = await this.exec(this.gitBin, step.args, {
        cwd,
        env: step.env ?? process.env,
        timeoutMs: 180_000,
        maxOutputChars: 2_000,
      });
      if (outcome.spawnError || outcome.timedOut || outcome.exitCode !== 0) {
        throw new Error(`git ${step.name} failed (exit ${outcome.exitCode ?? 'none'}${outcome.timedOut ? ', timed out' : ''})`);
      }
    }
    // The sandbox receives only the tree, not the git metadata.
    await rm(join(cwd, '.git'), { recursive: true, force: true });
  }
}
