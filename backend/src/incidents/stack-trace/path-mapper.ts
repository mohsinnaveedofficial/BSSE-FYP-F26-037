import { SourceMap } from 'node:module';
import { ParsedFrame, ParserOptions } from './stack-trace.types';

/** Container and CI roots that never exist in the repository. */
export const DEFAULT_BUILD_ROOTS = [
  '/usr/src/app/',
  '/home/node/app/',
  '/home/app/',
  '/opt/app/',
  '/srv/app/',
  '/var/task/',
  '/var/www/',
  '/workspace/',
  '/workspaces/',
  '/github/workspace/',
  '/app/',
  '/code/',
];

const BUILD_DIRS = new Set(['dist', 'build', 'out', 'lib', 'compiled', '.next']);
const SOURCE_DIRS = new Set(['src', 'source']);
const SOURCE_ANCHORS = new Set([...BUILD_DIRS, ...SOURCE_DIRS]);

const EXTENSION =
  /\.(?:d\.ts|tsx|jsx|mts|cts|mjs|cjs|ts|js|pyc|pyi|py|map)$/i;

/**
 * Turn a path from a stack trace into a repository-relative path.
 *
 * Handles file:// URLs, Windows drive letters, webpack(-internal) URLs, bundle
 * URLs with query strings, container roots like /app/ and /usr/src/app/, and
 * maps build directories (dist/, build/, out/) to src/. The result is
 * best-effort; use {@link matchFrameToFiles} to compare it with a diff.
 */
export function normalizeRepoPath(
  file: string,
  options: Pick<ParserOptions, 'buildPrefixes'> = {},
): string {
  let p = stripRuntimePrefixes(file, options);
  // Map the build dir to src so dist/orders/x.js and src/orders/x.ts line up.
  const segs = p.split('/');
  if (segs.length > 1 && BUILD_DIRS.has(segs[0])) {
    segs[0] = 'src';
    p = segs.join('/');
  }
  return p;
}

/**
 * Repository-relative path with URL schemes, drive letters and container/CI
 * roots removed, but with build directories (dist/, build/, ...) kept. The
 * first half of {@link normalizeRepoPath}.
 */
