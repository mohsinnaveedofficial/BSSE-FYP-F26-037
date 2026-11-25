import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { LokiLogEntry } from '../telemetry/loki-client.service';
import { ErrorGroupSummary } from '../entities/incident.entity';

export interface ParsedError {
  message: string;
  stackTrace?: string;
  topFrame?: {
    file: string;
    function: string;
    line?: number;
  };
  fingerprint: string;
}

@Injectable()
export class ErrorGroupingService {
  /**
   * Group post-deploy log entries by fingerprint and identify which are new
   * compared to the baseline log entries.
   */
  groupErrors(
    postDeployLogs: LokiLogEntry[],
    baselineLogs: LokiLogEntry[] = [],
  ): ErrorGroupSummary[] {
    const baselineFingerprints = new Set<string>();
    for (const log of baselineLogs) {
      const parsed = this.parseLogEntry(log.line);
      if (parsed) {
        baselineFingerprints.add(parsed.fingerprint);
      }
    }

    const groups = new Map<string, ErrorGroupSummary>();

    for (const log of postDeployLogs) {
      const parsed = this.parseLogEntry(log.line);
      if (!parsed) {
        continue;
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
        });
      }
    }

    // Sort by count descending, prioritizing new fingerprints
    return Array.from(groups.values()).sort((a, b) => {
      if (a.isNew !== b.isNew) {
        return a.isNew ? -1 : 1;
      }
      return b.count - a.count;
    });
  }

  parseLogEntry(rawLine: string): ParsedError | null {
    let message = '';
    let stackTrace: string | undefined;

    // Try parsing as JSON (Pino structured log)
    try {
      const parsed = JSON.parse(rawLine) as Record<string, unknown>;
      // Check if this is an error log
      const level = parsed.level;
      const isError =
        level === 'error' ||
        level === 50 ||
        (typeof parsed.statusCode === 'number' && parsed.statusCode >= 500);

      if (!isError && !parsed.err && !parsed.error) {
        return null;
      }

      const errObj = (parsed.err ?? parsed.error) as
        | { message?: string; stack?: string }
        | undefined;

      message =
        errObj?.message ??
        (typeof parsed.message === 'string' ? parsed.message : '') ??
        'Internal server error';

      stackTrace =
        errObj?.stack ??
        (typeof parsed.stack === 'string' ? parsed.stack : undefined);
    } catch {
      // Plain text log fallback
      if (
        !/error|exception|fail|cannot read|5\d\d/i.test(rawLine)
      ) {
        return null;
      }
      message = rawLine.slice(0, 300);
      stackTrace = rawLine;
    }

    if (!message && !stackTrace) {
      return null;
    }

    const topFrame = this.extractTopStackFrame(stackTrace);
    const fingerprint = this.computeFingerprint(message, topFrame);

    return {
      message,
      stackTrace,
      topFrame,
      fingerprint,
    };
  }

  extractTopStackFrame(stack?: string): {
    file: string;
    function: string;
    line?: number;
  } | undefined {
    if (!stack) {
      return undefined;
    }

    // Match lines like: at OrdersController.findOne (/app/dist/orders/orders.controller.js:25:20)
    // or: at /app/src/orders/orders.controller.ts:30:10
    const lines = stack.split('\n');
    for (const line of lines) {
      const match =
        /^\s*at\s+(?:(?<func>[^\s(]+)\s+\((?<file>[^)]+)\)|(?<fileOnly>[^()\s]+))/.exec(
          line,
        );
      if (match?.groups) {
        const rawFunc = match.groups.func ?? 'anonymous';
        const rawFile = match.groups.file ?? match.groups.fileOnly ?? '';

        // Filter out node_modules and internal files if possible
        if (/node_modules|node:internal/i.test(rawFile) && lines.length > 2) {
          continue;
        }

        // Match file path and optional line and column number, supporting Windows drive letters (e.g. C:\...:32:15)
        const lineMatch = /^(?<filePath>.*?)(?::(?<lineNum>\d+))?(?::\d+)?$/.exec(
          rawFile,
        );
        const file = this.normalizeFilePath(
          lineMatch?.groups?.filePath ?? rawFile,
        );
        const lineNum = lineMatch?.groups?.lineNum
          ? parseInt(lineMatch.groups.lineNum, 10)
          : undefined;

        return {
          function: rawFunc,
          file,
          line: lineNum,
        };
      }
    }

    return undefined;
  }

  computeFingerprint(
    message: string,
    topFrame?: { file: string; function: string },
  ): string {
    const normalizedMessage = this.normalizeErrorMessage(message);
    const framePart = topFrame
      ? `${topFrame.file}#${topFrame.function}`
      : 'no-frame';

    const input = `${normalizedMessage}@@${framePart}`;
    return createHash('sha256').update(input).digest('hex').slice(0, 16);
  }

  normalizeErrorMessage(msg: string): string {
    return msg
      .toLowerCase()
      // UUIDs
      .replace(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
        ':uuid',
      )
      // Long hex hashes (git sha, etc.)
      .replace(/\b[0-9a-f]{16,}\b/g, ':hash')
      // File paths (windows and posix)
      .replace(/(?:[a-z]:)?[\\/][\w.-]+[\\/][\w.-]+/g, ':path')
      // Standalone numbers
      .replace(/\b\d+\b/g, ':num')
      // Multiple spaces
      .replace(/\s+/g, ' ')
      .trim();
  }

  private normalizeFilePath(path: string): string {
    // Keep only base file name or relative path
    const normalized = path.replace(/\\/g, '/');
    const parts = normalized.split('/');
    // Return last 2 segments e.g. orders/orders.controller.ts
    return parts.slice(-2).join('/');
  }
}
