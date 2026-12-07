import type { PathMappingConfig } from './frame-resolver';

export type TraceLanguage = 'node' | 'python' | 'unknown';

/**
 * One stack frame in the normalized form shared by every language.
 * Frames are always ordered innermost first (the frame that threw is index 0),
 * which is the native order for Node.js. Python prints the innermost frame
 * last, so the Python parser reverses it.
 */
export interface ParsedFrame {
  /** File as printed in the trace (may be empty for native frames). */
  file: string;
  /** Function as printed, without the "async " prefix. "<anonymous>" if none. */
  function: string;
  line?: number;
  column?: number;
  /** True for application code, false for libraries, runtime and native frames. */
  isApp: boolean;
  isAsync: boolean;
  /** Native or runtime-internal frame with no source file. */
  isNative: boolean;
  /** File looks minified or bundled (line numbers are not meaningful). */
  minified: boolean;
  /**
   * Repository-relative path after stripping container/build prefixes, mapping
   * dist/build/out to src and resolving source maps. Comparable with the
   * filenames in a commit diff. Undefined for native frames.
   */
  repoPath?: string;
  /** Set when a source map resolved this frame to its original position. */
  sourceMapped?: {
    file: string;
    line: number;
    column: number;
    name?: string | null;
  };
  /** The original text of the frame line. */
  raw: string;
}

export type ChainKind = 'cause' | 'context' | 'aggregate' | 'chained';

export interface ParsedStackTrace {
  language: TraceLanguage;
  errorType: string;
  /** Bracketed code such as ERR_INVALID_ARG_TYPE in "TypeError [ERR_X]: ...". */
  errorCode?: string;
  /** Full message, multi-line messages keep their newlines. */
  message: string;
  frames: ParsedFrame[];
  /** The error this one was caused by (Node "[cause]", Python "from e"). */
  cause?: ParsedStackTrace;
  /** How `cause` relates to this error. */
  causeKind?: ChainKind;
  /** Input ended mid-trace (partial frame, missing exception line). */
  truncated: boolean;
  /** Nothing recognisable as an error or trace was found. */
  malformed: boolean;
  warnings: string[];
}

export interface ParserOptions {
  /** Extra regexes (source strings) that mark a path as library code. */
  libraryPatterns?: string[];
  /** Extra regexes (source strings) that force a path to be app code. */
  appPatterns?: string[];
  /** Extra container/build root prefixes to strip, e.g. "/srv/myapp/". */
  buildPrefixes?: string[];
  /**
   * How compiled or installed frame paths map to repository files, used when
   * matching frames to commit diffs. Missing keys keep DEFAULT_PATH_MAPPING.
   */
  pathMapping?: Partial<PathMappingConfig>;
}

export function emptyTrace(
  language: TraceLanguage,
  message: string,
  warnings: string[] = [],
): ParsedStackTrace {
  return {
    language,
    errorType: 'Unknown',
    message,
    frames: [],
    truncated: false,
    malformed: true,
    warnings,
  };
}

/** The error chain as a flat list, outermost first. */
export function flattenChain(trace: ParsedStackTrace): ParsedStackTrace[] {
  const out: ParsedStackTrace[] = [];
  let cursor: ParsedStackTrace | undefined = trace;
  let guard = 0;
  while (cursor && guard++ < 50) {
    out.push(cursor);
    cursor = cursor.cause;
  }
  return out;
}
