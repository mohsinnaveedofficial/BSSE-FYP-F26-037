import { stripRuntimePrefixes } from './path-mapper';

/**
 * How compiled or installed paths in stack frames map back to repository
 * files. Configurable per project through the detector config
 * (`parser.pathMapping`); anything left out keeps the default.
 */
export interface PathMappingConfig {
  /**
   * Build output directory (repository-relative, after container roots are
   * stripped) -> source directories to try. '' is the repository root. The
   * unmapped path is always tried as well.
   */
  outputDirs: Record<string, string[]>;
  /** Compiled extension -> source extensions to try. The original is always tried too. */
  extensions: Record<string, string[]>;
  /** Directories whose content is installed Python packages; the rest of the path is package-relative. */
  pythonPackageDirs: string[];
  /** Repository directories a package-relative Python path may live under ('' = root). */
  pythonSourceRoots: string[];
  /** Extra container/CI roots to strip, like ParserOptions.buildPrefixes. */
  buildPrefixes: string[];
}

export const DEFAULT_PATH_MAPPING: PathMappingConfig = {
  outputDirs: {
    '.next/server': ['', 'src'],
    dist: ['src', ''],
    build: ['src', ''],
    out: ['src', ''],
    lib: ['src', ''],
  },
  extensions: {
    '.js': ['.ts', '.tsx', '.js', '.jsx'],
    '.mjs': ['.mts', '.ts', '.tsx', '.mjs', '.js'],
    '.cjs': ['.cts', '.ts', '.tsx', '.cjs', '.js'],
    '.pyc': ['.py'],
  },
  pythonPackageDirs: ['site-packages', 'dist-packages'],
  pythonSourceRoots: ['', 'src'],
  buildPrefixes: [],
};

export type ResolveStatus = 'matched' | 'ambiguous' | 'unmatched';
export type ResolveMethod =
  | 'source-map'
  | 'exact'
  | 'mapped'
  | 'python-package'
  | 'suffix'
  | 'basename';

export interface FrameResolution {
  status: ResolveStatus;
  /** The repository file, only when status is 'matched'. */
  file: string | null;
  method: ResolveMethod | null;
  /** 1 source map or exact, 0.95 mapped, 0.85 suffix, 0.6 basename, 0 otherwise. */
  confidence: number;
  /** Every repository file that fits; more than one means 'ambiguous'. */
  candidates: string[];
}

export interface ResolvableFrame {
  file: string;
  isNative?: boolean;
  sourceMapped?: { file: string } | null;
}

const CONFIDENCE: Record<ResolveMethod, number> = {
  'source-map': 1,
  exact: 1,
  mapped: 0.95,
  'python-package': 0.95,
  suffix: 0.85,
  basename: 0.6,
};

export function mergePathMapping(
  partial: Partial<PathMappingConfig> | undefined,
  buildPrefixes: string[] = [],
): PathMappingConfig {
  const p = partial ?? {};
  return {
    outputDirs: { ...DEFAULT_PATH_MAPPING.outputDirs, ...(p.outputDirs ?? {}) },
    extensions: { ...DEFAULT_PATH_MAPPING.extensions, ...(p.extensions ?? {}) },
    pythonPackageDirs: p.pythonPackageDirs ?? DEFAULT_PATH_MAPPING.pythonPackageDirs,
    pythonSourceRoots: p.pythonSourceRoots ?? DEFAULT_PATH_MAPPING.pythonSourceRoots,
    buildPrefixes: [...(p.buildPrefixes ?? []), ...buildPrefixes],
  };
}

/** Problems with a project's pathMapping, for detector-config validation. */
export function validatePathMapping(p: Partial<PathMappingConfig> | undefined): string[] {
  const problems: string[] = [];
  if (!p) return problems;
  const strings = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string');
  for (const [k, v] of Object.entries(p.outputDirs ?? {})) {
    if (!strings(v)) problems.push(`parser.pathMapping.outputDirs.${k} must be a list of strings`);
  }
  for (const [k, v] of Object.entries(p.extensions ?? {})) {
    if (!k.startsWith('.') || !strings(v) || !(v as string[]).every((e) => e.startsWith('.'))) {
      problems.push(`parser.pathMapping.extensions.${k} must map ".ext" to a list of ".ext"`);
    }
  }
  for (const key of ['pythonPackageDirs', 'pythonSourceRoots', 'buildPrefixes'] as const) {
    if (p[key] !== undefined && !strings(p[key])) problems.push(`parser.pathMapping.${key} must be a list of strings`);
  }
  return problems;
}

function clean(path: string): string {
  return path.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
}

function join(dir: string, rest: string): string {
  const d = clean(dir).replace(/\/+$/, '');
  return d ? `${d}/${rest}` : rest;
}

function extOf(path: string): string {
  const m = /\.[^./]+$/.exec(path);
  return m ? m[0].toLowerCase() : '';
}

/** "__pycache__/orders.cpython-312.pyc" -> "orders.pyc" so the .pyc mapping applies. */
function undoPycache(path: string): string {
  return path.replace(/(^|\/)__pycache__\/([^/]+?)\.[a-z]+-\d+(\.opt-\d)?\.pyc$/i, '$1$2.pyc');
}

function withExtensions(path: string, cfg: PathMappingConfig): string[] {
  const ext = extOf(path);
  const stem = ext ? path.slice(0, -ext.length) : path;
  const alts = (cfg.extensions[ext] ?? []).map((e) => stem + e);
  return [...new Set([...alts, path])];
}

interface Candidates {
  method: 'exact' | 'mapped' | 'python-package';
  paths: string[];
}

