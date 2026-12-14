export const REMEDIATION_QUEUE = 'remediations';

export const REMEDIATION_JOB_RECOMMEND = 'recommend';
export const REMEDIATION_JOB_EXECUTE = 'execute';
export const REMEDIATION_JOB_EXPIRE_SWEEP = 'expire-sweep';
/** Runs one fix-PR attempt (see docs/FIXPR.md). Data: { fixAttemptId }. */
export const REMEDIATION_JOB_FIX_PR = 'fix-pr';
/** Injection token for the SandboxRunner that runs install and test commands. */
export const FIX_PR_SANDBOX = Symbol('FIX_PR_SANDBOX');
/** Injection token for the RepoSource that fetches the suspect commit. */
export const FIX_PR_REPO_SOURCE = Symbol('FIX_PR_REPO_SOURCE');
/** A fix attempt still QUEUED after this long was never started. It is expired. */
export const FIX_ATTEMPT_QUEUED_EXPIRY_MS = 60 * 60 * 1000;
/** Drafting calls per attempt, including the first. A rejected or failing draft uses one. */
export const FIX_DRAFT_MAX_ITERATIONS = 2;
/** Largest diff accepted before validation. */
export const FIX_MAX_PATCH_CHARS = 40_000;
/** Characters of one source or test file sent as context. */
export const FIX_CONTEXT_PER_FILE_CHARS = 8_000;
/** Characters of test files sent as context, across all of them. */
export const FIX_CONTEXT_TEST_CHARS = 8_000;

/** How often the expiry sweep marks overdue PENDING remediations as EXPIRED. */
export const REMEDIATION_EXPIRE_SWEEP_EVERY_MS = 5 * 60 * 1000;

/** A rollback job that finds the project lock busy is rescheduled this often. */
export const LOCK_BUSY_RESCHEDULE_MS = 60 * 1000;
/** Upper bound on lock-busy reschedules, so a stuck lock cannot keep a job alive forever. */
export const MAX_LOCK_BUSY_RESCHEDULES = 30;

/** Fixed value for `Release.githubDeploymentId` on releases created without GitHub (local compose). Negative, so it never collides with GitHub ids. */
export const LOCAL_DEPLOYMENT_ID_PREFIX = '-';

/** Injection token for the resolved RemediationConfig. */
export const REMEDIATION_CONFIG = Symbol('REMEDIATION_CONFIG');
/** Injection token for the CommandRunner used by the local compose target. */
export const COMMAND_RUNNER = Symbol('COMMAND_RUNNER');
