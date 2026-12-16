import { buildDockerRunArgs, DockerSandboxRunner, newContainerName, SandboxRunRequest } from './sandbox';
import type { CommandOutcome, CommandRunner } from './command-runner';

const LIMITS = { memory: '1g', cpus: '1', pidsLimit: 256 };

function request(overrides: Partial<SandboxRunRequest> = {}): SandboxRunRequest {
  return {
    step: 'test',
    workspace: '/tmp/opsintel-fix-abc/base',
    image: 'node:22-alpine',
    argv: ['npm', 'test'],
    timeoutMs: 300_000,
    containerName: 'opsintel-fix-abc123',
    ...overrides,
  };
}

/** The value that follows a flag, for example flagValue(args, '--memory') === '1g'. */
function flagValue(args: string[], flag: string): string | undefined {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

describe('buildDockerRunArgs (test step)', () => {
  const args = buildDockerRunArgs(request(), LIMITS);

  it('runs with no network at all', () => {
    expect(flagValue(args, '--network')).toBe('none');
  });

  it('never pulls during the test step', () => {
    expect(flagValue(args, '--pull')).toBe('never');
  });

  it('runs as an unprivileged user, not root', () => {
    expect(flagValue(args, '--user')).toBe('10001:10001');
    expect(args).not.toContain('root');
  });

  it('has a read-only root with a writable /tmp and nothing else writable except the workspace', () => {
    expect(args).toContain('--read-only');
    const tmpfs = flagValue(args, '--tmpfs') ?? '';
    expect(tmpfs.startsWith('/tmp:')).toBe(true);
    expect(tmpfs).toContain('nosuid');
    const mount = flagValue(args, '--mount');
    expect(mount).toBe('type=bind,source=/tmp/opsintel-fix-abc/base,target=/workspace');
    expect(args.filter((a) => a === '--mount')).toHaveLength(1);
    expect(args.filter((a) => a === '-v' || a === '--volume')).toHaveLength(0);
  });

  it('drops every capability and forbids privilege escalation', () => {
    expect(flagValue(args, '--cap-drop')).toBe('ALL');
    expect(flagValue(args, '--security-opt')).toBe('no-new-privileges');
  });

  it('limits memory with no swap, CPU, process count and open files', () => {
    expect(flagValue(args, '--memory')).toBe('1g');
    expect(flagValue(args, '--memory-swap')).toBe('1g');
    expect(flagValue(args, '--cpus')).toBe('1');
    expect(flagValue(args, '--pids-limit')).toBe('256');
    expect(flagValue(args, '--ulimit')).toBe('nofile=1024:1024');
  });

  it('passes no environment variables from the host', () => {
    expect(args).not.toContain('-e');
    expect(args).not.toContain('--env');
    expect(args).not.toContain('--env-file');
    expect(args.some((a) => a.startsWith('--env'))).toBe(false);
  });

  it('never mounts the Docker socket or any host path other than the workspace', () => {
    expect(args.join(' ')).not.toMatch(/docker\.sock|\/var\/run|--privileged|--pid=host|--ipc=host|--net=host/);
  });

  it('runs the fixed argument list with no shell', () => {
    expect(args.slice(-3)).toEqual(['node:22-alpine', 'npm', 'test']);
    expect(args).not.toContain('sh');
    expect(args).not.toContain('-c');
  });

  it('names the container so it can be killed', () => {
    expect(flagValue(args, '--name')).toBe('opsintel-fix-abc123');
    expect(args).toContain('--rm');
  });
});

describe('buildDockerRunArgs (install step)', () => {
  const args = buildDockerRunArgs(request({ step: 'install', argv: ['npm', 'ci'] }), LIMITS);

  it('may reach the network to fetch dependencies, and may pull a missing image', () => {
    expect(flagValue(args, '--network')).toBe('bridge');
    expect(flagValue(args, '--pull')).toBe('missing');
  });

  it('keeps every other hardening flag', () => {
    expect(args).toContain('--read-only');
    expect(flagValue(args, '--cap-drop')).toBe('ALL');
    expect(flagValue(args, '--security-opt')).toBe('no-new-privileges');
    expect(flagValue(args, '--user')).toBe('10001:10001');
    expect(args).not.toContain('-e');
    expect(flagValue(args, '--memory')).toBe('1g');
  });
});

describe('buildDockerRunArgs validation', () => {
  it('refuses a workspace path with a comma, which would add --mount options', () => {
    expect(() => buildDockerRunArgs(request({ workspace: '/tmp/a,readonly' }), LIMITS)).toThrow(/unsafe sandbox workspace/);
  });

  it('refuses an image name that is not a plain reference', () => {
    expect(() => buildDockerRunArgs(request({ image: 'node; rm -rf /' }), LIMITS)).toThrow(/invalid sandbox image/);
  });

  it('refuses a container name outside the fix-attempt prefix', () => {
    expect(() => buildDockerRunArgs(request({ containerName: 'nginx' }), LIMITS)).toThrow(/invalid sandbox container name/);
  });

  it('refuses an empty command', () => {
    expect(() => buildDockerRunArgs(request({ argv: [] }), LIMITS)).toThrow(/command is empty/);
  });

  it('generates a container name that passes the check', () => {
    expect(() => buildDockerRunArgs(request({ containerName: newContainerName() }), LIMITS)).not.toThrow();
  });
});

describe('DockerSandboxRunner lifecycle', () => {
  function fakeExec(outcomes: Partial<CommandOutcome>[]): { exec: CommandRunner; calls: Array<{ file: string; args: string[] }> } {
    const calls: Array<{ file: string; args: string[] }> = [];
    let i = 0;
    const exec: CommandRunner = async (file, args) => {
      calls.push({ file, args: [...args] });
      const next = outcomes[i++] ?? {};
      return {
        exitCode: 0,
        stdout: '',
        stderr: '',
        timedOut: false,
        truncated: false,
        spawnError: null,
        ...next,
      };
    };
    return { exec, calls };
  }

  it('runs docker and returns the output and exit code', async () => {
    const { exec, calls } = fakeExec([{ exitCode: 1, stdout: 'Tests: 1 failed', stderr: '' }, {}]);
    const runner = new DockerSandboxRunner({ dockerBin: 'docker', limits: LIMITS, maxOutputChars: 1000 }, exec);
    const result = await runner.run(request());
    expect(result).toMatchObject({ exitCode: 1, timedOut: false, stdout: 'Tests: 1 failed' });
    expect(calls[0].file).toBe('docker');
    expect(calls[0].args[0]).toBe('run');
  });

  it('kills the container by name on timeout, and removes it afterwards', async () => {
    const { exec, calls } = fakeExec([{ exitCode: null, timedOut: true }, {}, {}]);
    const runner = new DockerSandboxRunner({ dockerBin: 'docker', limits: LIMITS, maxOutputChars: 1000 }, exec);
    const result = await runner.run(request({ containerName: 'opsintel-fix-kill1' }));
    expect(result.timedOut).toBe(true);
    expect(calls[1].args).toEqual(['kill', '--signal=KILL', 'opsintel-fix-kill1']);
    expect(calls[2].args).toEqual(['rm', '-f', 'opsintel-fix-kill1']);
  });

  it('removes the container in a finally block even when the run throws', async () => {
    const calls: string[][] = [];
    const exec: CommandRunner = async (_file, args) => {
      calls.push([...args]);
      if (args[0] === 'run') throw new Error('docker exploded');
      return { exitCode: 0, stdout: '', stderr: '', timedOut: false, truncated: false, spawnError: null };
    };
    const runner = new DockerSandboxRunner({ dockerBin: 'docker', limits: LIMITS, maxOutputChars: 1000 }, exec);
    await expect(runner.run(request({ containerName: 'opsintel-fix-boom1' }))).rejects.toThrow('docker exploded');
    expect(calls.at(-1)).toEqual(['rm', '-f', 'opsintel-fix-boom1']);
  });

  it('reports a docker client that could not start, without throwing', async () => {
    const { exec } = fakeExec([{ exitCode: null, spawnError: 'ENOENT' }, {}]);
    const runner = new DockerSandboxRunner({ dockerBin: 'docker', limits: LIMITS, maxOutputChars: 1000 }, exec);
    const result = await runner.run(request());
    expect(result.exitCode).toBeNull();
    expect(result.stderr).toMatch(/could not start the sandbox: ENOENT/);
  });

  it('keeps only the tail of the output, within the cap', async () => {
    const { exec } = fakeExec([{ exitCode: 1, stdout: 'a'.repeat(500) + 'FAILURE-SUMMARY', stderr: '' }, {}]);
    const runner = new DockerSandboxRunner({ dockerBin: 'docker', limits: LIMITS, maxOutputChars: 100 }, exec);
    const result = await runner.run(request());
    expect(result.stdout.length).toBe(100);
    expect(result.stdout.endsWith('FAILURE-SUMMARY')).toBe(true);
    expect(result.truncated).toBe(true);
  });
});