/** Candidate repository paths for one frame path, most specific first. */
export function candidatePaths(file: string, cfg: PathMappingConfig = DEFAULT_PATH_MAPPING): Candidates[] {
  const raw = file.replace(/\\/g, '/');
  const segs = raw.split('/');
  // Installed Python package: everything after the last site-packages/dist-packages.
  let pkgIdx = -1;
  segs.forEach((s, i) => {
    if (cfg.pythonPackageDirs.includes(s)) pkgIdx = i;
  });
  if (pkgIdx >= 0 && pkgIdx < segs.length - 1) {
    const rel = undoPycache(segs.slice(pkgIdx + 1).join('/'));
    const paths = cfg.pythonSourceRoots.flatMap((r) => withExtensions(join(r, rel), cfg));
    return [{ method: 'python-package', paths: [...new Set(paths)] }];
  }
  const p = undoPycache(clean(stripRuntimePrefixes(raw, { buildPrefixes: cfg.buildPrefixes })));
  if (!p) return [];
  const out: Candidates[] = [{ method: 'exact', paths: [p] }];
  const mapped: string[] = [];
  const dirs = Object.keys(cfg.outputDirs).sort((a, b) => b.length - a.length);
  for (const dir of dirs) {
    const prefix = `${clean(dir).replace(/\/+$/, '')}/`;
    if (p.startsWith(prefix)) {
      const rest = p.slice(prefix.length);
      for (const to of cfg.outputDirs[dir]) mapped.push(...withExtensions(join(to, rest), cfg));
      break; // longest matching output dir only
    }
  }
  mapped.push(...withExtensions(p, cfg).filter((x) => x !== p));
  if (mapped.length) out.push({ method: 'mapped', paths: [...new Set(mapped)].filter((x) => x !== p) });
  return out;
}

function trailingCommon(a: string[], b: string[]): number {
  let k = 0;
  while (k < a.length && k < b.length && a[a.length - 1 - k] === b[b.length - 1 - k]) k++;
  return k;
}

function resolvePath(file: string, repoFiles: string[], cfg: PathMappingConfig): FrameResolution {
  const repo = [...new Set(repoFiles.map(clean))].sort();
  const repoSet = new Set(repo);
  const groups = candidatePaths(file, cfg);
  if (!groups.length) return unmatched();

  // 1. Exact path or mapped candidates that exist in the repository.
  const hits = new Map<string, ResolveMethod>();
  for (const g of groups) {
    for (const path of g.paths) {
      if (repoSet.has(path) && !hits.has(path)) hits.set(path, g.method);
    }
  }
  if (hits.size === 1) {
    const [[f, method]] = [...hits.entries()];
    return { status: 'matched', file: f, method, confidence: CONFIDENCE[method], candidates: [f] };
  }
  if (hits.size > 1) return ambiguous([...hits.keys()]);

  // 2. Same trailing path (at least two segments) as a candidate: monorepos,
  //    unknown container roots. The longest shared tail wins; a tie is ambiguous.
  const variants = groups.flatMap((g) => g.paths).map((v) => v.split('/'));
  let best = 0;
  let bestFiles = new Set<string>();
  for (const f of repo) {
    const fs = f.split('/');
    const k = Math.max(0, ...variants.map((v) => trailingCommon(v, fs)));
    if (k < 2) continue;
    if (k > best) {
      best = k;
      bestFiles = new Set([f]);
    } else if (k === best) {
      bestFiles.add(f);
    }
  }
  if (bestFiles.size === 1) {
    const [f] = [...bestFiles];
    return { status: 'matched', file: f, method: 'suffix', confidence: CONFIDENCE.suffix, candidates: [f] };
  }
  if (bestFiles.size > 1) return ambiguous([...bestFiles]);

  // 3. File name only.
  const names = new Set(variants.map((v) => v[v.length - 1]));
  const byName = repo.filter((f) => names.has(f.split('/').pop() as string));
  if (byName.length === 1) {
    return { status: 'matched', file: byName[0], method: 'basename', confidence: CONFIDENCE.basename, candidates: byName };
  }
  if (byName.length > 1) return ambiguous(byName);
  return unmatched();
}

function unmatched(): FrameResolution {
  return { status: 'unmatched', file: null, method: null, confidence: 0, candidates: [] };
}

function ambiguous(files: string[]): FrameResolution {
  return { status: 'ambiguous', file: null, method: null, confidence: 0, candidates: [...files].sort() };
}

/**
 * The repository file a stack frame points at.
 *
 * Order: the source-mapped path (when a source map resolved the frame, or the
 * runtime already printed source paths), then the compiled path with build
 * output dirs mapped to source dirs and compiled extensions to source
 * extensions, then Python package-relative paths. Only files in `repoFiles`
 * count, so the repository decides which candidate exists. When several
 * files fit equally well the result is 'ambiguous' with all of them; nothing
 * is guessed.
 */
export function resolveFrameFile(
  frame: ResolvableFrame,
  repoFiles: string[],
  config: PathMappingConfig = DEFAULT_PATH_MAPPING,
): FrameResolution {
  if (frame.isNative || !frame.file) return unmatched();
  if (frame.sourceMapped?.file) {
    const viaMap = resolvePath(frame.sourceMapped.file, repoFiles, config);
    if (viaMap.status === 'matched' && (viaMap.method === 'exact' || viaMap.method === 'mapped')) {
      return { ...viaMap, method: 'source-map', confidence: CONFIDENCE['source-map'] };
    }
    if (viaMap.status !== 'unmatched') return viaMap;
  }
  return resolvePath(frame.file, repoFiles, config);
}
