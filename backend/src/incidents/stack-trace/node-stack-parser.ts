import {
  cleanTraceText,
  isLibraryPath,
  isMinifiedFile,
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

const FRAME_LINE = /^\s*at\s+\S/;
const CAUSE_MARKER =
  /^\s*(?:\[cause\]|\[errors\]|Caused by|Cause|Original error):\s*(.*)$/i;
const HEADER =
  /^(?<type>[A-Za-z_$][\w$.]*)(?:\s*\[(?<code>[\w$.-]+)\])?:\s?(?<msg>.*)$/;
const EMBEDDED_HEADER =
  /(?:^|[\s(])(?<type>[A-Za-z_$][\w$.]*(?:Error|Exception|Rejection))(?:\s*\[(?<code>[\w$.-]+)\])?:\s?(?<msg>.*)$/;
const LOG_LEVEL = /^(?:ERROR|WARN|WARNING|INFO|DEBUG|FATAL|TRACE|CRITICAL)$/;
const BARE_ERROR_NAME = /^[A-Za-z_$][\w$.]*(?:Error|Exception)$/;

interface Section {
  kind: ChainKind | null;
  header: string[];
  frames: string[];
}

/**
 * Parse a Node.js / V8 stack trace (plain text, as in `error.stack` or a log
 * line). Supports async frames, `new` frames, `[cause]` and `Caused by:`
 * chains, AggregateError, eval frames, ESM `file://` URLs, Windows paths,
 * webpack URLs, multi-line messages and truncated input.
 */
export function parseNodeStackTrace(
  input: string,
  options: ParserOptions = {},
): ParsedStackTrace {
  const text = cleanTraceText(input);
  if (!text) return emptyTrace('node', '', ['empty-input']);

  const sections = splitSections(text.split('\n'));
  const parsed = sections.map((s) => buildTrace(s, options));

  // Attach each following section as the cause of the previous one.
  for (let i = 0; i < parsed.length - 1; i++) {
    parsed[i].cause = parsed[i + 1];
    parsed[i].causeKind = sections[i + 1].kind ?? 'chained';
  }
  const primary = parsed[0];
  const lastSection = parsed[parsed.length - 1];
  if (lastSection.truncated) primary.truncated = true;
  return primary;
}

function splitSections(lines: string[]): Section[] {
  const sections: Section[] = [{ kind: null, header: [], frames: [] }];
  let current = sections[0];
  let inErrorsList = false;

  for (const line of lines) {
    const marker = CAUSE_MARKER.exec(line);
    if (marker && !FRAME_LINE.test(line)) {
      const label = line.trim().toLowerCase();
      inErrorsList = label.startsWith('[errors]');
      current = {
        kind: inErrorsList
          ? 'aggregate'
          : label.startsWith('[cause]') || label.startsWith('cause')
            ? 'cause'
            : 'chained',
        header: [],
        frames: [],
      };
      sections.push(current);
      const rest = marker[1].trim().replace(/^\[\s*$/, '');
      if (rest) current.header.push(rest);
      continue;
    }

    if (FRAME_LINE.test(line)) {
      current.frames.push(line);
      continue;
    }

    if (current.frames.length > 0) {
      // After frames: a new error header starts a chained section, blank
      // lines, inspect noise ("{ code: 'X' }", "... 7 lines matching ...") and
      // closing brackets are ignored.
      const trimmed = line.trim().replace(/^\[\s*/, '');
      const header = HEADER.exec(trimmed);
      if (
        header?.groups &&
        BARE_ERROR_NAME.test(header.groups.type) &&
        !LOG_LEVEL.test(header.groups.type)
      ) {
        current = {
          kind: inErrorsList ? 'aggregate' : 'chained',
          header: [trimmed],
          frames: [],
        };
        sections.push(current);
      }
      continue;
    }

    if (line.trim() || current.header.length) current.header.push(line);
  }
  return sections;
}

function buildTrace(section: Section, options: ParserOptions): ParsedStackTrace {
  const warnings: string[] = [];
  const header = parseHeader(section.header);
  let truncated = false;

  const frames: ParsedFrame[] = [];
  for (let i = 0; i < section.frames.length; i++) {
    const frame = parseFrameLine(section.frames[i], options);
    if (frame) {
      frames.push(frame);
    } else if (i === section.frames.length - 1) {
      truncated = true; // the cut-off final line
      warnings.push('partial-final-frame-dropped');
    } else {
      warnings.push(`unparsed-frame:${section.frames[i].trim().slice(0, 60)}`);
    }
  }

  if (section.frames.length === 0 && !header.recognised) {
    return {
      ...emptyTrace('node', header.message, ['no-error-header', 'no-frames']),
    };
  }
  if (!section.frames.length) warnings.push('no-frames');

  return {
    language: 'node',
    errorType: header.type,
    errorCode: header.code,
    message: header.message,
    frames: mapFramesToRepo(frames, options),
    truncated,
    malformed: false,
    warnings,
  };
}

interface Header {
  type: string;
  code?: string;
  message: string;
  recognised: boolean;
}

function parseHeader(lines: string[]): Header {
  const cleaned = lines.map((l) => l.replace(/\s+$/, ''));
  while (cleaned.length && !cleaned[0].trim()) cleaned.shift();
  if (!cleaned.length) {
    return { type: 'Error', message: '', recognised: false };
  }
  const first = cleaned[0].trim();
  const rest = cleaned.slice(1);

  let m = HEADER.exec(first);
  if (m?.groups && LOG_LEVEL.test(m.groups.type)) m = null;
  if (!m?.groups) m = EMBEDDED_HEADER.exec(first);

  if (m?.groups) {
    const message = [m.groups.msg, ...rest.map(dedent(rest))].join('\n').trim();
    return {
      type: m.groups.type,
      code: m.groups.code,
      message,
      recognised: true,
    };
  }
  // Unstructured text before the frames: treat it as the message of an Error.
  const message = [first, ...rest.map(dedent(rest))].join('\n').trim();
  return { type: 'Error', message, recognised: false };
}

function dedent(lines: string[]): (line: string) => string {
  const indents = lines
    .filter((l) => l.trim())
    .map((l) => /^\s*/.exec(l)![0].length);
  const min = indents.length ? Math.min(...indents) : 0;
  return (line) => line.slice(Math.min(min, /^\s*/.exec(line)![0].length));
}

/** Find the "(...)" group that closes the line, honouring nested parentheses. */
function splitFunctionAndLocation(
  body: string,
): { fn: string; loc: string } | null {
  if (!body.endsWith(')')) {
    return { fn: '', loc: body };
  }
  let depth = 0;
  for (let i = body.length - 1; i >= 0; i--) {
    const ch = body[i];
    if (ch === ')') depth++;
    else if (ch === '(') {
      depth--;
      if (depth === 0) {
        const fn = body.slice(0, i).trim();
        const loc = body.slice(i + 1, -1).trim();
        return { fn, loc };
      }
    }
  }
  return null; // unbalanced parentheses: a truncated line
}

export function parseFrameLine(
  line: string,
  options: ParserOptions = {},
): ParsedFrame | null {
  // util.inspect appends " {" when the error carries extra properties.
  const raw = line.trim().replace(/\s*\{\s*$/, '');
  const body = raw.replace(/^at\s+/, '');
  if (!body) return null;
  // "fn (location" with no closing parenthesis is a cut-off line.
  if (!body.endsWith(')') && /\s\(/.test(body)) return null;

  const split = splitFunctionAndLocation(body);
  if (!split) return null;
  let { fn, loc } = split;

  let isAsync = false;
  if (/^async\s+/.test(fn)) {
    isAsync = true;
    fn = fn.replace(/^async\s+/, '');
  }
  if (!fn && /^async\s+/.test(loc)) {
    // "at async file:1:2" never happens but keep the flag if it does.
    isAsync = true;
    loc = loc.replace(/^async\s+/, '');
  }

  // eval frames: "eval at foo (file:1:2), <anonymous>:3:4" -> use the origin.
  const evalMatch = /^eval at .*?\((.+?):(\d+):(\d+)\)/.exec(loc);
  if (evalMatch) {
    loc = `${evalMatch[1]}:${evalMatch[2]}:${evalMatch[3]}`;
  }

  let file = loc;
  let lineNo: number | undefined;
  let column: number | undefined;
  const full = /^(.*?):(\d+):(\d+)$/.exec(loc);
  const lineOnly = /^(.*):(\d+)$/.exec(loc);
  if (full) {
    file = full[1];
    lineNo = Number(full[2]);
    column = Number(full[3]);
  } else if (lineOnly && !/^(node|file|https?|webpack[\w-]*):\/*$/i.test(lineOnly[1])) {
    file = lineOnly[1];
    lineNo = Number(lineOnly[2]);
  }

  // "Promise.all (index 0)", "<anonymous>", "native" have no file.
  if (/^index \d+$/.test(loc) || /^native$/i.test(loc)) file = '';
  const native = isNativeFile(file) || /^node:/.test(file);

  // A frame line with neither a function nor anything path-like is garbage.
  if (!fn && !file) return null;
  if (!fn && !/[\\/:.]/.test(file) && !native) return null;

  const functionName = fn || '<anonymous>';
  return {
    file,
    function: functionName,
    line: lineNo,
    column,
    isApp: !isLibraryPath(file, 'node', options),
    isAsync,
    isNative: native,
    minified: isMinifiedFile(file, lineNo, column),
    raw,
  };
}
