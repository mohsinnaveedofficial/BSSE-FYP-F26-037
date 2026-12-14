import { randomUUID } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { runCommand } from './command-runner';
import type { PipelineFs, PipelineGit } from './fix-pipeline';

/** Filesystem operations for the pipeline. Copies are recursive and keep node_modules. */
export const realFs: PipelineFs = {
  copy: (from, to) => cp(from, to, { recursive: true }),
  write: async (path, content) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, 'utf8');
  },
  read: (path) => readFile(path, 'utf8').catch(() => null),
};

/**
 * `git apply` on a patch written to the scratch directory. No shell and no
 * repository needed: git applies to the working tree under `dir`.
 */
export function createGitOps(scratchDir: string, redact: (text: string) => string): PipelineGit {
  const writePatch = async (patch: string): Promise<string> => {
    const file = join(scratchDir, `${randomUUID()}.patch`);
    await writeFile(file, patch, 'utf8');
    return file;
  };
  return {
    check: async (dir, patch) => {
      const file = await writePatch(patch);
      try {
        const r = await runCommand('git', ['-c', 'core.autocrlf=false', 'apply', '--check', '--whitespace=nowarn', file], {
          cwd: dir,
          timeoutMs: 60_000,
          maxOutputChars: 2_000,
        });
        if (r.spawnError) return 'git is not available';
        if (r.exitCode === 0) return null;
        return redact(r.stderr.trim()).slice(0, 300) || 'git apply rejected the patch';
      } finally {
        await rm(file, { force: true }).catch(() => undefined);
      }
    },
    apply: async (dir, patch) => {
      const file = await writePatch(patch);
      try {
        const r = await runCommand('git', ['-c', 'core.autocrlf=false', 'apply', '--whitespace=nowarn', file], {
          cwd: dir,
          timeoutMs: 60_000,
          maxOutputChars: 2_000,
        });
        if (r.exitCode !== 0 || r.spawnError) throw new Error('git apply failed');
      } finally {
        await rm(file, { force: true }).catch(() => undefined);
      }
    },
  };
}
