import { scanForInjection } from '../../llm/guard/injection-detector';
import { sanitizeInput } from '../../llm/guard/sanitize';
import type { ExplanationEvidence } from './explanation-evidence';
import type { ExplanationContent, ExplanationEvidencePoint } from './explanation.types';

/** Words that state a cause as settled. The explanation is a probable cause, never a proven one. */
const CERTAINTY = /\b(?:certainly|definitely|undoubtedly|unquestionably|guaranteed|proven|proves?|conclusively|without (?:a )?doubt|for sure|100\s?%|root cause is)\b/i;
/** Percentages and probability talk. Our scores are not calibrated probabilities. */
const PROBABILITY_CLAIM = /\d\s?%|\bpercent\b|\bprobability of\b|\b\d{1,3}\s?(?:in|out of)\s?\d{1,3}\b/i;

const MAX_QUOTE = 160;

/**
 * Checks a reply beyond its schema: every cited field must be one that was
 * sent, and no text may claim certainty or a numeric probability.
 */
export function validateExplanationContent(
  value: unknown,
  context: { allowedFields: ReadonlySet<string> },
): string[] {
  const errors: string[] = [];
  const content = value as ExplanationContent;
  for (const [i, point] of (content.evidence_points ?? []).entries()) {
    if (!context.allowedFields.has(point.field)) {
      errors.push(`evidence_points[${i}].field is not a field that was sent`);
    }
  }
  const texts = [
    content.summary,
    content.likely_cause,
    content.confidence_wording,
    ...(content.evidence_points ?? []).map((p) => p.observation),
    ...(content.what_to_check ?? []),
  ];
  if (texts.some((t) => typeof t === 'string' && CERTAINTY.test(t))) {
    errors.push('the text states the cause as certain');
  }
  if (texts.some((t) => typeof t === 'string' && PROBABILITY_CLAIM.test(t))) {
    errors.push('the text gives a percentage or numeric probability');
  }
  if (!/probable cause/i.test(content.summary ?? '')) {
    errors.push('the summary does not say "probable cause"');
  }
  return errors;
}

const WITHHELD = '[text omitted: it reads like an instruction]';
const LINK = /\b(?:https?|ftp|file):\/\/\S+|\bwww\.\S+/gi;

/**
 * Quotes data in the fallback text. Log and commit text is untrusted, so only
 * the first line is kept, secrets and links are removed, and a line that reads
 * like an instruction is withheld. Otherwise an attacker could plant an
 * instruction in a log line and have it appear in the stored explanation.
 */
function quote(text: string, redact: (value: string) => string): string {
  const firstLine = sanitizeInput(text).split('\n').find((line) => line.trim() !== '') ?? '';
  const cleaned = redact(firstLine).replace(LINK, '[link]').replace(/\s+/g, ' ').trim();
  if (scanForInjection(cleaned).signals > 0) return WITHHELD;
  return cleaned.length > MAX_QUOTE ? `${cleaned.slice(0, MAX_QUOTE - 1)}…` : cleaned;
}

/**
 * The deterministic explanation, used when the model is unavailable or its
 * answer is refused. It reads the same evidence the model would, says what the
 * cause analysis concluded, and makes no claim beyond that.
 */
