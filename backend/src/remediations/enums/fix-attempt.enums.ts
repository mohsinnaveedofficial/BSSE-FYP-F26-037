/** Lifecycle of one fix-PR attempt. See docs/FIXPR.md for the transitions. */
export enum FixAttemptStatus {
  QUEUED = 'QUEUED',
  PREPARING = 'PREPARING',
  DRAFTING = 'DRAFTING',
  VALIDATING_PATCH = 'VALIDATING_PATCH',
  TESTING = 'TESTING',
  TESTS_PASSED = 'TESTS_PASSED',
  TESTS_FAILED = 'TESTS_FAILED',
  PR_OPENED = 'PR_OPENED',
  FAILED = 'FAILED',
  ABANDONED = 'ABANDONED',
  EXPIRED = 'EXPIRED',
}

/** Attempts that still hold the incident's single open slot. */
export const OPEN_FIX_ATTEMPT_STATUSES: readonly FixAttemptStatus[] = [
  FixAttemptStatus.QUEUED,
  FixAttemptStatus.PREPARING,
  FixAttemptStatus.DRAFTING,
  FixAttemptStatus.VALIDATING_PATCH,
  FixAttemptStatus.TESTING,
  FixAttemptStatus.TESTS_PASSED,
];

/** Attempts that may still be stopped by a user. */
export const ABANDONABLE_FIX_ATTEMPT_STATUSES: readonly FixAttemptStatus[] = OPEN_FIX_ATTEMPT_STATUSES;
