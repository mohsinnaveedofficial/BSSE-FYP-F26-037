export type SafetyBlockCode =
  | 'INCIDENT_CLOSED'
  | 'NO_CAUSE_ANALYSIS'
  | 'CAUSE_NOT_CODE'
  | 'MIGRATION_IN_RELEASE'
  | 'NO_PREVIOUS_SUCCESS'
  | 'NEWER_RELEASE_EXISTS'
  | 'PREVIOUS_ROLLED_BACK'
  | 'PREVIOUS_UNHEALTHY'
  | 'SECOND_ROLLBACK_FOR_INCIDENT'
  | 'ROLLBACK_RATE_LIMITED'
  | 'NO_HEALTH_URL'
  | 'NO_DEPLOY_TARGET'
  | 'TARGET_RELEASE_MISSING';

/** A hard stop for a rollback. Recorded on the remediation with the time it was found. */
export interface SafetyBlock {
  code: SafetyBlockCode;
  message: string;
  at: string;
}

/** One rule evaluation, stored in `Remediation.reasons` so a reviewer can see why. */
export interface RemediationReason {
  rule: string;
  outcome: 'MATCH' | 'NO_MATCH' | 'BLOCKED' | 'INFO';
  detail: string;
}
