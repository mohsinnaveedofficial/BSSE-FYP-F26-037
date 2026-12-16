export enum RemediationType {
  ROLLBACK = 'ROLLBACK',
  /** Recorded as a recommendation type only. Approval is refused until the fix-PR flow exists. */
  PROPOSE_PR = 'PROPOSE_PR',
  NOTIFY_ONLY = 'NOTIFY_ONLY',
}

export enum RemediationStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  EXECUTING = 'EXECUTING',
  SUCCEEDED = 'SUCCEEDED',
  FAILED = 'FAILED',
  REFUSED = 'REFUSED',
  EXPIRED = 'EXPIRED',
}

/** Statuses that count as "open": at most one per incident and type. */
export const OPEN_REMEDIATION_STATUSES: readonly RemediationStatus[] = [
  RemediationStatus.PENDING,
  RemediationStatus.APPROVED,
  RemediationStatus.EXECUTING,
];

/** Statuses that mean a rollback was started (and therefore counts as "a rollback"). */
export const STARTED_ROLLBACK_STATUSES: readonly RemediationStatus[] = [
  RemediationStatus.EXECUTING,
  RemediationStatus.SUCCEEDED,
  RemediationStatus.FAILED,
];

/** `recommendedBy` value for rule-based recommendations. Anything else is a user id. */
export const SYSTEM_RECOMMENDER = 'system';

export enum AuditActorType {
  USER = 'user',
  SYSTEM = 'system',
}
