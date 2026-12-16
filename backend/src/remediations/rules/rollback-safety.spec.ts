import { RollbackSafetyContext, evaluateRollbackSafety } from './rollback-safety';
import type { SafetyBlockCode } from './types';

/** A context where every rollback rule passes. Each test breaks one fact. */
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

function codesOf(ctx: RollbackSafetyContext): SafetyBlockCode[] {
  return evaluateRollbackSafety(ctx, new Date('2026-01-01T00:00:00Z')).map((b) => b.code);
}

describe('evaluateRollbackSafety', () => {
  it('allows a rollback when every rule passes', () => {
    expect(codesOf(safeContext())).toEqual([]);
  });

  it.each<[string, Partial<RollbackSafetyContext>, SafetyBlockCode]>([
    ['a closed incident', { incidentOpen: false }, 'INCIDENT_CLOSED'],
    ['no cause analysis', { causeVerdict: null }, 'NO_CAUSE_ANALYSIS'],
    ['a LIKELY_NOT_CODE verdict', { causeVerdict: 'LIKELY_NOT_CODE' }, 'CAUSE_NOT_CODE'],
    ['a migration in the suspect release', { badRelease: { id: 'bad', hasMigration: true } }, 'MIGRATION_IN_RELEASE'],
    ['no previous successful release', { rollbackTo: null }, 'NO_PREVIOUS_SUCCESS'],
    ['a newer successful release', { newerSuccessReleaseExists: true }, 'NEWER_RELEASE_EXISTS'],
    ['a target that was rolled back from', { rollbackToWasRolledBackFrom: true }, 'PREVIOUS_ROLLED_BACK'],
    ['a target with an open incident', { rollbackToHasOpenIncident: true }, 'PREVIOUS_UNHEALTHY'],
    ['a second rollback for the incident', { secondRollbackForIncident: true }, 'SECOND_ROLLBACK_FOR_INCIDENT'],
    ['the flap limit reached', { rollbacksInWindow: 2 }, 'ROLLBACK_RATE_LIMITED'],
    ['no health URL', { hasHealthUrl: false }, 'NO_HEALTH_URL'],
    ['no deploy target', { hasDeployTarget: false }, 'NO_DEPLOY_TARGET'],
  ])('blocks on %s', (_label, overrides, code) => {
    expect(codesOf(safeContext(overrides))).toContain(code);
  });

  it('allows one rollback inside the window when the limit is two', () => {
    expect(codesOf(safeContext({ rollbacksInWindow: 1 }))).toEqual([]);
  });

  it('records every block that applies, with a timestamp', () => {
    const now = new Date('2026-02-02T10:00:00Z');
    const blocks = evaluateRollbackSafety(
      safeContext({ badRelease: { id: 'bad', hasMigration: true }, hasHealthUrl: false }),
      now,
    );
    expect(blocks.map((b) => b.code)).toEqual(['MIGRATION_IN_RELEASE', 'NO_HEALTH_URL']);
    expect(blocks[0].at).toBe(now.toISOString());
    expect(blocks[0].message).toMatch(/migration/i);
  });
});
