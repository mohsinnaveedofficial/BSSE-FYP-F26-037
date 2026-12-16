export const NOTIFICATIONS_QUEUE = 'notifications';

export const NOTIFICATION_JOB_INCIDENT_DETECTED = 'incident.detected';
export const NOTIFICATION_JOB_INCIDENT_RESOLVED = 'incident.resolved';
export const NOTIFICATION_JOB_DELIVER = 'deliver';
export const NOTIFICATION_JOB_APPROVAL_NEEDED = 'remediation.approval_needed';
export const NOTIFICATION_JOB_REMEDIATION_RESULT = 'remediation.result';

export const NOTIFICATION_CHANNELS = Symbol('NOTIFICATION_CHANNELS');

export const TELEGRAM_LINK_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const DEFAULT_COOLDOWN_MINUTES = 15;
export const MAX_STACK_TRACE_LENGTH = 500;
