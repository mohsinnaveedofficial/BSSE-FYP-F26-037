import { randomBytes } from 'node:crypto';
import { CommandRunner, runCommand } from './command-runner';

/**
 * Runs install and test commands on the repository copy. Docker is the only
 * implementation. Tests run the repository's own code, so the sandbox is the
 * security boundary: treat a fix attempt as running untrusted code. See docs/FIXPR.md.
 */

export type SandboxStep = 'install' | 'test';

export interface SandboxRunRequest {
  step: SandboxStep;
  /** Host directory mounted at /workspace. The only host path the container sees. */
  workspace: string;
  image: string;
  /** Program and arguments run inside the container. No shell. */
  argv: string[];
  timeoutMs: number;
  containerName: string;
}

export interface SandboxRunResult {
  exitCode: number | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  durationMs: number;
  truncated: boolean;
}

export interface SandboxRunner {
  run(request: SandboxRunRequest): Promise<SandboxRunResult>;
}

export interface SandboxLimits {
  memory: string;
  cpus: string;
  pidsLimit: number;
}

/** The unprivileged user inside the container. It has no entry in the image's passwd file. */
export const SANDBOX_USER = '10001:10001';
export const SANDBOX_WORKDIR = '/workspace';
const TMPFS_SPEC = 'rw,nosuid,nodev,size=256m';
const CONTAINER_NAME = /^opsintel-fix-[a-z0-9-]{4,60}$/;
/** Output kept from the docker client process. The container's output is capped separately. */
const CLIENT_OUTPUT_CHARS = 1_000_000;

export function newContainerName(): string {
  return `opsintel-fix-${randomBytes(6).toString('hex')}`;
}

/**
 * The docker argument list for one step. Every hardening flag is here, in one
 * place, so tests can assert them. Nothing is taken from the host environment.
 */
export function buildDockerRunArgs(request: SandboxRunRequest, limits: SandboxLimits): string[] {
  if (!CONTAINER_NAME.test(request.containerName)) {
    throw new Error('invalid sandbox container name');
  }
  // --mount splits on commas, so a path containing one could add options.
  if (/[,\n\r\0]/.test(request.workspace) || !request.workspace) {
    throw new Error('unsafe sandbox workspace path');
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,199}$/.test(request.image)) {
    throw new Error('invalid sandbox image name');
  }
  if (request.argv.length === 0) {
    throw new Error('sandbox command is empty');
  }
  const network = request.step === 'test' ? ['--network', 'none'] : ['--network', 'bridge'];
  return [
    'run',
    '--rm',
    '--name',
    request.containerName,
    '--pull',
    request.step === 'install' ? 'missing' : 'never',
    ...network,
    '--user',
    SANDBOX_USER,
    '--read-only',
    '--tmpfs',
    `/tmp:${TMPFS_SPEC}`,
    '--mount',
    `type=bind,source=${request.workspace},target=${SANDBOX_WORKDIR}`,
    '--workdir',
    SANDBOX_WORKDIR,
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--memory',
    limits.memory,
    '--memory-swap',
    limits.memory,
    '--cpus',
    limits.cpus,
    '--pids-limit',
    String(limits.pidsLimit),
    '--ulimit',
    'nofile=1024:1024',
    request.image,
    ...request.argv,
  ];
}

export interface DockerSandboxOptions {
  dockerBin: string;
  limits: SandboxLimits;
  maxOutputChars: number;
}

export class DockerSandboxRunner implements SandboxRunner {
  constructor(
    private readonly options: DockerSandboxOptions,
    private readonly exec: CommandRunner = runCommand,
  ) { }

  async run(request: SandboxRunRequest): Promise<SandboxRunResult> {
    const bin = this.options.dockerBin;
    const args = buildDockerRunArgs(request, this.options.limits);
    const started = Date.now();
    try {
      const outcome = await this.exec(bin, args, {
        timeoutMs: request.timeoutMs,
        maxOutputChars: CLIENT_OUTPUT_CHARS,
      });
      if (outcome.timedOut) {
        // Killing the docker client does not stop the container, so kill it by name.
        await this.exec(bin, ['kill', '--signal=KILL', request.containerName], {
          timeoutMs: 15_000,
          maxOutputChars: 2_000,
        }).catch(() => undefined);
      }
      const cap = this.options.maxOutputChars;
      const stdoutTruncated = outcome.stdout.length > cap;
      const stderrTruncated = outcome.stderr.length > cap;
      return {
        exitCode: outcome.spawnError ? null : outcome.exitCode,
        timedOut: outcome.timedOut,
        stdout: outcome.stdout.slice(-cap),
        stderr: outcome.spawnError
          ? `could not start the sandbox: ${outcome.spawnError}`
          : outcome.stderr.slice(-cap),
        durationMs: Date.now() - started,
        truncated: outcome.truncated || stdoutTruncated || stderrTruncated,
      };
    } finally {
      await this.exec(bin, ['rm', '-f', request.containerName], {
        timeoutMs: 15_000,
        maxOutputChars: 2_000,
      }).catch(() => undefined);
    }
  }
}
