export const REMEDIATION_QUEUE = 'remediations';

export const REMEDIATION_JOB_RECOMMEND = 'recommend';
export const REMEDIATION_JOB_EXECUTE = 'execute';
export const REMEDIATION_JOB_EXPIRE_SWEEP = 'expire-sweep';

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