export function stripRuntimePrefixes(
  file: string,
  options: Pick<ParserOptions, 'buildPrefixes'> = {},
): string {
  let p = file.trim().replace(/\\/g, '/');
  if (!p) return '';

  p = p.replace(/^file:\/\/\/?/i, '/');
  p = p.replace(/^webpack-internal:\/\/\//i, '');
  p = p.replace(/^webpack:\/\/[^/]*\//i, '');
  p = p.replace(/^\((?:[\w-]+)\)\//, ''); // (app-pages-browser)/ style prefixes
  p = p.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, ''); // http://host:port
  p = p.replace(/[?#].*$/, '');
  p = p.replace(/^[A-Za-z]:(?=\/)/, ''); // C:/...
  p = p.replace(/^(\.\/)+/, '');

  const roots = [...(options.buildPrefixes ?? []), ...DEFAULT_BUILD_ROOTS].map(
    (r) => r.replace(/\\/g, '/'),
  );
  const lower = p.toLowerCase();
  for (const root of roots) {
    const r = root.toLowerCase();
    if (lower.startsWith(r)) {
      p = p.slice(root.length);
      break;
    }
  }

  p = collapseDots(p);

  // Still absolute: anchor at the first src/dist/... segment, otherwise keep
  // the last three segments, which is enough to disambiguate in a diff.
  if (p.startsWith('/')) {
    const segments = p.split('/').filter(Boolean);
    const anchor = segments.findIndex((s) => SOURCE_ANCHORS.has(s));
    p = anchor >= 0
      ? segments.slice(anchor).join('/')
      : segments.slice(-3).join('/');
  }

  // Strip leading "./" segments that webpack leaves behind.
  return p.replace(/^(\.\/)+/, '');
}

/** Resolve "." and ".." segments; leading ".." that escape the root are dropped. */
function collapseDots(path: string): string {
  const absolute = path.startsWith('/');
  const out: string[] = [];
  for (const seg of path.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      out.pop();
      continue;
    }
    out.push(seg);
  }
  return (absolute ? '/' : '') + out.join('/');
}

/** Comparison key: lowercase, no extension, no leading src/dist/... segment. */
export function fileKey(path: string): string {
  let p = path.replace(/\\/g, '/').toLowerCase().replace(/^\.?\//, '');
  p = p.replace(EXTENSION, '');
  p = p.replace(/\.(?:d)$/, '');
  const segs = p.split('/').filter(Boolean);
  if (segs.length > 1 && SOURCE_ANCHORS.has(segs[0])) segs.shift();
  return segs.join('/');
}

export type FileMatchMethod = 'exact' | 'suffix' | 'basename';

export interface FileMatch {
  file: string;
  confidence: number;
  method: FileMatchMethod;
}

/**
 * Match a frame to files in a commit diff.
 *
 * - exact: same key after prefix/extension normalization (1.0)
 * - suffix: one path ends with the other on a segment boundary, at least two
 *   segments long (0.85)
 * - basename: only the file name matches (0.6 if unique among the candidates,
 *   0.35 if several files share the name)
 */
export function matchFrameToFiles(
  frame: Pick<ParsedFrame, 'repoPath' | 'file' | 'isNative'>,
  repoFiles: string[],
): FileMatch[] {
  if (frame.isNative) return [];
  const path = frame.repoPath ?? normalizeRepoPath(frame.file);
  if (!path) return [];
  const key = fileKey(path);
  if (!key) return [];
  const keySegs = key.split('/');
  const matches: FileMatch[] = [];
  const basenameHits: string[] = [];

  for (const candidate of repoFiles) {
    const ck = fileKey(candidate);
    if (!ck) continue;
    if (ck === key) {
      matches.push({ file: candidate, confidence: 1, method: 'exact' });
      continue;
    }
    const cSegs = ck.split('/');
    const shorter = Math.min(cSegs.length, keySegs.length);
    if (
      shorter >= 2 &&
      (ck.endsWith(`/${key}`) || key.endsWith(`/${ck}`))
    ) {
      matches.push({ file: candidate, confidence: 0.85, method: 'suffix' });
      continue;
    }
    if (cSegs[cSegs.length - 1] === keySegs[keySegs.length - 1]) {
      basenameHits.push(candidate);
    }
  }
  if (!matches.length) {
    const confidence = basenameHits.length === 1 ? 0.6 : 0.35;
    for (const file of basenameHits) {
      matches.push({ file, confidence, method: 'basename' });
    }
  }
  return matches.sort((a, b) => b.confidence - a.confidence);
}

export interface SourceMapPayload {
  version: number;
  sources: string[];
  mappings: string;
  names?: string[];
  file?: string;
  sourceRoot?: string;
  sourcesContent?: string[];
}

/**
 * Resolves generated (transpiled or bundled) positions to original sources
 * using standard v3 source maps. Maps are registered by generated file name.
 * Uses the SourceMap class that ships with Node.js, so there is no extra
 * dependency.
 */
export class SourceMapResolver {
  private readonly maps = new Map<string, SourceMap>();

  register(generatedFile: string, payload: SourceMapPayload | string): void {
    const parsed: SourceMapPayload =
      typeof payload === 'string'
        ? (JSON.parse(payload) as SourceMapPayload)
        : payload;
    this.maps.set(
      this.keyOf(generatedFile),
      new SourceMap(parsed as unknown as ConstructorParameters<typeof SourceMap>[0]),
    );
  }

  has(generatedFile: string): boolean {
    return this.maps.has(this.keyOf(generatedFile));
  }

  /**
   * @param line 1-based generated line, as printed in traces
   * @param column 1-based generated column, as printed in traces
   */
  resolve(
    generatedFile: string,
    line: number,
    column: number,
  ): { file: string; line: number; column: number; name: string | null } | null {
    const map = this.maps.get(this.keyOf(generatedFile));
    if (!map) return null;
    const entry = map.findEntry(Math.max(0, line - 1), Math.max(0, column - 1));
    if (!entry || !('originalSource' in entry) || !entry.originalSource) {
      return null;
    }
    return {
      file: entry.originalSource,
      line: entry.originalLine + 1,
      column: entry.originalColumn + 1,
      name: (entry as { name?: string }).name ?? null,
    };
  }

  private keyOf(file: string): string {
    return file
      .replace(/\\/g, '/')
      .replace(/[?#].*$/, '')
      .split('/')
      .pop()!
      .toLowerCase();
  }
}

/**
 * Fill in `repoPath` (and `sourceMapped` when a resolver is supplied) on frames.
 * Returns new frame objects; the input is not modified.
 */
export function mapFramesToRepo(
  frames: ParsedFrame[],
  options: Pick<ParserOptions, 'buildPrefixes'> & {
    sourceMaps?: SourceMapResolver;
  } = {},
): ParsedFrame[] {
  return frames.map((frame) => {
    if (frame.isNative || !frame.file) return frame;
    const next: ParsedFrame = { ...frame };
    if (options.sourceMaps && frame.line && frame.column) {
      const original = options.sourceMaps.resolve(
        frame.file,
        frame.line,
        frame.column,
      );
      if (original) {
        next.sourceMapped = original;
        next.repoPath = normalizeRepoPath(original.file, options);
        return next;
      }
    }
    next.repoPath = normalizeRepoPath(frame.file, options);
    return next;
  });
}
