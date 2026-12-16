import { RemediationType } from '../enums/remediation.enums';
import { recommendRemediation, RecommendationInput } from './recommendation';
import type { SafetyBlock } from './types';

const NOW = new Date('2026-01-01T12:00:00Z');
const MIGRATION_BLOCK: SafetyBlock = { code: 'MIGRATION_IN_RELEASE', message: 'The suspect release has a migration.', at: NOW.toISOString() };
const NO_PREVIOUS: SafetyBlock = { code: 'NO_PREVIOUS_SUCCESS', message: 'No earlier release.', at: NOW.toISOString() };

function input(overrides: Partial<RecommendationInput> = {}, blocks: SafetyBlock[] = [MIGRATION_BLOCK]): RecommendationInput {
  // A safety context that produces exactly the given blocks is easiest to fake through the rule's public inputs.
  return {
    causeHints: { verdict: 'LIKELY_CODE_CHANGE', codeScore: 0.7 } as never,
    topSuspect: { sha: 'abc1234def', score: 80 },
    minSuspectScore: 40,
    safety: {
      incidentOpen: true,
      causeVerdict: 'LIKELY_CODE_CHANGE',
      badRelease: { id: 'r2', hasMigration: blocks.some((b) => b.code === 'MIGRATION_IN_RELEASE') },
      rollbackTo: blocks.some((b) => b.code === 'NO_PREVIOUS_SUCCESS') ? null : { id: 'r1' },
      newerSuccessReleaseExists: false,
      rollbackToWasRolledBackFrom: false,
      rollbackToHasOpenIncident: false,
      rollbacksInWindow: 0,
      maxRollbacksPerWindow: 2,
      secondRollbackForIncident: false,
      hasHealthUrl: true,
      hasDeployTarget: true,
    } as never,
    now: NOW,
    ...overrides,
  };
}

describe('recommendRemediation: PROPOSE_PR', () => {
  it('proposes a fix PR when rollback is blocked by a migration and a fix PR is available', () => {
    const result = recommendRemediation(input({ fixPrAvailable: true }));
    expect(result.type).toBe(RemediationType.PROPOSE_PR);
    expect(result.reasons.map((r) => r.rule)).toContain('R5_FIX_PR');
    expect(result.safetyBlocks.map((b) => b.code)).toContain('MIGRATION_IN_RELEASE');
  });

  it('proposes a fix PR when there is no earlier release to roll back to', () => {
    const result = recommendRemediation(input({ fixPrAvailable: true }, [NO_PREVIOUS]));
    expect(result.type).toBe(RemediationType.PROPOSE_PR);
  });

  it('stays NOTIFY_ONLY when a fix PR is not available, as before', () => {
    const result = recommendRemediation(input({ fixPrAvailable: false }));
    expect(result.type).toBe(RemediationType.NOTIFY_ONLY);
    expect(result.reasons.map((r) => r.rule)).toContain('R5_SAFETY_BLOCKED');
  });

  it('keeps ROLLBACK when rollback is not blocked, even if a fix PR is available', () => {
    const result = recommendRemediation(input({ fixPrAvailable: true }, []));
    expect(result.type).toBe(RemediationType.ROLLBACK);
  });

  it('does not propose a fix PR for a non-code verdict, or when the suspect is below the threshold', () => {
    expect(
      recommendRemediation(input({ fixPrAvailable: true, causeHints: { verdict: 'LIKELY_NOT_CODE', codeScore: -0.6 } as never })).type,
    ).toBe(RemediationType.NOTIFY_ONLY);
    expect(
      recommendRemediation(input({ fixPrAvailable: true, topSuspect: { sha: 'abc1234', score: 10 } })).type,
    ).toBe(RemediationType.NOTIFY_ONLY);
  });
});
