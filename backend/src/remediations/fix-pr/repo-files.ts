import { readdir, readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { isTestFilePath } from './patch-validator';

const SKIPPED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'coverage', '.next', 'target', '.venv', 'venv',
  '__pycache__', '.pytest_cache', '.mypy_cache',
]);

/** Repository-relative file paths, forward slashes. Skips dependency and build output. */
export async function listRepoFiles(root: string, maxFiles = 8000): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string, prefix: string): Promise<void> => {
    if (out.length >= maxFiles) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (out.length >= maxFiles) return;
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) await walk(join(dir, entry.name), `${prefix}${entry.name}/`);
      } else if (entry.isFile()) {
        out.push(`${prefix}${entry.name}`);
      }
    }
  };
  await walk(root, '');
  return out;
}

/** The name a test file and the source file it tests share: `orders.controller` for `orders.controller.spec.ts` and `src/orders.controller.ts`. */
export function testStem(path: string): string {
  let name = posix.basename(path);
  name = name.replace(/\.[^.]+$/, '');
  name = name.replace(/\.(spec|test)$/, '').replace(/^test_/, '').replace(/_test$/, '');
  return name.toLowerCase();
}

/** Test files in the repository that match any of the source files. Source files that are tests themselves are skipped. */
export function findRelatedTests(repoFiles: string[], sourcePaths: string[]): string[] {
  const stems = new Set(sourcePaths.filter((p) => !isTestFilePath(p)).map(testStem));
  return repoFiles.filter((file) => isTestFilePath(file) && stems.has(testStem(file))).sort();
}

/** Reads files for model context, each capped, and the total capped. Missing files are skipped. */
export async function readContextFiles(
  root: string,
  paths: string[],
  perFileChars: number,
  totalChars: number,
): Promise<Array<{ path: string; content: string }>> {
  const out: Array<{ path: string; content: string }> = [];
  let budget = totalChars;
  for (const path of paths) {
    if (budget <= 0) break;
    const raw = await readFile(join(root, path), 'utf8').catch(() => null);
    if (raw === null) continue;
    const content = raw.length > perFileChars ? `${raw.slice(0, perFileChars)}\n…[file truncated]` : raw;
    const capped = content.length > budget ? content.slice(0, budget) : content;
    budget -= capped.length;
    out.push({ path, content: capped });
  }
  return out;
}
