export enum NotificationChannelType {
  TELEGRAM = 'TELEGRAM',
  EMAIL = 'EMAIL',
}

export enum NotificationType {
  INCIDENT_DETECTED = 'INCIDENT_DETECTED',
  INCIDENT_RESOLVED = 'INCIDENT_RESOLVED',
  TEST = 'TEST',
}

export enum NotificationDeliveryStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  FAILED = 'FAILED',
}
