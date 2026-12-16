export enum NotificationChannelType {
  TELEGRAM = 'TELEGRAM',
  EMAIL = 'EMAIL',
}

export enum NotificationType {
  INCIDENT_DETECTED = 'INCIDENT_DETECTED',
  INCIDENT_RESOLVED = 'INCIDENT_RESOLVED',
  TEST = 'TEST',
  /** Approval is pending for a remediation. Sent to project admins. */
  APPROVAL_NEEDED = 'APPROVAL_NEEDED',
  /** A rollback or notify remediation ended: succeeded, failed or refused. */
  REMEDIATION_RESULT = 'REMEDIATION_RESULT',
}

export enum NotificationDeliveryStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  FAILED = 'FAILED',
}
