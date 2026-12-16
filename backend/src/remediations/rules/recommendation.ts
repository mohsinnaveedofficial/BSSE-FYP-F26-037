import type { CauseHints } from '../../incidents/detection/detection.types';
import { RemediationType } from '../enums/remediation.enums';
import { evaluateRollbackSafety, RollbackSafetyContext } from './rollback-safety';
import type { RemediationReason, SafetyBlock } from './types';

/**
 * Rule-based recommendation, run when an incident reaches SUSPECT_FOUND.
 *
 * Rules, in order (documented in docs/REMEDIATION.md):
 *   R2  no cause analysis stored                      -> NOTIFY_ONLY
 *   R1  verdict LIKELY_NOT_CODE                        -> NOTIFY_ONLY
 *   R3  verdict UNCERTAIN                              -> NOTIFY_ONLY, admins may request a rollback with a warning
 *   R4  verdict LIKELY_CODE_CHANGE, no ranked suspect  -> NOTIFY_ONLY
 *   R4b top suspect below the score threshold          -> NOTIFY_ONLY
 *   R5  any ROLLBACK safety block                      -> NOTIFY_ONLY, blocks recorded
 *   R4  verdict LIKELY_CODE_CHANGE, suspect at or above the threshold, no safety block -> ROLLBACK
 *
 * Safety blocks are computed for every verdict, so a migration in the suspect
 * release is always on the record even when the verdict is not CODE.
 *
 * `confidence` is an uncalibrated rule score in [0, 1]. It is not a
 * probability and must not be presented as one.
 */
export const CONFIDENCE_NOTE =
  'Rule-based score in [0, 1]. Not a probability: not calibrated against labelled incidents.';

export interface RecommendationInput {
  causeHints: CauseHints | null;
  topSuspect: { sha: string; score: number } | null;
  minSuspectScore: number;
  safety: RollbackSafetyContext;
  /** True when a fix PR could start for this incident. Turns a blocked rollback into PROPOSE_PR. */
  fixPrAvailable?: boolean;
  now?: Date;
}

export interface RecommendationResult {
  type: RemediationType.ROLLBACK | RemediationType.NOTIFY_ONLY | RemediationType.PROPOSE_PR;
  confidence: number | null;
  confidenceUncalibrated: true;
  reasons: RemediationReason[];
  safetyBlocks: SafetyBlock[];
  warnings: string[];
}

export const UNCERTAIN_WARNING =
  'Cause verdict is UNCERTAIN. Rollback is not recommended. An admin can still request one, and that request is recorded with this warning.';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function recommendRemediation(input: RecommendationInput): RecommendationResult {
  const now = input.now ?? new Date();
  const safetyBlocks = evaluateRollbackSafety(input.safety, now);
  const reasons: RemediationReason[] = [];
  const warnings: string[] = [];
  const verdict = input.causeHints?.verdict ?? null;
  const top = input.topSuspect;
  let type: RecommendationResult['type'] = RemediationType.NOTIFY_ONLY;

  if (!input.causeHints) {
    reasons.push({
      rule: 'R2_NO_CAUSE_ANALYSIS',
      outcome: 'MATCH',
      detail: 'No cause analysis is stored for this incident. Notify only.',
    });
  } else if (verdict === 'LIKELY_NOT_CODE') {
    reasons.push({
      rule: 'R1_CAUSE_NOT_CODE',
      outcome: 'MATCH',
      detail: 'Cause verdict is LIKELY_NOT_CODE. Notify only.',
    });
  } else if (verdict === 'UNCERTAIN') {
    reasons.push({
      rule: 'R3_UNCERTAIN',
      outcome: 'MATCH',
      detail: 'Cause verdict is UNCERTAIN. Notify only; a manual rollback request is allowed with a warning.',
    });
    warnings.push(UNCERTAIN_WARNING);
  } else if (!top) {
    reasons.push({
      rule: 'R4_CODE_NO_SUSPECT',
      outcome: 'MATCH',
      detail: 'Cause verdict is LIKELY_CODE_CHANGE but no suspect commit was ranked. Notify only.',
    });
  } else if (top.score < input.minSuspectScore) {
    reasons.push({
      rule: 'R4_SUSPECT_BELOW_THRESHOLD',
      outcome: 'NO_MATCH',
      detail: `Top suspect ${top.sha.slice(0, 7)} scored ${top.score}, below the threshold of ${input.minSuspectScore}. Notify only.`,
    });
  } else if (safetyBlocks.length > 0 && input.fixPrAvailable) {
    type = RemediationType.PROPOSE_PR;
    reasons.push({
      rule: 'R5_FIX_PR',
      outcome: 'MATCH',
      detail: `Cause verdict is LIKELY_CODE_CHANGE, top suspect ${top.sha.slice(0, 7)} scored ${top.score}, and rollback is blocked by: ${safetyBlocks.map((b) => b.code).join(', ')}. A fix pull request is proposed instead. It needs admin approval, and OpsIntel never merges it.`,
    });
  } else if (safetyBlocks.length > 0) {
    reasons.push({
      rule: 'R5_SAFETY_BLOCKED',
      outcome: 'BLOCKED',
      detail: `Rollback is blocked by: ${safetyBlocks.map((b) => b.code).join(', ')}. Notify only.`,
    });
  } else {
    type = RemediationType.ROLLBACK;
    reasons.push({
      rule: 'R4_CODE_CHANGE_ROLLBACK',
      outcome: 'MATCH',
      detail: `Cause verdict is LIKELY_CODE_CHANGE, top suspect ${top.sha.slice(0, 7)} scored ${top.score} (threshold ${input.minSuspectScore}), and no safety block applies.`,
    });
  }

  let confidence: number | null = null;
  if (input.causeHints) {
    const codeScore = input.causeHints.codeScore;
    confidence =
      type === RemediationType.ROLLBACK && top
        ? round2(0.5 * clamp01(codeScore) + 0.5 * clamp01(top.score / 100))
        : round2(clamp01(Math.abs(codeScore)));
  }

  return {
    type,
    confidence,
    confidenceUncalibrated: true,
    reasons,
    safetyBlocks,
    warnings,
  };
}