export function buildRuleBasedExplanation(
  evidence: ExplanationEvidence,
  redact: (value: string) => string = (v) => v,
): ExplanationContent {
  const f = evidence.facts;
  const has = (name: string): boolean => evidence.fieldNames.has(name);
  const q = (text: string): string => quote(text, redact);

  const afterDeploy =
    f.minutesSinceDeploy !== null && f.releaseKind !== 'NONE'
      ? ` about ${f.minutesSinceDeploy} minutes after a deploy`
      : '';
  const logSentence = f.errorLogs
    ? `Error log lines went from ${f.errorLogs.baselineCount} to ${f.errorLogs.postDeployCount} (ratio ${Math.round(f.errorLogs.ratio * 100) / 100})${afterDeploy}.`
    : `The detector flagged a degradation${afterDeploy}.`;

  let headline: string;
  let confidence: string;
  switch (f.verdict) {
    case 'LIKELY_CODE_CHANGE':
      headline = f.suspect
        ? `Probable cause: a code change in the release, most likely commit ${f.suspect.shortSha}.`
        : 'Probable cause: a code change in the release, but no single commit stands out.';
      confidence = 'The cause analysis leans towards a code change. This is a probable cause from fixed rules, not a confirmed one.';
      break;
    case 'LIKELY_NOT_CODE':
      headline = 'Probable cause: something other than a code change in this release, such as a dependency, host or traffic problem.';
      confidence = 'The cause analysis leans away from a code change. This is a probable cause from fixed rules, not a confirmed one.';
      break;
    default:
      headline = 'Probable cause: not determined. The evidence does not clearly point to a code change or to something else.';
      confidence = 'Low confidence. The evidence is mixed or incomplete.';
  }

  const causeParts: string[] = [];
  if (f.topGroup) {
    const type = f.topGroup.errorType ? `${f.topGroup.errorType}: ` : '';
    causeParts.push(
      `The most frequent error group (${f.topGroup.count} occurrences${f.topGroup.isNew ? ', new in this release' : ''}) is "${type}${q(f.topGroup.message)}"${f.topGroup.topFrame ? `, raised at ${q(f.topGroup.topFrame)}` : ''}.`,
    );
  }
  if (f.suspect && f.verdict !== 'LIKELY_NOT_CODE') {
    const files = f.suspect.matchedFiles.length > 0
      ? ` It changed ${f.suspect.matchedFiles.slice(0, 3).map(q).join(', ')}, which appears in the stack trace.`
      : ' None of its files appear in the stack trace, so it is a weak candidate.';
    causeParts.push(`Commit ${f.suspect.shortSha} ("${q(f.suspect.message)}") ranked first (score ${f.suspect.score}).${files}`);
  }
  if (causeParts.length === 0) {
    causeParts.push('There is no error group or suspect commit to point at.');
  }

  const points: ExplanationEvidencePoint[] = [];
  const point = (field: string, observation: string): void => {
    if (has(field) && points.length < 6) points.push({ field, observation });
  };
  if (f.errorLogs) point('signals.errorLogs', logSentence);
  if (f.http5xx) {
    point(
      'signals.http5xx',
      `The 5xx share changed from ${Math.round(f.http5xx.baselineRate * 10000) / 100} to ${Math.round(f.http5xx.postDeployRate * 10000) / 100} per cent of requests.`,
    );
  }
  if (f.topGroup) point('errorGroup.top.message', `The top error group has ${f.topGroup.count} occurrences.`);
  if (f.topGroup?.topFrame) point('errorGroup.top.appFrames', `The first application frame is ${q(f.topGroup.topFrame)}.`);
  if (f.suspect) {
    point(
      'suspect.top.matchedFiles',
      f.suspect.matchedFiles.length > 0
        ? `${f.suspect.matchedFiles.length} file(s) changed by commit ${f.suspect.shortSha} match the stack trace.`
        : `Commit ${f.suspect.shortSha} changed no file that appears in the stack trace.`,
    );
  }
  if (f.verdict) {
    point('causeHints.verdict', `The cause analysis verdict is ${f.verdict}.`);
  }
  if (points.length === 0 && evidence.blocks.length > 0) {
    points.push({ field: evidence.blocks[0].name, observation: 'This is the only evidence stored for the incident.' });
  }

  const check: string[] = [];
  if (f.suspect && f.verdict !== 'LIKELY_NOT_CODE') {
    check.push(`Review commit ${f.suspect.shortSha}${f.suspect.matchedFiles[0] ? ` and its changes to ${q(f.suspect.matchedFiles[0])}` : ''}.`);
  }
  if (f.topGroup?.topFrame) check.push(`Read the code around ${q(f.topGroup.topFrame)}.`);
  if (f.verdict === 'LIKELY_NOT_CODE') {
    check.push('Look at dependency health, host resources and recent infrastructure or configuration changes.');
  }
  if (f.evidenceAgainst.length > 0 && f.verdict !== 'LIKELY_CODE_CHANGE') {
    check.push(`Consider why the cause analysis weighed against a code change: ${q(f.evidenceAgainst[0])}`);
  }
  check.push('Compare the error logs before and after the deploy to see whether the errors stopped on their own.');

  return {
    summary: `${headline} ${logSentence}`.slice(0, 400),
    likely_cause: causeParts.join(' ').slice(0, 600),
    evidence_points: points,
    confidence_wording: confidence,
    what_to_check: check.slice(0, 5),
  };
}
