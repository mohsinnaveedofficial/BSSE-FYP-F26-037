import { execFile } from 'child_process';

export interface CommandRunOptions {
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
}

/** Runs a program with an argument array. Never goes through a shell. */
export interface CommandRunner {
  run(
    file: string,
    args: string[],
    options: CommandRunOptions,
  ): Promise<{ stdout: string; stderr: string }>;
}

export class ExecFileCommandRunner implements CommandRunner {
  run(
    file: string,
    args: string[],
    options: CommandRunOptions,
  ): Promise<{ stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
      execFile(
        file,
        args,
        {
          env: options.env,
          timeout: options.timeoutMs,
          windowsHide: true,
          maxBuffer: 1024 * 1024,
        },
        (error, stdout, stderr) => {
          if (error) {
            const detail = String(stderr ?? '').trim().slice(0, 500);
            reject(
              new Error(
                `${file} ${args[0] ?? ''} failed: ${error.message}${detail ? ` (${detail})` : ''}`,
              ),
            );
            return;
          }
          resolve({ stdout: String(stdout), stderr: String(stderr) });
        },
      );
    });
  }
}
