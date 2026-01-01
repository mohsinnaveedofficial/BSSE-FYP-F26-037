import { createHash } from 'crypto';
import { fileKey, normalizeRepoPath } from '../stack-trace/path-mapper';
import {
  ParsedFrame,
  ParsedStackTrace,
  flattenChain,
} from '../stack-trace/stack-trace.types';
import { firstMessageLine, normalizeMessage } from './message-normalizer';

/**
 * Bump when the fingerprint recipe changes. It is part of the hash input, so
 * fingerprints from different versions never collide silently, and consumers
 * can store it next to the hash.
 */
export const FINGERPRINT_VERSION = 1;

export const DEFAULT_FINGERPRINT_FRAMES = 3;

export interface FingerprintComponents {
  version: number;
  errorType: string;
  message: string;
  /** "file#function" strings, in order, exactly as hashed. */
  frames: string[];
  /** Whether the frames are application frames or a library fallback. */
  frameSource: 'app' | 'library' | 'none';
}

export interface FingerprintResult {
  fingerprint: string;
  components: FingerprintComponents;
}

const GENERIC_PREFIX =
  /^(?:Object|Function|Module|exports|module\.exports|Proxy|Reflect)\./;
const ANONYMOUS = /^(?:<anonymous>|anonymous|\?|<lambda>|<listcomp>|<dictcomp>|<setcomp>|<genexpr>|<computed>|)$/i;

/** Make a function name stable across transpilers and runtimes. */
export function normalizeFunctionName(name: string, minified = false): string {
  let fn = name.trim();
  fn = fn.replace(/^async\s+/, '').replace(/^new\s+/, '');
  fn = fn.replace(/\s*\[as [^\]]+\]\s*$/, '');
  fn = fn.replace(/\.<anonymous>$/, '').replace(/\.<computed>$/, '');
  while (GENERIC_PREFIX.test(fn)) fn = fn.replace(GENERIC_PREFIX, '');
  if (/^(?:Object|Function|Module|exports)$/.test(fn)) return '<anon>';
  fn = fn.replace(/^__WEBPACK_[\w$]+__\./, '');
  if (ANONYMOUS.test(fn)) return '<anon>';
  if (minified && fn.length <= 2) return '<min>';
  // Keep Class.method, drop longer namespace chains.
  const parts = fn.split('.');
  return parts.length > 2 ? parts.slice(-2).join('.') : fn;
}

/** Last segment of a possibly namespaced type: app.db.RepositoryError -> RepositoryError */
export function normalizeErrorType(type: string): string {
  const last = (type || 'Error').split('.').pop() || 'Error';
  return last.trim() || 'Error';
}

export function frameSignature(frame: ParsedFrame): string {
  const path = frame.repoPath ?? normalizeRepoPath(frame.file);
  const file = fileKey(path) || '<unknown>';
  return `${file}#${normalizeFunctionName(frame.function, frame.minified)}`;
}

/**
 * Select the frames that identify the bug: the first `count` application
 * frames of the outermost error that has any, falling back to the causes, and
 * finally to library frames. Line and column numbers are never used, which is
 * what keeps the fingerprint stable when code above the failing line moves.
 */
export function selectFingerprintFrames(
  trace: ParsedStackTrace,
  count = DEFAULT_FINGERPRINT_FRAMES,
): { frames: ParsedFrame[]; source: 'app' | 'library' | 'none' } {
  const chain = flattenChain(trace);
  for (const link of chain) {
    const app = link.frames.filter((f) => f.isApp && !f.isNative);
    if (app.length) return { frames: app.slice(0, count), source: 'app' };
  }
  for (const link of chain) {
    const lib = link.frames.filter((f) => !f.isNative);
    if (lib.length) return { frames: lib.slice(0, 2), source: 'library' };
  }
  return { frames: [], source: 'none' };
}

export function computeTraceFingerprint(
  trace: Pick<ParsedStackTrace, 'errorType' | 'message' | 'frames' | 'cause'> &
    Partial<ParsedStackTrace>,
  frameCount = DEFAULT_FINGERPRINT_FRAMES,
): FingerprintResult {
  const full = trace as ParsedStackTrace;
  const { frames, source } = selectFingerprintFrames(full, frameCount);
  const components: FingerprintComponents = {
    version: FINGERPRINT_VERSION,
    errorType: normalizeErrorType(trace.errorType),
    message: normalizeMessage(firstMessageLine(trace.message)),
    frames: frames.map(frameSignature),
    frameSource: source,
  };
  const input = [
    `v${components.version}`,
    components.errorType,
    components.message,
    components.frames.join(';') || 'no-frame',
  ].join('|');
  return {
    fingerprint: createHash('sha256').update(input).digest('hex').slice(0, 16),
    components,
  };
}
