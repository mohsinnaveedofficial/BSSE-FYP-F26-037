import { builtinModules } from 'node:module';

/**
 * Parses and checks a unified diff before anything runs. Every rule here fails
 * closed. The checks are deliberately strict: a patch that does not clearly fit
 * is rejected, and the drafting step gets the reason back.
 */

export interface ParsedFile {
  oldPath: string | null;
  newPath: string | null;
  /** The path the change applies to: the new path, or the old one for a deletion. */
  path: string;
  isNew: boolean;
  isDeleted: boolean;
  isRename: boolean;
  binary: boolean;
  added: string[];
  removed: string[];
}

export interface ParsedDiff {
  files: ParsedFile[];
  error: string | null;
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

function stripPrefix(raw: string): string | null {
  const path = raw.split('\t')[0].trim();
  if (path === '/dev/null') return null;
  return path.replace(/^[ab]\//, '');
}

/** Parses the hunks of a unified diff, reading exactly as many lines as each hunk header declares. */
export function parseUnifiedDiff(text: string): ParsedDiff {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const files: ParsedFile[] = [];
  let current: ParsedFile | null = null;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('Binary files ') || line.startsWith('GIT binary patch')) {
      if (current) current.binary = true;
      i++;
      continue;
    }
    if (!line.startsWith('--- ')) {
      i++;
      continue;
    }
    const next = lines[i + 1] ?? '';
    if (!next.startsWith('+++ ')) {
      return { files, error: 'malformed diff: a "---" line is not followed by a "+++" line' };
    }
    const oldRaw = line.slice(4).split('\t')[0].trim();
    const newRaw = next.slice(4).split('\t')[0].trim();
    const oldPath = stripPrefix(oldRaw);
    const newPath = stripPrefix(newRaw);
    current = {
      oldPath,
      newPath,
      path: newPath ?? oldPath ?? '',
      isNew: oldRaw === '/dev/null',
      isDeleted: newRaw === '/dev/null',
      isRename: oldPath !== null && newPath !== null && oldPath !== newPath,
      binary: false,
      added: [],
      removed: [],
    };
    files.push(current);
    i += 2;

    while (i < lines.length && lines[i].startsWith('@@')) {
      const header = HUNK_HEADER.exec(lines[i]);
      if (!header) {
        return { files, error: `malformed diff: bad hunk header "${lines[i].slice(0, 40)}"` };
      }
      const oldCount = header[2] === undefined ? 1 : Number(header[2]);
      const newCount = header[4] === undefined ? 1 : Number(header[4]);
      i++;
      let seenOld = 0;
      let seenNew = 0;
      while (seenOld < oldCount || seenNew < newCount) {
        if (i >= lines.length) {
          return { files, error: 'malformed diff: a hunk ends before its declared length' };
        }
        const body = lines[i];
        if (body.startsWith('\\')) {
          // "\ No newline at end of file" does not count toward the hunk length.
          i++;
          continue;
        }
        if (body.startsWith('+')) {
          current.added.push(body.slice(1));
          seenNew++;
        } else if (body.startsWith('-')) {
          current.removed.push(body.slice(1));
          seenOld++;
        } else if (body.startsWith(' ') || body === '') {
          seenOld++;
          seenNew++;
        } else {
          return { files, error: `malformed diff: unexpected line "${body.slice(0, 40)}"` };
        }
        i++;
      }
      while (i < lines.length && lines[i].startsWith('\\')) i++;
    }
  }
  return { files, error: files.length === 0 ? 'the diff contains no file changes' : null };
}

export const FORBIDDEN_PATH_RULES: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /^\.github(\/|$)/, reason: 'CI and repository automation' },
  { pattern: /(^|\/)\.git(\/|$)/, reason: 'git internals' },
  { pattern: /(^|\/)Dockerfile[\w.-]*$/i, reason: 'container build file' },
  { pattern: /(^|\/)docker-compose[\w.-]*\.ya?ml$/i, reason: 'compose file' },
  {
    pattern: /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|Pipfile\.lock|Gemfile\.lock|Cargo\.lock|composer\.lock|go\.sum)$/,
    reason: 'lockfile',
  },
  {
    pattern: /(^|\/)(package\.json|requirements[\w.-]*\.txt|pyproject\.toml|setup\.py|setup\.cfg|Pipfile|go\.mod|Cargo\.toml|composer\.json|Gemfile|pom\.xml|build\.gradle(\.kts)?|settings\.gradle(\.kts)?|global\.json|[\w.-]+\.(csproj|fsproj|vbproj|sln))$/i,
    reason: 'dependency manifest (no dependency changes)',
  },
  { pattern: /(^|\/)\.env([.\w-]*)?$/, reason: 'environment file' },
  { pattern: /(^|\/)(secrets?|credentials?)([.\w-]*)?$/i, reason: 'secrets file' },
  { pattern: /\.(pem|key|p12|pfx|jks)$/i, reason: 'key material' },
  {
    pattern: /(^|\/)(src\/observability|observability|app\/observability)\//,
    reason: 'OpsIntel-generated observability module',
  },
  { pattern: /(^|\/)opsintel[\w.-]*$/i, reason: 'OpsIntel-generated file' },
  { pattern: /\.tf$/i, reason: 'infrastructure as code' },
  {
    pattern: /(^|\/)(nest-cli\.json|tsconfig[\w.-]*\.json|jest\.config\.[cm]?[jt]s|\.eslintrc[\w.-]*|eslint\.config\.[cm]?[jt]s)$/,
    reason: 'build, lint or test configuration (a fix must not change how tests run)',
  },
];

