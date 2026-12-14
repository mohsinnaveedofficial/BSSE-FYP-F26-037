import { createHash } from 'node:crypto';
import type { CommitFileChange } from '../../github/entities/commit.entity';
import type { LlmDataBlock } from '../../llm/llm.types';
import type { ErrorGroupSummary, Incident, RankedSuspect } from '../entities/incident.entity';
import { EXPLANATION_PROMPT_VERSION } from './explanation.types';

const MAX_STACK_LINES = 30;
const MAX_APP_FRAMES = 8;
const MAX_DIFF_LINES_PER_FILE = 60;
const MAX_DIFF_LINES_TOTAL = 140;
const MAX_FEATURE_LINES = 12;

/** The commit fields the explanation reads. */
export interface ExplanationCommit {
  sha: string;
  message: string;
  files: CommitFileChange[];
}

export interface ExplanationEvidence {
  /** Named, citable fields. Each is sent as one untrusted data block. */
  blocks: LlmDataBlock[];
  /** Same names as `blocks`, for quick membership checks. */
  fieldNames: Set<string>;
  /** Hash of the blocks and the prompt version. Changes when the evidence or prompt does. */
  hash: string;
  /** Structured values for the rule-based explanation. Not sent anywhere. */
  facts: ExplanationFacts;
}

export interface ExplanationFacts {
  releaseKind: string | null;
  minutesSinceDeploy: number | null;
  reason: string;
  severity: string;
  errorLogs: { baselineCount: number; postDeployCount: number; ratio: number } | null;
  http5xx: { baselineRate: number; postDeployRate: number; totalTraffic: number } | null;
  topGroup: Pick<ErrorGroupSummary, 'message' | 'errorType' | 'count' | 'isNew'> & {
    topFrame: string | null;
  } | null;
  suspect: { shortSha: string; score: number; message: string; matchedFiles: string[] } | null;
  verdict: 'LIKELY_CODE_CHANGE' | 'LIKELY_NOT_CODE' | 'UNCERTAIN' | null;
  codeScore: number | null;
  evidenceFor: string[];
  evidenceAgainst: string[];
}

function round(value: number, digits = 3): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function firstLines(text: string, max: number): string {
  const lines = text.split(/\r?\n/);
  return lines.length <= max ? text : `${lines.slice(0, max).join('\n')}\n…[${lines.length - max} more lines]`;
}

function frameLabel(frame: NonNullable<ErrorGroupSummary['frames']>[number]): string {
  const where = frame.line !== undefined ? `${frame.file}:${frame.line}` : frame.file;
  const repo = frame.repoPath && frame.repoPath !== frame.file ? ` (repo path ${frame.repoPath})` : '';
  return `${where} in ${frame.function || '<anonymous>'}${repo}`;
}

interface Hunk {
  header: string;
  lines: string[];
  newStart: number;
  newEnd: number;
}

