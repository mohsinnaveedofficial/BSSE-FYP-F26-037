import {
  cleanTraceText,
  isLibraryPath,
  isNativeFile,
} from './frame-utils';
import { mapFramesToRepo } from './path-mapper';
import {
  ChainKind,
  ParsedFrame,
  ParsedStackTrace,
  ParserOptions,
  emptyTrace,
} from './stack-trace.types';

const CAUSE_LINE =
  /^\s*The above exception was the direct cause of the following exception:\s*$/;
const CONTEXT_LINE =
  /^\s*During handling of the above exception, another exception occurred:\s*$/;
const TRACEBACK_LINE = /^\s*(?:Exception Group )?Traceback \(most recent call last\):\s*$/;
const FRAME_LINE = /^\s*File "(?<file>[^"]*)", line (?<line>\d+)(?:, in (?<fn>.+?))?\s*$/;
const PARTIAL_FRAME = /^\s*File "/;
const CARET_LINE = /^[\s~^]+$/;
const EXCEPTION_LINE =
  /^(?<type>[A-Za-z_][\w.]*)(?::[ \t]?(?<msg>[\s\S]*))?$/;

interface Section {
  kind: ChainKind | null; // relation to the previous (earlier-printed) section
  lines: string[];
}

/**
 * Parse a Python traceback. Handles chained exceptions ("direct cause" and
 * "During handling"), Python 3.11+ caret lines, exception groups, async code
 * (frames whose source line contains `await` are flagged), multi-line
 * exception messages, log prefixes before the traceback and truncated input.
 *
 * Python prints the oldest exception first and the innermost frame last.
 * The returned structure puts the final (outermost) exception at the top, its
 * cause in `cause`, and frames innermost first, like the Node parser.
 */
export function parsePythonStackTrace(
  input: string,
  options: ParserOptions = {},
): ParsedStackTrace {
  const text = cleanTraceText(input);
  if (!text) return emptyTrace('python', '', ['empty-input']);
  if (/Exception Group Traceback/.test(text)) {
    return parseExceptionGroup(text, options);
  }
  return parseChain(text, options);
}

/**
 * Python 3.11+ exception groups draw a "|" gutter and separate the
 * sub-exceptions with "+---- 1 ----" rules. The group header becomes the
 * primary error and the first sub-exception its cause (kind "aggregate").
 */
function parseExceptionGroup(
  text: string,
  options: ParserOptions,
): ParsedStackTrace {
  const parts: string[][] = [[]];
  for (const line of text.split('\n')) {
    if (/^\s*\+[-+ ]*\d*[-+ ]*$/.test(line) && /-{3,}/.test(line)) {
      if (parts[parts.length - 1].length) parts.push([]);
      continue;
    }
    parts[parts.length - 1].push(line.replace(/^\s*[|+]\s?/, ''));
  }
  const traces = parts
    .filter((p) => p.some((l) => l.trim()))
    .map((p) => parseChain(p.join('\n'), options));
  const primary = traces[0] ?? emptyTrace('python', '', ['no-traceback-found']);
  if (traces[1] && !primary.cause) {
    primary.cause = traces[1];
    primary.causeKind = 'aggregate';
  }
  if (traces.length > 2) primary.warnings.push('exception-group-more-subexceptions');
  return primary;
}

function parseChain(text: string, options: ParserOptions): ParsedStackTrace {
  const sections = splitSections(text.split('\n'));
  const traces = sections.map((s, i) => buildTrace(s, options, i === 0));

  // sections[i] is printed before sections[i + 1]; the last one is primary.
  const last = traces.length - 1;
  for (let i = last; i > 0; i--) {
    traces[i].cause = traces[i - 1];
    traces[i].causeKind = sections[i].kind ?? 'cause';
  }
  return traces[last];
}

function splitSections(lines: string[]): Section[] {
  const sections: Section[] = [{ kind: null, lines: [] }];
  for (const line of lines) {
    if (CAUSE_LINE.test(line) || CONTEXT_LINE.test(line)) {
      sections.push({
        kind: CAUSE_LINE.test(line) ? 'cause' : 'context',
        lines: [],
      });
      continue;
    }
    sections[sections.length - 1].lines.push(line);
  }
  return sections;
}

