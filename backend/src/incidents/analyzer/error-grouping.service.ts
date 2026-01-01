import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { LokiLogEntry } from '../telemetry/loki-client.service';
import { ErrorGroupSummary } from '../entities/incident.entity';
import {
  FINGERPRINT_VERSION,
  FingerprintComponents,
  computeTraceFingerprint,
  normalizeErrorType,
} from '../fingerprint/fingerprint';
import { normalizeMessage } from '../fingerprint/message-normalizer';
import { NoiseFilter } from '../fingerprint/noise-filter';
import {
  ParsedFrame,
  ParsedStackTrace,
  ParserOptions,
  parseStackTrace,
} from '../stack-trace/stack-trace-parser';

export interface ParsedError {
  message: string;
  stackTrace?: string;
  topFrame?: {
    file: string;
    function: string;
    line?: number;
    repoPath?: string;
  };
  fingerprint: string;
  errorType?: string;
  trace?: ParsedStackTrace;
  components?: FingerprintComponents;
  /** Id of the ignore rule that matched, if this is known noise. */
  ignoredBy?: string;
}

export interface GroupingOptions {
  noise?: NoiseFilter;
  parser?: ParserOptions;
  /** Number of application frames hashed into the fingerprint. */
  fingerprintFrames?: number;
}

export interface GroupingResult {
  groups: ErrorGroupSummary[];
  /** Ignored events per rule id (post-deploy window only). */
  ignored: Record<string, number>;
  /** Error events that produced a group (post-deploy window only). */
  considered: number;
  /** Events whose stack trace could not be parsed (fingerprinted by message). */
  unparsed: number;
  baselineFingerprints: string[];
}