function parseHunks(patch: string): Hunk[] {
  const hunks: Hunk[] = [];
  let current: Hunk | null = null;
  for (const line of patch.split(/\r?\n/)) {
    const header = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (header) {
      const start = Number(header[1]);
      const length = header[2] === undefined ? 1 : Number(header[2]);
      current = { header: line, lines: [], newStart: start, newEnd: start + Math.max(length, 1) - 1 };
      hunks.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return hunks;
}

/**
 * Picks the hunks of a patch that touch the failing code: those that cover a
 * frame's line, or mention a frame's function. When none does, the first hunk is
 * used. The result is capped, because a diff is untrusted and can be huge.
 */
export function relevantDiffLines(
  patch: string,
  frames: Array<{ function: string; line?: number }>,
  maxLines: number,
): string[] {
  const hunks = parseHunks(patch);
  if (hunks.length === 0) return [];
  const functions = frames
    .map((f) => f.function.toLowerCase())
    .filter((name) => name && name !== 'anonymous' && name !== '<anonymous>');
  const chosen = hunks.filter(
    (hunk) =>
      frames.some((f) => f.line !== undefined && f.line >= hunk.newStart && f.line <= hunk.newEnd) ||
      functions.some((name) => hunk.lines.some((l) => l.toLowerCase().includes(name))),
  );
  const picked = chosen.length > 0 ? chosen : [hunks[0]];
  const out: string[] = [];
  for (const hunk of picked) {
    out.push(hunk.header, ...hunk.lines);
    if (out.length >= maxLines) break;
  }
  return out.length > maxLines ? [...out.slice(0, maxLines), '…[diff cut]'] : out;
}

function buildDiffBlock(
  commit: ExplanationCommit,
  suspect: RankedSuspect,
  group: ErrorGroupSummary | undefined,
): string | null {
  const frames = (group?.frames ?? []).filter((f) => f.isApp);
  const out: string[] = [];
  let budget = MAX_DIFF_LINES_TOTAL;
  for (const filename of suspect.matchedFiles) {
    if (budget <= 0) break;
    const file = commit.files.find((f) => f.filename === filename);
    if (!file) continue;
    const here = frames.filter((f) => (f.repoPath ?? f.file) === filename);
    const lines = file.patch
      ? relevantDiffLines(file.patch, here.length > 0 ? here : frames, Math.min(MAX_DIFF_LINES_PER_FILE, budget))
      : [];
    out.push(`--- ${file.filename} (${file.status}${file.truncated ? ', patch truncated by GitHub' : ''})`);
    if (lines.length === 0) {
      out.push('(no patch available)');
    } else {
      out.push(...lines);
      budget -= lines.length;
    }
  }
  return out.length > 0 ? out.join('\n') : null;
}

/**
 * Collects the fields an explanation is written from. Nothing here calls a model.
 * The same fields feed the rule-based fallback, so the two always agree.
 */
export function buildExplanationEvidence(
  incident: Incident,
  topSuspectCommit: ExplanationCommit | null,
): ExplanationEvidence {
  const evidence = incident.evidence;
  const blocks: LlmDataBlock[] = [];
  const add = (name: string, content: string | null | undefined): void => {
    if (content && content.trim()) blocks.push({ name, content });
  };

  const group = incident.errorGroups?.[0];
  const suspect = incident.suspects?.[0];
  const hints = evidence?.causeHints;
  const correlation = evidence?.releaseCorrelation;

  const minutes =
    correlation && 'minutesSinceDeploy' in correlation ? correlation.minutesSinceDeploy : null;
  add(
    'detection.summary',
    [
      `reason: ${evidence?.reason ?? incident.title}`,
      `severity: ${incident.severity}`,
      `release correlation: ${correlation?.kind ?? 'unknown'}${minutes !== null && minutes !== undefined ? `, ${minutes} minutes after the deploy` : ''}`,
    ].join('\n'),
  );

  const logs = evidence?.signals?.errorLogs;
  if (logs) {
    add(
      'signals.errorLogs',
      `error log lines in the baseline window: ${logs.baselineCount}\nerror log lines after the deploy: ${logs.postDeployCount}\nratio: ${round(logs.ratio, 2)}`,
    );
  }
  const http = evidence?.signals?.metrics5xx;
  if (http) {
    add(
      'signals.http5xx',
      `5xx share before: ${round(http.baselineRate, 4)}\n5xx share after: ${round(http.postDeployRate, 4)}\nrequests in window: ${http.totalTraffic}`,
    );
  }

  if (group) {
    add(
      'errorGroup.top.message',
      `occurrences: ${group.count}\nnew in this release: ${group.isNew ? 'yes' : 'no'}\nerror type: ${group.errorType ?? 'unknown'}\nmessage: ${group.message}`,
    );
    if (group.sampleStackTrace) {
      add('errorGroup.top.stackTrace', firstLines(group.sampleStackTrace, MAX_STACK_LINES));
    }
    const appFrames = (group.frames ?? []).filter((f) => f.isApp).slice(0, MAX_APP_FRAMES);
    add('errorGroup.top.appFrames', appFrames.map(frameLabel).join('\n'));
  }

  if (suspect && topSuspectCommit) {
    add(
      'suspect.top.commit',
      `commit: ${suspect.sha.slice(0, 7)}\nranker score: ${suspect.score}\nmessage: ${topSuspectCommit.message}`,
    );
    add('suspect.top.rankerReason', suspect.reason);
    add('suspect.top.matchedFiles', suspect.matchedFiles.join('\n'));
    add('suspect.top.diff', buildDiffBlock(topSuspectCommit, suspect, group));
  } else if (suspect) {
    add('suspect.top.commit', `commit: ${suspect.sha.slice(0, 7)}\nranker score: ${suspect.score}\nmessage: ${suspect.message}`);
    add('suspect.top.rankerReason', suspect.reason);
    add('suspect.top.matchedFiles', suspect.matchedFiles.join('\n'));
  }

  if (hints) {
    add('causeHints.verdict', `verdict: ${hints.verdict}\ncode score: ${round(hints.codeScore, 2)} (uncalibrated, between -1 and 1)`);
    const features = Object.entries(hints.features ?? {})
      .filter(([, f]) => f && f.direction !== 'NEUTRAL' && f.direction !== 'UNKNOWN')
      .slice(0, MAX_FEATURE_LINES)
      .map(([name, f]) => `${name}: points ${f.direction === 'CODE' ? 'towards' : 'away from'} a code change (weight ${round(f.weight, 2)}). ${f.note}`);
    add('causeHints.features', features.join('\n'));
    add('causeHints.evidenceFor', (hints.evidenceFor ?? []).slice(0, MAX_FEATURE_LINES).join('\n'));
    add('causeHints.evidenceAgainst', (hints.evidenceAgainst ?? []).slice(0, MAX_FEATURE_LINES).join('\n'));
  }

  const facts: ExplanationFacts = {
    releaseKind: correlation?.kind ?? null,
    minutesSinceDeploy: minutes ?? null,
    reason: evidence?.reason ?? incident.title,
    severity: incident.severity,
    errorLogs: logs ? { baselineCount: logs.baselineCount, postDeployCount: logs.postDeployCount, ratio: logs.ratio } : null,
    http5xx: http ? { baselineRate: http.baselineRate, postDeployRate: http.postDeployRate, totalTraffic: http.totalTraffic } : null,
    topGroup: group
      ? {
        message: group.message,
        errorType: group.errorType,
        count: group.count,
        isNew: group.isNew,
        topFrame: (group.frames ?? []).filter((f) => f.isApp)[0]
          ? frameLabel((group.frames ?? []).filter((f) => f.isApp)[0])
          : null,
      }
      : null,
    suspect: suspect
      ? {
        shortSha: suspect.sha.slice(0, 7),
        score: suspect.score,
        message: topSuspectCommit?.message ?? suspect.message,
        matchedFiles: suspect.matchedFiles,
      }
      : null,
    verdict: hints?.verdict ?? null,
    codeScore: hints?.codeScore ?? null,
    evidenceFor: hints?.evidenceFor ?? [],
    evidenceAgainst: hints?.evidenceAgainst ?? [],
  };

  return {
    blocks,
    fieldNames: new Set(blocks.map((b) => b.name)),
    hash: hashEvidence(blocks),
    facts,
  };
}

export function hashEvidence(blocks: LlmDataBlock[]): string {
  return createHash('sha256')
    .update(JSON.stringify({ version: EXPLANATION_PROMPT_VERSION, blocks }))
    .digest('hex');
}
