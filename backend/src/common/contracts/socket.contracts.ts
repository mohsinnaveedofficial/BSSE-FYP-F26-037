import type { IncidentState } from '../../incidents/enums/incident-state.enum';
import type { RankedSuspect } from '../../incidents/entities/incident.entity';
import type {
  IncidentCheckDto,
  IncidentDto,
  IncidentTimelineEventDto,
  NotificationDeliveryDto,
  ReleaseDto,
  RemediationDecisionDto,
} from './api.contracts';

export const REALTIME_NAMESPACE = '/realtime';

export const SocketClientEvents = {
  PROJECT_SUBSCRIBE: 'project.subscribe',
  PROJECT_UNSUBSCRIBE: 'project.unsubscribe',
  INCIDENT_SUBSCRIBE: 'incident.subscribe',
  INCIDENT_UNSUBSCRIBE: 'incident.unsubscribe',
} as const;

export const SocketServerEvents = {
  INCIDENT_CREATED: 'incident.created',
  INCIDENT_UPDATED: 'incident.updated',
  INCIDENT_SUSPECTS_RANKED: 'incident.suspects_ranked',
  DETECTION_CHECK_COMPLETED: 'detection.check_completed',
  RELEASE_STATUS_CHANGED: 'release.status_changed',
  NOTIFICATION_DELIVERY_UPDATED: 'notification.delivery_updated',
  REMEDIATION_UPDATED: 'remediation.updated',
} as const;

export interface SocketAck {
  ok: boolean;
  error?: string;
}

export interface ProjectSubscriptionPayload {
  projectId: string;
}

export interface IncidentSubscriptionPayload {
  incidentId: string;
}

export interface SocketEventEnvelope<T> {
  eventId: string;
  timestamp: string;
  projectId: string;
  payload: T;
}

export interface IncidentCreatedPayload {
  incident: IncidentDto;
}

export interface IncidentUpdatedPayload {
  incidentId: string;
  fromState: IncidentState | null;
  toState: IncidentState;
  reason: string | null;
  actor: string;
  timelineEvent: IncidentTimelineEventDto;
}

export interface IncidentSuspectsRankedPayload {
  incidentId: string;
  suspects: RankedSuspect[];
  decision?: RemediationDecisionDto;
}

export interface DetectionCheckCompletedPayload {
  releaseId: string;
  check: IncidentCheckDto;
}

export interface ReleaseStatusChangedPayload {
  release: ReleaseDto;
}

export interface NotificationDeliveryUpdatedPayload {
  delivery: NotificationDeliveryDto;
}

export interface RemediationUpdatedPayload {
  incidentId: string;
  type: 'PR' | 'ROLLBACK';
  status: 'PENDING' | 'RUNNING' | 'PASSED' | 'FAILED' | 'APPLIED';
  prUrl?: string;
  targetReleaseId?: string;
  message?: string;
}

export interface ClientToServerEvents {
  [SocketClientEvents.PROJECT_SUBSCRIBE]: (
    payload: ProjectSubscriptionPayload,
    ack?: (res: SocketAck) => void,
  ) => void;
  [SocketClientEvents.PROJECT_UNSUBSCRIBE]: (
    payload: ProjectSubscriptionPayload,
    ack?: (res: SocketAck) => void,
  ) => void;
  [SocketClientEvents.INCIDENT_SUBSCRIBE]: (
    payload: IncidentSubscriptionPayload,
    ack?: (res: SocketAck) => void,
  ) => void;
  [SocketClientEvents.INCIDENT_UNSUBSCRIBE]: (
    payload: IncidentSubscriptionPayload,
    ack?: (res: SocketAck) => void,
  ) => void;
}

export interface ServerToClientEvents {
  [SocketServerEvents.INCIDENT_CREATED]: (
    event: SocketEventEnvelope<IncidentCreatedPayload>,
  ) => void;
  [SocketServerEvents.INCIDENT_UPDATED]: (
    event: SocketEventEnvelope<IncidentUpdatedPayload>,
  ) => void;
  [SocketServerEvents.INCIDENT_SUSPECTS_RANKED]: (
    event: SocketEventEnvelope<IncidentSuspectsRankedPayload>,
  ) => void;
  [SocketServerEvents.DETECTION_CHECK_COMPLETED]: (
    event: SocketEventEnvelope<DetectionCheckCompletedPayload>,
  ) => void;
  [SocketServerEvents.RELEASE_STATUS_CHANGED]: (
    event: SocketEventEnvelope<ReleaseStatusChangedPayload>,
  ) => void;
  [SocketServerEvents.NOTIFICATION_DELIVERY_UPDATED]: (
    event: SocketEventEnvelope<NotificationDeliveryUpdatedPayload>,
  ) => void;
  [SocketServerEvents.REMEDIATION_UPDATED]: (
    event: SocketEventEnvelope<RemediationUpdatedPayload>,
  ) => void;
}
