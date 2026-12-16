export type PatchResult =
  | { status: 'patched'; content: string }
  | { status: 'unchanged' }
  | { status: 'manual'; reason: string };

const NEST_CREATE = /\b(?:const|let)\s+app\s*=\s*await\s+NestFactory\.create\s*\(/;
const FASTAPI_APP = /^app\s*=\s*FastAPI\s*\(/m;
const NEST_CALL = /\bsetupObservability\s*\(\s*app\s*\)/;
const PY_CALL = /\bsetup_observability\s*\(\s*app\s*\)/;

/**
 * Wires the NestJS observability module into src/main.ts. The patch runs only
 * when the `const app = await NestFactory.create(...)` pattern is found, and it
 * is a no-op on a file that already calls setupObservability(app).
 */
export function patchNestMain(source: string, importPath: string): PatchResult {
  if (NEST_CALL.test(source)) {
    return { status: 'unchanged' };
  }
  const match = NEST_CREATE.exec(source);
  if (!match) {
    return {
      status: 'manual',
      reason: 'No "const app = await NestFactory.create(" call found in src/main.ts.',
    };
  }
  const openParen = match.index + match[0].length - 1;
  const end = callEnd(source, openParen);
  if (end < 0) {
    return {
      status: 'manual',
      reason: 'Could not find the end of the NestFactory.create(...) call in src/main.ts.',
    };
  }
  let content =
    source.slice(0, end) + '\n  setupObservability(app);' + source.slice(end);
  if (!/import\s*\{[^}]*\bsetupObservability\b[^}]*\}/.test(source)) {
    content = `import { setupObservability } from '${importPath}';\n${content}`;
  }
  return { status: 'patched', content };
}

/**
 * Wires the FastAPI observability module into the file that defines
 * `app = FastAPI(...)`. The import goes just above the app definition and the
 * call goes just below it.
 */
export function patchFastApiEntry(source: string, importModule: string): PatchResult {
  if (PY_CALL.test(source)) {
    return { status: 'unchanged' };
  }
  const match = FASTAPI_APP.exec(source);
  if (!match) {
    return {
      status: 'manual',
      reason: 'No "app = FastAPI(" definition found at module level.',
    };
  }
  const lineStart = match.index;
  const openParen = match.index + match[0].length - 1;
  const end = callEnd(source, openParen);
  if (end < 0) {
    return {
      status: 'manual',
      reason: 'Could not find the end of the FastAPI(...) call.',
    };
  }
  let lineEnd = source.indexOf('\n', end);
  if (lineEnd === -1) {
    lineEnd = source.length;
  }
  const head = source.slice(0, lineStart);
  const appLines = source.slice(lineStart, lineEnd);
  const tail = source.slice(lineEnd);
  const importLine = /from\s+[\w.]+\s+import\s+[^\n]*\bsetup_observability\b/.test(source)
    ? ''
    : `from ${importModule} import setup_observability\n`;
  return {
    status: 'patched',
    content: `${head}${importLine}${appLines}\nsetup_observability(app)${tail}`,
  };
}

/**
 * Adds missing dependencies to package.json. Existing entries are never
 * changed. Indentation and line endings match the original file.
 */
export function patchPackageJson(
  source: string,
  deps: Record<string, string>,
): PatchResult & { added?: string[] } {
  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(source) as Record<string, unknown>;
  } catch {
    return { status: 'manual', reason: 'package.json is not valid JSON.' };
  }
  const dependencies = (pkg.dependencies ?? {}) as Record<string, string>;
  const devDependencies = (pkg.devDependencies ?? {}) as Record<string, string>;
  const missing = Object.entries(deps).filter(
    ([name]) => !(name in dependencies) && !(name in devDependencies),
  );
  if (missing.length === 0) {
    return { status: 'unchanged' };
  }
  pkg.dependencies = { ...dependencies, ...Object.fromEntries(missing) };
  const indent = /^([ \t]+)"/m.exec(source)?.[1] ?? '  ';
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const content = `${JSON.stringify(pkg, null, indent)}${source.endsWith('\n') ? '\n' : ''}`.replace(
    /\n/g,
    eol,
  );
  return { status: 'patched', content, added: missing.map(([name]) => name) };
}

/** Appends missing pinned requirements. Compares names the way pip does (case and -_. are equal). */
export function appendRequirements(
  source: string,
  requirements: Record<string, string>,
): PatchResult & { added?: string[] } {
  const present = new Set(
    source
      .split(/\r?\n/)
      .map(normalizeRequirementName)
      .filter((name): name is string => name !== null),
  );
  const missing = Object.entries(requirements).filter(
    ([name]) => !present.has(normalizeRequirementName(name) ?? name),
  );
  if (missing.length === 0) {
    return { status: 'unchanged' };
  }
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const body = source.replace(/\s+$/, '');
  const additions = missing.map(([name, version]) => `${name}==${version}`);
  const content = `${body ? body + eol : ''}${additions.join(eol)}${eol}`;
  return { status: 'patched', content, added: missing.map(([name]) => name) };
}

function normalizeRequirementName(line: string): string | null {
  const withoutComment = line.split('#')[0].trim();
  const match = /^([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(withoutComment);
  return match ? match[1].toLowerCase().replace(/[-_.]+/g, '-') : null;
}

/**
 * Index just past the call whose opening parenthesis is at `openIndex`,
 * including a trailing semicolon when present. Skips string literals. Returns
 * -1 when the parentheses never balance.
 */
function callEnd(source: string, openIndex: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
    } else if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
      if (depth === 0) {
        let j = i + 1;
        while (j < source.length && (source[j] === ' ' || source[j] === '\t')) {
          j++;
        }
        return source[j] === ';' ? j + 1 : i + 1;
      }
    }
  }
  return -1;
}
