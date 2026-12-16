import type {
  ErrorGroupSummary,
  IncidentEvidence,
  RankedSuspect,
} from '../../incidents/entities/incident.entity';
import type { IncidentExplanation } from '../../incidents/explanation/explanation.types';
import type { IncidentSeverity } from '../../incidents/enums/incident-severity.enum';
import type { IncidentState } from '../../incidents/enums/incident-state.enum';
import type {
  NotificationChannelType,
  NotificationDeliveryStatus,
  NotificationType,
} from '../../notifications/enums/notification.enums';
import type { ProjectStack } from '../../projects/enums/project-stack.enum';
import type { Role } from '../../users/enums/role.enum';

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  perPage: number;
}

export interface ApiErrorResponse {
  statusCode: number;
  message: string | string[];
  error: string;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  db?: 'up' | 'down';
  redis?: 'up' | 'down';
  timestamp: string;
}

export interface AuthUserDto {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  isEmailVerified: boolean;
  githubId: string | null;
  githubUsername: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GithubRepoListResponse {
  items: Array<{
    id: string;
    name: string;
    fullName: string;
    private: boolean;
    defaultBranch: string;
    htmlUrl: string;
    connected: boolean;
  }>;
  page: number;
  perPage: number;
}

export interface ProjectDto {
  id: string;
  name: string;
  githubRepoId: string;
  githubRepoFullName: string;
  defaultBranch: string;
  isPrivate: boolean;
  stack: ProjectStack;
  lokiLabels: Record<string, string> | null;
  prometheusJob: string | null;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReleaseDto {
  id: string;
  projectId: string;
  githubDeploymentId: string;
  githubStatusId: string | null;
  environment: string | null;
  sha: string;
  ref: string | null;
  status: string;
  statusOccurredAt: string;
  previousReleaseId: string | null;
  hasMigration: boolean;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IncidentTimelineEventDto {
  id: string;
  incidentId: string;
  fromState: IncidentState | null;
  toState: IncidentState;
  reason: string | null;
  actor: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface IncidentDto {
  id: string;
  projectId: string;
  releaseId: string;
  title: string;
  state: IncidentState;
  severity: IncidentSeverity;
  fingerprints: string[];
  errorGroups: ErrorGroupSummary[];
  suspects: RankedSuspect[];
  evidence: IncidentEvidence;
  /** Probable cause in plain language. Null until the incident has a suspect. See docs/LLM.md. */
  explanation: IncidentExplanation | null;
  detectedAt: string;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  project?: ProjectDto;
  release?: ReleaseDto;
  timeline?: IncidentTimelineEventDto[];
}

export interface IncidentCheckDto {
  id: string;
  releaseId: string;
  windowMinutes: number;
  status: 'PENDING' | 'SUCCESS' | 'ERROR' | 'SKIPPED';
  incidentCreated: boolean;
  incidentId: string | null;
  errorMessage: string | null;
  summary: Record<string, unknown> | null;
  createdAt: string;
}

export type RemediationAction = 'propose_pr' | 'rollback' | 'notify_only';

export interface RemediationDecisionDto {
  action: RemediationAction;
  confidence: number;
  calibrated: boolean;
  reason: string;
  abstained: boolean;
}

export interface NotificationSettingsDto {
  id: string;
  projectId: string;
  telegramEnabled: boolean;
  telegramChatId: string | null;
  emailEnabled: boolean;
  extraEmailRecipients: string[];
  cooldownMinutes: number;
  minSeverity: IncidentSeverity;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationDeliveryDto {
  id: string;
  projectId: string;
  incidentId: string | null;
  channel: NotificationChannelType;
  type: NotificationType;
  status: NotificationDeliveryStatus;
  recipient: string;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}