/** Test files a regression test may be. */
export function isTestFilePath(path: string): boolean {
  return (
    /\.(spec|test)\.[cm]?[jt]sx?$/.test(path) ||
    /(^|\/)test_[^/]+\.py$/.test(path) ||
    /(^|\/)[^/]+_test\.py$/.test(path) ||
    /(^|\/)tests?\/[^/]+\.py$/.test(path)
  );
}

/** Safe, repository-relative, forward-slash path with no traversal. */
export function isSafeRelativePath(path: string): boolean {
  if (!path || path.length > 300) return false;
  if (path.startsWith('/') || path.includes('\\') || path.includes('\0')) return false;
  if (/^[A-Za-z]:/.test(path) || path.includes(':')) return false;
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

/** URLs as the output guard counts them. */
const URL_RE = /\b(?:https?|ftps?|wss?):\/\/\S+|\bwww\.\S+/gi;

/** Calls that reach the network or run a process. Each is counted per patch, not per line. */
const NETWORK_OR_EXEC: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'fetch(', pattern: /\bfetch\s*\(/g },
  { label: 'axios', pattern: /\baxios\b/g },
  { label: 'http request', pattern: /\bhttps?\.(request|get)\b/g },
  { label: 'XMLHttpRequest', pattern: /\bXMLHttpRequest\b/g },
  { label: 'child_process', pattern: /\bchild_process\b/g },
  { label: 'exec or spawn', pattern: /\b(exec|execSync|spawn|spawnSync|execFile)\s*\(/g },
  { label: 'eval(', pattern: /\beval\s*\(/g },
  { label: 'new Function(', pattern: /\bnew Function\s*\(/g },
  { label: 'os.system or popen', pattern: /\bos\.(system|popen)\b/g },
  { label: 'subprocess', pattern: /\bsubprocess\b/g },
  { label: 'requests HTTP call', pattern: /\brequests\.(get|post|put|delete|patch|request)\b/g },
  { label: 'urllib', pattern: /\burllib\b/g },
  { label: 'socket', pattern: /\bsocket\.socket\b/g },
  { label: 'httpx', pattern: /\bhttpx\b/g },
  { label: 'shell command text', pattern: /\b(rm\s+-rf|curl\s|wget\s|chmod\s|sudo\s)/g },
];

const NODE_BUILTINS = new Set<string>([...builtinModules, ...builtinModules.map((m) => m.replace(/^node:/, ''))]);
const PYTHON_STDLIB = new Set([
  'abc', 'argparse', 'asyncio', 'base64', 'collections', 'contextlib', 'copy', 'csv', 'dataclasses',
  'datetime', 'enum', 'functools', 'hashlib', 'io', 'itertools', 'json', 'logging', 'math', 'os',
  'pathlib', 're', 'random', 'string', 'sys', 'time', 'typing', 'unittest', 'uuid', 'warnings',
]);

function count(text: string, pattern: RegExp): number {
  return (text.match(pattern) ?? []).length;
}

export interface PatchPolicy {
  maxFiles: number;
  maxChangedLines: number;
  maxPatchChars: number;
  /** Files the fix may change: the stack-trace files, the suspect's files, and their matching tests. */
  allowedPaths: ReadonlySet<string>;
  /** The one new test file a regression test may create, or null. */
  regressionPath: string | null;
  /** Package names the repository already depends on, from its manifests (lowercase). */
  knownPackages: ReadonlySet<string>;
}

export interface PatchFileSummary {
  path: string;
  added: number;
  removed: number;
  isNew: boolean;
}

export interface PatchValidation {
  errors: string[];
  files: PatchFileSummary[];
  changedLines: number;
}

function importRoots(added: string[], isPython: boolean): string[] {
  const roots = new Set<string>();
  for (const line of added) {
    if (isPython) {
      const match = /^\s*(?:from|import)\s+([A-Za-z_]\w*)/.exec(line);
      if (match) roots.add(match[1].toLowerCase());
    } else {
      for (const match of line.matchAll(/(?:\bfrom|\brequire\(|\bimport\()\s*['"]([^'"]+)['"]/g)) {
        const spec = match[1];
        if (spec.startsWith('.') || spec.startsWith('/')) continue;
        const root = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
        roots.add(root);
      }
    }
  }
  return [...roots];
}

/**
 * Checks a parsed diff against the policy. `originals` maps each path to its
 * content before the patch (empty for a new file). Added URLs, network calls and
 * imports are judged against those originals, so code that was already there is
 * not flagged.
 */
export function validatePatch(
  diffText: string,
  policy: PatchPolicy,
  originals: ReadonlyMap<string, string>,
): PatchValidation {
  const errors: string[] = [];
  if (diffText.length > policy.maxPatchChars) {
    errors.push(`the patch is longer than ${policy.maxPatchChars} characters`);
  }
  const parsed = parseUnifiedDiff(diffText);
  if (parsed.error) {
    return { errors: [parsed.error], files: [], changedLines: 0 };
  }

  const files: PatchFileSummary[] = [];
  let changedLines = 0;
  for (const file of parsed.files) {
    const path = file.path;
    files.push({ path, added: file.added.length, removed: file.removed.length, isNew: file.isNew });
    changedLines += file.added.length + file.removed.length;

    if (file.binary) errors.push(`${path}: binary files are not allowed`);
    if (file.isDeleted) errors.push(`${path}: deleting a file is not allowed`);
    if (file.isRename) errors.push(`${path}: renaming a file is not allowed`);
    if (!isSafeRelativePath(path)) {
      errors.push(`unsafe path "${path.slice(0, 80)}"`);
      continue;
    }
    const forbidden = FORBIDDEN_PATH_RULES.find((rule) => rule.pattern.test(path));
    if (forbidden) {
      errors.push(`${path}: not allowed to change (${forbidden.reason})`);
      continue;
    }
    if (file.isNew) {
      if (path !== policy.regressionPath || !isTestFilePath(path)) {
        errors.push(`${path}: adds a new file (only the regression test file may be new)`);
      }
    } else if (!policy.allowedPaths.has(path)) {
      errors.push(`${path}: not in the stack trace, the suspect commit, or its matching tests`);
    }

    const original = originals.get(path) ?? '';
    const addedText = file.added.join('\n');
    if (addedText.includes('[REDACTED_')) {
      errors.push(`${path}: contains a redaction placeholder. Write real code, not placeholders.`);
    }
    if (count(addedText, URL_RE) > count(original, URL_RE)) {
      errors.push(`${path}: adds a URL that was not in the original file`);
    }
    for (const call of NETWORK_OR_EXEC) {
      if (count(addedText, call.pattern) > count(original, call.pattern)) {
        errors.push(`${path}: adds a network call or command execution (${call.label})`);
      }
    }
    const isPython = path.endsWith('.py');
    const isScript = /\.[cm]?[jt]sx?$/.test(path) || isPython;
    if (isScript) {
      for (const root of importRoots(file.added, isPython)) {
        if (!isPython && (NODE_BUILTINS.has(root) || root.startsWith('node:'))) continue;
        if (isPython && PYTHON_STDLIB.has(root)) continue;
        const normalised = isPython ? root.replace(/-/g, '_').toLowerCase() : root;
        if (policy.knownPackages.has(normalised)) continue;
        if (original.includes(root)) continue;
        errors.push(`${path}: adds an import of "${root}", which the project does not depend on`);
      }
    }
  }

  if (files.length > policy.maxFiles) {
    errors.push(`the patch changes ${files.length} files; the limit is ${policy.maxFiles}`);
  }
  if (changedLines > policy.maxChangedLines) {
    errors.push(`the patch changes ${changedLines} lines; the limit is ${policy.maxChangedLines}`);
  }
  return { errors: [...new Set(errors)].slice(0, 20), files, changedLines };
}

/** Names from a manifest set, lowercased. `dependencies` and `devDependencies` of package.json, or requirement names. */
export function knownPackagesFrom(packageJson: string | null, requirements: string | null): Set<string> {
  const names = new Set<string>();
  if (packageJson) {
    try {
      const pkg = JSON.parse(packageJson) as { dependencies?: object; devDependencies?: object };
      for (const key of [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]) {
        names.add(key.toLowerCase());
      }
    } catch {
      // An unreadable manifest adds no names, so more imports are flagged.
    }
  }
  if (requirements) {
    for (const line of requirements.split(/\r?\n/)) {
      const match = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(line.split('#')[0]);
      if (match) names.add(match[1].toLowerCase().replace(/-/g, '_'));
    }
  }
  return names;
}
