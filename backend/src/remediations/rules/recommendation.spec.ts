import type { CauseHints } from '../../incidents/detection/detection.types';
import { RemediationType } from '../enums/remediation.enums';
import { RollbackSafetyContext } from './rollback-safety';
import { CONFIDENCE_NOTE, recommendRemediation } from './recommendation';

function hints(verdict: CauseHints['verdict'], codeScore: number): CauseHints {
  return { verdict, codeScore, features: {} as CauseHints['features'], evidenceFor: [], evidenceAgainst: [] } as CauseHints;
}

function safeContext(overrides: Partial<RollbackSafetyContext> = {}): RollbackSafetyContext {
  return {
    incidentOpen: true,
    causeVerdict: 'LIKELY_CODE_CHANGE',
    badRelease: { id: 'bad', hasMigration: false },
    rollbackTo: { id: 'good' },
    newerSuccessReleaseExists: false,
    rollbackToWasRolledBackFrom: false,
    rollbackToHasOpenIncident: false,
    rollbacksInWindow: 0,
    maxRollbacksPerWindow: 2,
    secondRollbackForIncident: false,
    hasHealthUrl: true,
    hasDeployTarget: true,
    ...overrides,
  };
}

const suspect = { sha: 'abc1234def', score: 60 };
const base = { minSuspectScore: 40, topSuspect: suspect, now: new Date('2026-01-01T00:00:00Z') };

describe('recommendRemediation', () => {
  it('R4: recommends ROLLBACK for a code change with a strong suspect and no safety block', () => {
    const result = recommendRemediation({
      ...base,
      causeHints: hints('LIKELY_CODE_CHANGE', 0.6),
      safety: safeContext(),
    });
    expect(result.type).toBe(RemediationType.ROLLBACK);
    expect(result.reasons.map((r) => r.rule)).toEqual(['R4_CODE_CHANGE_ROLLBACK']);
    expect(result.safetyBlocks).toEqual([]);
    expect(result.confidenceUncalibrated).toBe(true);
    expect(result.confidence).toBeGreaterThan(0);
    expect(result.confidence).toBeLessThanOrEqual(1);
  });

  it('R1: LIKELY_NOT_CODE recommends NOTIFY_ONLY', () => {
    const result = recommendRemediation({
      ...base,
      causeHints: hints('LIKELY_NOT_CODE', -0.5),
      safety: safeContext({ causeVerdict: 'LIKELY_NOT_CODE' }),
    });
    expect(result.type).toBe(RemediationType.NOTIFY_ONLY);
    expect(result.reasons[0].rule).toBe('R1_CAUSE_NOT_CODE');
  });

  it('R2: a missing cause analysis recommends NOTIFY_ONLY', () => {
    const result = recommendRemediation({
      ...base,
      causeHints: null,
      safety: safeContext({ causeVerdict: null }),
    });
    expect(result.type).toBe(RemediationType.NOTIFY_ONLY);
    expect(result.reasons[0].rule).toBe('R2_NO_CAUSE_ANALYSIS');
    expect(result.confidence).toBeNull();
  });

  it('R3: UNCERTAIN recommends NOTIFY_ONLY and carries the manual-request warning', () => {
    const result = recommendRemediation({
      ...base,
      causeHints: hints('UNCERTAIN', 0.1),
      safety: safeContext({ causeVerdict: 'UNCERTAIN' }),
    });
    expect(result.type).toBe(RemediationType.NOTIFY_ONLY);
    expect(result.reasons[0].rule).toBe('R3_UNCERTAIN');
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/UNCERTAIN/);
  });

  it('R4: a code change with no ranked suspect recommends NOTIFY_ONLY', () => {
    const result = recommendRemediation({
      ...base,
      topSuspect: null,
      causeHints: hints('LIKELY_CODE_CHANGE', 0.6),
      safety: safeContext(),
    });
    expect(result.type).toBe(RemediationType.NOTIFY_ONLY);
    expect(result.reasons[0].rule).toBe('R4_CODE_NO_SUSPECT');
  });

  it('R4b: a suspect below the threshold recommends NOTIFY_ONLY', () => {
    const result = recommendRemediation({
      ...base,
      topSuspect: { sha: 'abc1234', score: 39 },
      causeHints: hints('LIKELY_CODE_CHANGE', 0.6),
      safety: safeContext(),
    });
    expect(result.type).toBe(RemediationType.NOTIFY_ONLY);
    expect(result.reasons[0].rule).toBe('R4_SUSPECT_BELOW_THRESHOLD');
  });

  it('a suspect exactly at the threshold is enough', () => {
    const result = recommendRemediation({
      ...base,
      topSuspect: { sha: 'abc1234', score: 40 },
      causeHints: hints('LIKELY_CODE_CHANGE', 0.6),
      safety: safeContext(),
    });
    expect(result.type).toBe(RemediationType.ROLLBACK);
  });

  it.each<[string, Partial<RollbackSafetyContext>, string]>([
    ['a migration in the release', { badRelease: { id: 'bad', hasMigration: true } }, 'MIGRATION_IN_RELEASE'],
    ['no previous successful release', { rollbackTo: null }, 'NO_PREVIOUS_SUCCESS'],
    ['an unhealthy previous release', { rollbackToHasOpenIncident: true }, 'PREVIOUS_UNHEALTHY'],
  ])('R5: %s records the block and recommends NOTIFY_ONLY', (_label, overrides, code) => {
    const result = recommendRemediation({
      ...base,
      causeHints: hints('LIKELY_CODE_CHANGE', 0.6),
      safety: safeContext(overrides),
    });
    expect(result.type).toBe(RemediationType.NOTIFY_ONLY);
    expect(result.reasons[0].rule).toBe('R5_SAFETY_BLOCKED');
    expect(result.safetyBlocks.map((b) => b.code)).toContain(code);
  });

  it('records a migration block even when the verdict is not a code change', () => {
    const result = recommendRemediation({
      ...base,
      causeHints: hints('UNCERTAIN', 0.1),
      safety: safeContext({ causeVerdict: 'UNCERTAIN', badRelease: { id: 'bad', hasMigration: true } }),
    });
    expect(result.type).toBe(RemediationType.NOTIFY_ONLY);
    expect(result.safetyBlocks.map((b) => b.code)).toContain('MIGRATION_IN_RELEASE');
  });

  it('confidence is a bounded uncalibrated score, not a probability', () => {
    const strong = recommendRemediation({
      ...base,
      topSuspect: { sha: 'abc1234', score: 100 },
      causeHints: hints('LIKELY_CODE_CHANGE', 1),
      safety: safeContext(),
    });
    expect(strong.confidence).toBe(1);
    const weak = recommendRemediation({
      ...base,
      causeHints: hints('UNCERTAIN', 0.02),
      safety: safeContext({ causeVerdict: 'UNCERTAIN' }),
    });
    expect(weak.confidence).toBe(0.02);
    expect(strong.confidenceUncalibrated).toBe(true);
    expect(CONFIDENCE_NOTE).toMatch(/not a probability/i);
  });
});
