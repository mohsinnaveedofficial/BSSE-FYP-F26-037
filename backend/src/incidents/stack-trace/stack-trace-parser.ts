import { parseNodeStackTrace } from './node-stack-parser';
import { parsePythonStackTrace } from './python-stack-parser';
import {
  ParsedStackTrace,
  ParserOptions,
  TraceLanguage,
  emptyTrace,
} from './stack-trace.types';

export * from './stack-trace.types';
export { parseNodeStackTrace, parseFrameLine } from './node-stack-parser';
export { parsePythonStackTrace } from './python-stack-parser';
export {
  SourceMapResolver,
  fileKey,
  mapFramesToRepo,
  matchFrameToFiles,
  normalizeRepoPath,
  stripRuntimePrefixes,
} from './path-mapper';
export {
  DEFAULT_PATH_MAPPING,
  candidatePaths,
  mergePathMapping,
  resolveFrameFile,
} from './frame-resolver';
export type { FrameResolution, PathMappingConfig } from './frame-resolver';

/** Guess the language of a trace from its shape. */
export function detectTraceLanguage(text: string): TraceLanguage {
  if (
    /Traceback \(most recent call last\)/.test(text) ||
    /^\s*File "[^"]*", line \d+/m.test(text)
  ) {
    return 'python';
  }
  if (/^\s*at\s+\S/m.test(text)) return 'node';
  if (/^\s*[A-Za-z_$][\w$.]*(?:Error|Exception)\b/m.test(text)) return 'node';
  return 'unknown';
}

/**
 * Parse a stack trace of either language into the normalized structure.
 * Never throws: unusable input yields `malformed: true`.
 */
export function parseStackTrace(
  text: string,
  options: ParserOptions & { language?: TraceLanguage } = {},
): ParsedStackTrace {
  if (typeof text !== 'string' || !text.trim()) {
    return emptyTrace('unknown', '', ['empty-input']);
  }
  try {
    const language = options.language ?? detectTraceLanguage(text);
    if (language === 'python') return parsePythonStackTrace(text, options);
    if (language === 'node') return parseNodeStackTrace(text, options);
    return emptyTrace('unknown', text.trim().split('\n')[0].slice(0, 300), [
      'unrecognised-format',
    ]);
  } catch (error) {
    return emptyTrace('unknown', text.trim().split('\n')[0].slice(0, 300), [
      `parser-error:${error instanceof Error ? error.message : String(error)}`,
    ]);
  }
}