const CONTINUATION =
  /^\s+(?:at\s|File\s"|\.\.\.|[\^~]+\s*$)|^(?:Caused by:|During handling of the above|The above exception was)/;
const PYTHON_EXCEPTION_LINE = /^[A-Za-z_][\w.]*(?:Error|Exception|Exit|Warning)\b/;

@Injectable()
export class ErrorGroupingService {
  /**
   * Group post-deploy log entries by fingerprint and identify which are new
   * compared to the baseline log entries.
   */
  groupErrors(
    postDeployLogs: LokiLogEntry[],
    baselineLogs: LokiLogEntry[] = [],
    options: GroupingOptions = {},
  ): ErrorGroupSummary[] {
    return this.groupErrorsDetailed(postDeployLogs, baselineLogs, options)
      .groups;
  }

  groupErrorsDetailed(
    postDeployLogs: LokiLogEntry[],
    baselineLogs: LokiLogEntry[] = [],
    options: GroupingOptions = {},
  ): GroupingResult {
    const baselineFingerprints = new Set<string>();
    for (const log of this.joinMultilineEntries(baselineLogs)) {
      const parsed = this.parseLogEntry(log.line, options);
      if (parsed && !parsed.ignoredBy) {
        baselineFingerprints.add(parsed.fingerprint);
      }
    }

    const groups = new Map<string, ErrorGroupSummary>();
    const ignored: Record<string, number> = {};
    let considered = 0;
    let unparsed = 0;

    for (const log of this.joinMultilineEntries(postDeployLogs)) {
      const parsed = this.parseLogEntry(log.line, options);
      if (!parsed) {
        continue;
      }
      if (parsed.ignoredBy) {
        ignored[parsed.ignoredBy] = (ignored[parsed.ignoredBy] ?? 0) + 1;
        continue;
      }
      considered += 1;
      if (!parsed.trace || parsed.trace.malformed || !parsed.trace.frames.length) {
        unparsed += 1;
      }
      const existing = groups.get(parsed.fingerprint);
      if (existing) {
        existing.count += 1;
        if (!existing.sampleStackTrace && parsed.stackTrace) {
          existing.sampleStackTrace = parsed.stackTrace;
        }
      } else {
        groups.set(parsed.fingerprint, {
          fingerprint: parsed.fingerprint,
          count: 1,
          message: parsed.message,
          topFrame: parsed.topFrame,
          sampleStackTrace: parsed.stackTrace,
          isNew: !baselineFingerprints.has(parsed.fingerprint),
          errorType: parsed.errorType,
          fingerprintVersion: FINGERPRINT_VERSION,
          frames: parsed.trace
            ? parsed.trace.frames.slice(0, 8).map(toSummaryFrame)
            : undefined,
        });
      }
    }

    // Sort by count descending, prioritizing new fingerprints
    const sorted = Array.from(groups.values()).sort((a, b) => {
      if (a.isNew !== b.isNew) {
        return a.isNew ? -1 : 1;
      }
      return b.count - a.count;
    });
    return {
      groups: sorted,
      ignored,
      considered,
      unparsed,
      baselineFingerprints: Array.from(baselineFingerprints),
    };
  }

  /**
   * Re-join stack trace lines that a log shipper split into separate entries
   * (no multiline stage in Promtail). Only consecutive lines of one stream are
   * merged, and only when they look like a trace continuation.
   */
  joinMultilineEntries(entries: LokiLogEntry[]): LokiLogEntry[] {
    const out: LokiLogEntry[] = [];
    const open = new Map<string, LokiLogEntry>();
    for (const entry of entries) {
      const key = JSON.stringify(entry.stream ?? {});
      const current = open.get(key);
      if (current && this.isContinuation(current.line, entry.line)) {
        current.line = `${current.line}\n${entry.line}`;
        continue;
      }
      const copy = { ...entry };
      out.push(copy);
      open.set(key, copy);
    }
    return out;
  }

  private isContinuation(previous: string, line: string): boolean {
    if (!line || line.startsWith('{')) return false;
    if (CONTINUATION.test(line)) return true;
    if (!/Traceback \(most recent call last\)/.test(previous)) return false;
    const last = previous.split('\n').pop() ?? '';
    // Inside a Python traceback: indented source lines and carets continue it,
    // and the final, non-indented exception line closes it.
    if (/^\s+\S/.test(line)) return true;
    return /^\s+/.test(last) && PYTHON_EXCEPTION_LINE.test(line);
  }

  parseLogEntry(rawLine: string, options: GroupingOptions = {}): ParsedError | null {
    let message = '';
    let stackTrace: string | undefined;
    let explicitType: string | undefined;

    // Try parsing as JSON (Pino / structlog / python-json-logger)
    let json: Record<string, unknown> | null = null;
    try {
      const candidate: unknown = JSON.parse(rawLine);
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        json = candidate as Record<string, unknown>;
      }
    } catch {
      json = null;
    }

    if (json) {
      const level = json.level ?? json.levelname ?? json.severity;
      const levelText = typeof level === 'string' ? level.toLowerCase() : level;
      const isError =
        levelText === 'error' ||
        levelText === 'critical' ||
        levelText === 'fatal' ||
        levelText === 50 ||
        levelText === 60 ||
        (typeof json.statusCode === 'number' && json.statusCode >= 500);
      if (!isError && !json.err && !json.error && !json.exception) {
        return null;
      }

      const errObj = (json.err ?? json.error ?? json.exception) as
        | {
          message?: string;
          stack?: string;
          type?: string;
          name?: string;
          stacktrace?: string;
        }
        | string
        | undefined;
      const errRecord = typeof errObj === 'object' && errObj ? errObj : undefined;

      message =
        errRecord?.message ??
        (typeof json.message === 'string' ? json.message : undefined) ??
        (typeof json.msg === 'string' ? json.msg : undefined) ??
        (typeof errObj === 'string' ? errObj : undefined) ??
        'Internal server error';
      stackTrace =
        errRecord?.stack ??
        errRecord?.stacktrace ??
        firstString(json.stack, json.stack_trace, json.traceback, json.exc_info) ??
        (typeof errObj === 'string' && /\n\s+(at |File ")/.test(errObj)
          ? errObj
          : undefined);
      explicitType = errRecord?.type ?? errRecord?.name;
    } else {
      // Plain text log fallback
      if (!/error|exception|fail|cannot read|traceback|\b5\d\d\b/i.test(rawLine)) {
        return null;
      }
      message = rawLine.slice(0, 300);
      stackTrace = rawLine;
    }

    if (!message && !stackTrace) {
      return null;
    }

    let trace: ParsedStackTrace | undefined;
    if (stackTrace) {
      trace = parseStackTrace(stackTrace, options.parser);
    }
    if (!trace || trace.malformed) {
      trace = fallbackTrace(message, explicitType, trace?.warnings);
    } else if (!trace.message && message) {
      trace.message = message;
    }
    // Prefer the structured message when the log JSON provided one.
    const displayMessage = json ? message : trace.message || message;
    const topApp = trace.frames.find((f) => f.isApp && !f.isNative) ?? trace.frames[0];
    const topFrame = topApp
      ? {
        file: topApp.repoPath ?? topApp.file,
        function: topApp.function,
        line: topApp.line,
        repoPath: topApp.repoPath,
      }
      : undefined;

    const { fingerprint, components } = computeTraceFingerprint(
      { ...trace, message: trace.message || displayMessage },
      options.fingerprintFrames,
    );

    const rule = options.noise?.match({
      rawLine,
      message: displayMessage,
      errorType: trace.errorType,
      frames: trace.frames,
    });

    return {
      message: displayMessage,
      stackTrace,
      topFrame,
      fingerprint,
      errorType: trace.errorType,
      trace,
      components,
      ignoredBy: rule?.id,
    };
  }

  /**
   * First application frame of a stack trace. Kept for existing callers;
   * new code should use {@link parseStackTrace}.
   */
  extractTopStackFrame(stack?: string): {
    file: string;
    function: string;
    line?: number;
  } | undefined {
    if (!stack) {
      return undefined;
    }
    const trace = parseStackTrace(stack);
    const frame = trace.frames.find((f) => f.isApp && !f.isNative);
    if (!frame) {
      return undefined;
    }
    return {
      function: frame.function,
      file: frame.repoPath ?? frame.file,
      line: frame.line,
    };
  }

  /**
   * Fingerprint from a message and optional top frame. Kept for existing
   * callers; the same recipe as {@link computeTraceFingerprint}, using a
   * single synthetic frame.
   */
  computeFingerprint(
    message: string,
    topFrame?: { file: string; function: string },
  ): string {
    const frames: ParsedFrame[] = topFrame
      ? [
        {
          file: topFrame.file,
          function: topFrame.function,
          isApp: true,
          isAsync: false,
          isNative: false,
          minified: false,
          raw: '',
        },
      ]
      : [];
    return computeTraceFingerprint({
      errorType: 'Error',
      message,
      frames,
    }).fingerprint;
  }

  normalizeErrorMessage(msg: string): string {
    return normalizeMessage(msg);
  }

  /** Stable short hash for ad-hoc grouping keys. */
  hashKey(input: string): string {
    return createHash('sha256').update(input).digest('hex').slice(0, 16);
  }
}

function firstString(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === 'string' && v) return v;
  }
  return undefined;
}

function toSummaryFrame(f: ParsedFrame): NonNullable<ErrorGroupSummary['frames']>[number] {
  return {
    file: f.file,
    function: f.function,
    line: f.line,
    column: f.column,
    isApp: f.isApp,
    repoPath: f.repoPath,
  };
}

/** Message-only trace used when no usable stack is present. */
function fallbackTrace(
  message: string,
  explicitType: string | undefined,
  warnings: string[] = [],
): ParsedStackTrace {
  const header = /^([A-Za-z_$][\w$.]*(?:Error|Exception))\s*:\s*([\s\S]*)$/.exec(
    message.trim(),
  );
  return {
    language: 'unknown',
    errorType: normalizeErrorType(explicitType ?? header?.[1] ?? 'Error'),
    message: header ? header[2] : message,
    frames: [],
    truncated: false,
    malformed: false,
    warnings: ['no-stack', ...warnings],
  };
}
