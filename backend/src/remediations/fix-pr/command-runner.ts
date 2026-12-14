import { spawn } from 'node:child_process';

export interface CommandOutcome {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
  /** Set when the program could not be started (for example docker is not installed). */
  spawnError: string | null;
}

export interface CommandOptions {
  timeoutMs: number;
  maxOutputChars: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

/** Runs a program with an argument list. No shell is involved, so arguments are never interpreted. */
export type CommandRunner = (file: string, args: readonly string[], options: CommandOptions) => Promise<CommandOutcome>;

/** Keeps the last `max` characters, since test failures are printed at the end of a run. */
class TailBuffer {
  private text = '';
  truncated = false;

  constructor(private readonly max: number) { }

  push(chunk: string): void {
    this.text += chunk;
    if (this.text.length > this.max) {
      this.text = this.text.slice(this.text.length - this.max);
      this.truncated = true;
    }
  }

  get value(): string {
    return this.text;
  }
}

export const runCommand: CommandRunner = (file, args, options) =>
  new Promise((resolve) => {
    let timedOut = false;
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    const stdout = new TailBuffer(options.maxOutputChars);
    const stderr = new TailBuffer(options.maxOutputChars);
    const finish = (outcome: CommandOutcome): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(outcome);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(file, [...args], {
        cwd: options.cwd,
        env: options.env ?? process.env,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      finish({
        exitCode: null,
        stdout: '',
        stderr: '',
        timedOut: false,
        truncated: false,
        spawnError: error instanceof Error ? error.name : 'spawn failed',
      });
      return;
    }
    timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, options.timeoutMs);
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => stdout.push(chunk));
    child.stderr?.on('data', (chunk: string) => stderr.push(chunk));
    child.on('error', (error: Error) => {
      finish({
        exitCode: null,
        stdout: stdout.value,
        stderr: stderr.value,
        timedOut,
        truncated: stdout.truncated || stderr.truncated,
        spawnError: error.name,
      });
    });
    child.on('close', (code: number | null) => {
      finish({
        exitCode: code,
        stdout: stdout.value,
        stderr: stderr.value,
        timedOut,
        truncated: stdout.truncated || stderr.truncated,
        spawnError: null,
      });
    });
  });