function buildTrace(
  section: Section,
  options: ParserOptions,
  isFirst: boolean,
): ParsedStackTrace {
  const lines = section.lines;
  const warnings: string[] = [];
  const tbIndex = lines.findIndex((l) => TRACEBACK_LINE.test(l));
  const preamble = (tbIndex > 0 ? lines.slice(0, tbIndex) : [])
    .join('\n')
    .trim();

  const frames: ParsedFrame[] = [];
  let lastFrameEnd = -1; // index of the last line that belongs to a frame
  let truncated = false;

  for (let i = Math.max(0, tbIndex + 1); i < lines.length; i++) {
    const line = lines[i];
    const m = FRAME_LINE.exec(line);
    if (m?.groups) {
      const frame = frameFromMatch(m.groups, line, options);
      // Source line(s) follow; look for `await` to flag async frames.
      let j = i + 1;
      while (
        j < lines.length &&
        /^\s/.test(lines[j]) &&
        !FRAME_LINE.test(lines[j])
      ) {
        if (/\bawait\b/.test(lines[j]) && !CARET_LINE.test(lines[j])) {
          frame.isAsync = true;
        }
        j++;
      }
      frames.push(frame);
      lastFrameEnd = j - 1;
      i = j - 1;
      continue;
    }
    if (PARTIAL_FRAME.test(line)) {
      truncated = true;
      warnings.push('partial-final-frame-dropped');
      lastFrameEnd = i;
      continue;
    }
  }

  // The exception line is the first non-indented, non-blank line after the
  // last frame. Everything from there to the end of the section is the message.
  let exceptionIdx = -1;
  for (let i = lastFrameEnd + 1; i < lines.length; i++) {
    if (lines[i].trim() && !/^\s/.test(lines[i]) && !CARET_LINE.test(lines[i])) {
      exceptionIdx = i;
      break;
    }
  }
  if (exceptionIdx === -1 && frames.length === 0 && tbIndex === -1) {
    // No traceback markers at all: maybe a bare "ValueError: x" line.
    exceptionIdx = lines.findIndex(
      (l) => l.trim() && EXCEPTION_LINE.test(l.trim()) && /Error|Exception|Exit/.test(l),
    );
  }

  let errorType = 'Unknown';
  let message = preamble;
  if (exceptionIdx >= 0) {
    const body = lines.slice(exceptionIdx).join('\n').replace(/\s+$/, '');
    const m = EXCEPTION_LINE.exec(body.trimStart());
    if (m?.groups && looksLikeExceptionName(m.groups.type)) {
      errorType = m.groups.type;
      message = (m.groups.msg ?? '').trim();
    } else {
      message = body.trim();
      warnings.push('unrecognised-exception-line');
    }
  } else if (frames.length || tbIndex >= 0) {
    truncated = true;
    warnings.push('missing-exception-line');
    if (!isFirst) warnings.push('chained-section-truncated');
  }

  if (!frames.length && errorType === 'Unknown' && !message) {
    return emptyTrace('python', '', ['no-traceback-found']);
  }
  if (!frames.length) warnings.push('no-frames');

  return {
    language: 'python',
    errorType,
    message,
    // Python prints the innermost frame last; normalize to innermost first.
    frames: mapFramesToRepo(frames.reverse(), options),
    truncated,
    malformed: !frames.length && errorType === 'Unknown',
    warnings,
  };
}

function looksLikeExceptionName(name: string): boolean {
  const last = name.split('.').pop() ?? name;
  return /^[A-Z]/.test(last) || /Error|Exception|Exit|Interrupt|Warning/.test(last);
}

function frameFromMatch(
  groups: Record<string, string | undefined>,
  raw: string,
  options: ParserOptions,
): ParsedFrame {
  const file = groups.file ?? '';
  const native = isNativeFile(file);
  return {
    file,
    function: groups.fn ?? '<module>',
    line: Number(groups.line),
    column: undefined,
    isApp: !isLibraryPath(file, 'python', options),
    isAsync: false,
    isNative: native,
    minified: false,
    raw: raw.trim(),
  };
}
