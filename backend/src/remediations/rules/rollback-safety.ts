import type { CauseHints } from '../../incidents/detection/detection.types';
import type { SafetyBlock } from './types';

/**
 * Facts the rollback rules need. The context service fills this from the
 * database. Pure functions never query storage.
 */
export interface RollbackSafetyContext {
  incidentOpen: boolean;
  causeVerdict: CauseHints['verdict'] | null;
  /** The suspect release, the one a rollback would move away from. */
  badRelease: { id: string; hasMigration: boolean };
  /** The latest successful release in the same environment before the suspect release. */
  rollbackTo: { id: string } | null;
  /** A successful release in the same environment was deployed after the suspect release. */
  newerSuccessReleaseExists: boolean;
  /** A successful or in-flight rollback already moved the project away from `rollbackTo`. */
  rollbackToWasRolledBackFrom: boolean;
  /** `rollbackTo` has an open incident of its own. */
  rollbackToHasOpenIncident: boolean;
  /** Rollbacks started (executing, succeeded or failed) for this project inside the flap window. */
  rollbacksInWindow: number;
  maxRollbacksPerWindow: number;
  /** Another rollback for the same incident was started, succeeded or failed. */
  secondRollbackForIncident: boolean;
  hasHealthUrl: boolean;
  hasDeployTarget: boolean;
}

/**
 * Safety rules for ROLLBACK. Evaluated at recommendation, request, approval
 * and immediately before execution. Every returned block is a hard refusal.
 */
export function evaluateRollbackSafety(
  ctx: RollbackSafetyContext,
  now: Date = new Date(),
): SafetyBlock[] {
  const at = now.toISOString();
  const blocks: SafetyBlock[] = [];
  const add = (code: SafetyBlock['code'], message: string) =>
    blocks.push({ code, message, at });

  if (!ctx.incidentOpen) {
    add('INCIDENT_CLOSED', 'The incident is already resolved or dismissed.');
  }
  if (ctx.causeVerdict === null) {
    add(
      'NO_CAUSE_ANALYSIS',
      'No cause analysis is stored for this incident, so a rollback cannot be justified.',
    );
  } else if (ctx.causeVerdict === 'LIKELY_NOT_CODE') {
    add('CAUSE_NOT_CODE', 'The cause analysis points away from a code change.');
  }
  if (ctx.badRelease.hasMigration) {
    add(
      'MIGRATION_IN_RELEASE',
      'The suspect release includes a database migration. Running the previous code against the changed schema is not safe.',
    );
  }
  if (!ctx.rollbackTo) {
    add(
      'NO_PREVIOUS_SUCCESS',
      'No earlier successful release exists in the same environment to roll back to.',
    );
  } else {
    if (ctx.newerSuccessReleaseExists) {
      add(
        'NEWER_RELEASE_EXISTS',
        'A newer successful release exists in this environment. A rollback would undo it.',
      );
    }
    if (ctx.rollbackToWasRolledBackFrom) {
      add(
        'PREVIOUS_ROLLED_BACK',
        'The rollback target was itself rolled back from, so it is not used again.',
      );
    }
    if (ctx.rollbackToHasOpenIncident) {
      add('PREVIOUS_UNHEALTHY', 'The rollback target has an open incident of its own.');
    }
  }
  if (ctx.secondRollbackForIncident) {
    add(
      'SECOND_ROLLBACK_FOR_INCIDENT',
      'A rollback was already started or finished for this incident. Only one is allowed.',
    );
  }
  if (ctx.rollbacksInWindow >= ctx.maxRollbacksPerWindow) {
    add(
      'ROLLBACK_RATE_LIMITED',
      `${ctx.rollbacksInWindow} rollback(s) started in the flap window; the limit is ${ctx.maxRollbacksPerWindow}.`,
    );
  }
  if (!ctx.hasHealthUrl) {
    add('NO_HEALTH_URL', 'The project has no health URL, so the rollback cannot be verified.');
  }
  if (!ctx.hasDeployTarget) {
    add('NO_DEPLOY_TARGET', 'No usable deploy target is configured for this project.');
  }
  return blocks;
}
