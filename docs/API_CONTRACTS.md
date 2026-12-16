# OpsIntel Backend API & Socket Contracts

This document is the authoritative contract for the OpsIntel NestJS backend (`backend/`), consumed by the Next.js dashboard (`frontend/`) and the VS Code extension (`extension/`).

- **Default Base URL (dev):** `http://localhost:4000` (configurable via `PORT`; CORS allows `FRONTEND_URL` with `credentials: true`).
- **Validation:** Global `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`). Unknown fields in request bodies or query strings return `400 Bad Request`.
- **Serialization:** Global `ClassSerializerInterceptor` (sensitive fields like `passwordHash` and encrypted tokens are excluded).
- **Status Legend:**
  - **Implemented** — Live in `backend/src/`.
  - **Planned** — Target contract for Phase 1/3 modules (`onboarding`, `decision`, `rollback`, `fixpr`, `ws` gateway) so frontend and extension clients can integrate against a stable schema.

---

## 1. Authentication & Security Model

### 1.1 HTTP Authentication
- **Cookie-based JWT (default):**
  - `access_token` (HttpOnly cookie) — extracted by `JwtStrategy` for all non-`@Public()` routes.
  - `refresh_token` (HttpOnly cookie) — extracted by `JwtRefreshGuard` on `POST /auth/refresh`.
  - Clients must send requests with `credentials: 'include'` (browser `fetch` / `axios` `withCredentials: true`).
- **Public routes:** Marked with `@Public()` (auth login/register/OTP/refresh, GitHub OAuth start/callback, `GET /`, `POST /webhooks/github`, `POST /notifications/telegram/webhook`).
- **Role-Based Access Control (RBAC):**
  - `Role` enum: `'super_admin' | 'admin' | 'member'` (`Role.SUPER_ADMIN`, `Role.ADMIN`, `Role.TEAM_MEMBER`).
  - Routes decorated with `@Roles(...)` enforce `RolesGuard` and return `403 Forbidden` if the user's role is insufficient.
  - Project data (projects, incidents, remediations, monitoring, notifications, audit log) is scoped to the caller's workspace. A `super_admin` has no workspace and reads every project on the instance. Team admins and members see their own workspace only.

### 1.2 Standard Error Envelope
NestJS standard HTTP exceptions:
```json
{
  "statusCode": 400,
  "message": ["githubRepoFullName must be in the form owner/repo"],
  "error": "Bad Request"
}
```
(`message` may be a `string` or `string[]`.)

### 1.3 Standard Pagination Envelope
```ts
export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  perPage: number;
}
```
*(Note: `GET /github/repos` returns `{ items, page, perPage }` without `total` because it proxies GitHub's paginated API.)*

---

## 2. REST API Contracts

### 2.1 Health (`app.controller.ts`)

| Method | Path | Auth | Status | Description |
| --- | --- | --- | --- | --- |
| `GET` | `/` | Public | Implemented | Basic liveness greeting (`string`). |
| `GET` | `/health` | Public | Planned | Structured health check (`{ status: 'ok', db: 'up', redis: 'up', timestamp }`). |

---

### 2.2 Auth (`auth.controller.ts` — `/auth`)

| Method | Path | Auth | Request Body / Params | Response (`200`/`201`) | Status |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/auth/register` | Public | `{ email, password, name? }` (`RegisterDto`) | `{ message, email }` | Implemented |
| `POST` | `/auth/verify-email-otp` | Public | `{ email, otp }` (`VerifyEmailOtpDto`) | Sets auth cookies + `{ user }` | Implemented |
| `POST` | `/auth/resend-verification-otp` | Public | `{ email }` (`SendOtpDto`) | `{ message }` | Implemented |
| `POST` | `/auth/login-otp/send` | Public | `{ email }` (`SendOtpDto`) | `{ message }` | Implemented |
| `POST` | `/auth/login-otp/verify` | Public | `{ email, otp }` (`LoginOtpDto`) | Sets auth cookies + `{ user }` | Implemented |
| `POST` | `/auth/forgot-password` | Public | `{ email }` (`SendOtpDto`) | `{ message }` | Implemented |
| `POST` | `/auth/reset-password` | Public | `{ email, otp, newPassword }` (`ResetPasswordDto`) | `{ message }` | Implemented |
| `POST` | `/auth/login` | Public (`LocalAuthGuard`) | `{ email, password }` (`LoginDto`) | Sets auth cookies + `{ user }` | Implemented |
| `POST` | `/auth/refresh` | Public (`JwtRefreshGuard`) | Refresh cookie | Rotates cookies + `{ user }` | Implemented |
| `POST` | `/auth/logout` | JWT | — | Clears auth cookies + `{ message }` | Implemented |
| `GET` | `/auth/me` | JWT | — | `User` | Implemented |
| `GET` | `/auth/github` | Public (`GithubAuthGuard`) | — | Redirects to GitHub OAuth | Implemented |
| `GET` | `/auth/github/callback` | Public (`GithubAuthGuard`) | `?code=...&state=...` | Sets auth cookies + `{ user }` | Implemented |

---

### 2.3 Users (`users.controller.ts` — `/users`)

| Method | Path | Auth / Role | Request | Response | Status |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/users` | JWT + `super_admin` | — | `User[]` | Implemented |
| `GET` | `/users/:id` | JWT + `super_admin \| admin` | `id: UUID` | `User` | Implemented |
| `PATCH` | `/users/:id/role` | JWT + `super_admin` | `id: UUID`, `{ role: Role }` | `User` | Implemented |
| `GET` | `/admin/overview` | JWT + `super_admin` | — | Platform counts (users by role, workspaces, connected repos, open incidents, pending remediations), 5 recent incidents, 10 recent audit entries | Implemented |
| `GET` | `/admin/workspaces` | JWT + `super_admin` | `?page=1&perPage=30` | `PaginatedResponse` of team workspaces (excludes platform owners' teams) with owner, member and repository counts | Implemented |
| `GET` | `/admin/audit` | JWT + `super_admin` | `?page=1&perPage=30` | `PaginatedResponse` of audit entries across all projects, actor email included | Implemented |
| `GET` | `/admin/integrations` | JWT + `super_admin` | — | GitHub App installations with status and connected repository count | Implemented |
| `GET` | `/admin/settings` | JWT + `super_admin` | — | Read-only config. Secrets appear as set or not set. Hosts only for URLs. | Implemented |
| `GET` | `/admin/workspaces/:id` | JWT + `super_admin` | `id: UUID` | One workspace with owner, members and its repositories | Implemented |
| `PATCH` | `/admin/workspaces/:id` | JWT + `super_admin` | `{ name }` | Renames the workspace | Implemented |
| `PATCH` | `/admin/projects/:id/owner` | JWT + `super_admin` | `{ ownerId: UUID }` | Links a repository to another account. Refused for platform owners (400) and for a repository the account already has (409). Audited on the repository as `project.owner_changed`. | Implemented |
| `POST` | `/webhooks/github/deliveries/:id/retry` | JWT + `super_admin` | `id: UUID` | Re-queues a FAILED delivery (202). Any other status gives 409. | Implemented |

Platform owners (`super_admin`) have no team. `GET /teams/current`, team invitations and `POST /projects` return `403` for them.

---

### 2.4 GitHub & Webhooks (`github.controller.ts`, `github-webhook.controller.ts`)

#### `GET /github/repos` (Implemented)
- **Auth:** JWT
- **Query (`ListGithubReposQueryDto`):**
  - `page?: number` (default `1`, min `1`)
  - `perPage?: number` (default `30`, min `1`, max `100`)
  - `search?: string`
- **Response (`200 OK`):**
```ts
{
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
```

#### `POST /webhooks/github` (Implemented)
- **Auth:** Public (HMAC-SHA256 verified via `X-Hub-Signature-256`)
- **Headers:** `x-hub-signature-256`, `x-github-delivery`, `x-github-event`
- **Body:** Raw GitHub webhook JSON payload (`req.rawBody` required)
- **Response (`202 Accepted`):** `{ "accepted": true }`
- **Behavior:** Idempotent on `x-github-delivery`; enqueues BullMQ job for async ingestion (`push`, `deployment`, `deployment_status`, `installation`, `installation_repositories`).

#### `GET /webhooks/github/deliveries` (Implemented)
- **Auth:** JWT + `super_admin | admin`
- **Query:** `page?: number`, `perPage?: number`, `status?: RECEIVED | PROCESSING | PROCESSED | IGNORED | FAILED` (omit for all)
- **Scope:** `super_admin` sees every delivery. A team admin sees deliveries for repositories their workspace has connected (matched by `githubRepoId`), plus `installation` and `installation_repositories` events for the GitHub accounts of the workspace (team members' logins and the owner of each connected repository).
- **Response (`200 OK`):** `PaginatedResponse<WebhookDelivery>`. The payload is not returned.

#### `GET /webhooks/github/deliveries/failed` (Implemented)
- Same as `deliveries?status=FAILED`. Kept for existing callers.

---

### 2.5 Projects (`projects.controller.ts` — `/projects`)

#### `Project` Schema
```ts
export type ProjectStack = 'NESTJS' | 'FASTAPI' | 'UNKNOWN';

export interface ProjectDto {
  id: string; // UUID
  name: string;
  githubRepoId: string; // bigint as string
  githubRepoFullName: string; // "owner/repo"
  defaultBranch: string;
  isPrivate: boolean;
  stack: ProjectStack;
  lokiLabels: Record<string, string> | null;
  prometheusJob: string | null;
  ownerId: string; // UUID
  createdAt: string; // ISO-8601
  updatedAt: string; // ISO-8601
}
```

| Method | Path | Auth | Request | Response | Status |
| --- | --- | --- | --- | --- | --- |
| `POST` | `/projects` | JWT | `{ githubRepoFullName: string }` (`owner/repo`) | `201 Created`: `ProjectDto` | Implemented |
| `GET` | `/projects` | JWT | `?page=1&perPage=30&search=` | `200 OK`: `PaginatedResponse<ProjectDto>` | Implemented |
| `GET` | `/projects/:id` | JWT | `id: UUID` | `200 OK`: `ProjectDto` | Implemented |
| `PATCH` | `/projects/:id` | JWT | `id: UUID`, `{ name?, stack?, lokiLabels?, prometheusJob? }`. Changing `lokiLabels` or `prometheusJob` needs an admin (`403` otherwise). Unsafe values give `400`. Unchanged values are accepted from any member with access. | `200 OK`: `ProjectDto` | Implemented |
| `DELETE` | `/projects/:id` | JWT | `id: UUID` | `204 No Content` | Implemented |
| `GET` | `/projects/:id/commits` | JWT | `id: UUID`, `?page=1&perPage=30` | `200 OK`: `PaginatedResponse<CommitDto>` | Implemented |
| `GET` | `/projects/:id/releases` | JWT | `id: UUID`, `?page=1&perPage=30` | `200 OK`: `PaginatedResponse<ReleaseDto>` | Implemented |
| `POST` | `/projects/:id/onboard` | JWT | `id: UUID`, `{ branch?, force? }` | `202 Accepted`: `{ prUrl, stack, files }` | Planned |

#### `ReleaseDto` Schema
```ts
export interface ReleaseDto {
  id: string; // UUID
  projectId: string; // UUID
  githubDeploymentId: string;
  githubStatusId: string | null;
  environment: string | null;
  sha: string;
  ref: string | null;
  status: string; // e.g. 'pending' | 'success' | 'failure' | 'error'
  statusOccurredAt: string; // ISO-8601
  previousReleaseId: string | null;
  hasMigration: boolean;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}
```

---

### 2.6 Incidents & Detection (`incidents.controller.ts`)

#### Enums & Core Types
```ts
export type IncidentState =
  | 'DETECTED'
  | 'ANALYZING'
  | 'SUSPECT_FOUND'
  | 'NOTIFIED'
  | 'RESOLVED'
  | 'DISMISSED';

export type IncidentSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface RankedSuspectDto {
  sha: string;
  message: string;
  author?: string | null;
  score: number;
  reason: string;
  matchedFiles: string[];
}

export interface ErrorGroupSummaryDto {
  fingerprint: string;
  count: number;
  message: string;
  topFrame?: {
    file: string;
    function: string;
    line?: number;
    repoPath?: string;
  };
  sampleStackTrace?: string;
  isNew: boolean;
  errorType?: string;
  fingerprintVersion?: number;
  frames?: Array<{
    file: string;
    function: string;
    line?: number;
    column?: number;
    isApp: boolean;
    repoPath?: string;
  }>;
}

/** Plain-language "probable cause". Written by a background job after the incident reaches SUSPECT_FOUND. See LLM.md. */
export interface IncidentExplanationDto {
  label: 'probable cause';
  /** 'llm' = written by a model. 'rule_based' = built from the same evidence by fixed rules. */
  source: 'llm' | 'rule_based';
  content: {
    summary: string;
    likely_cause: string;
    evidence_points: Array<{ field: string; observation: string }>;
    confidence_wording: string;
    what_to_check: string[];
  };
  model: string | null;
  provider: string | null;
  promptVersion: string;
  evidenceHash: string;
  generatedAt: string;
  /** Present only when source is 'rule_based'. */
  fallbackReason?:
    | 'unconfigured' | 'limit_reached' | 'timeout' | 'provider_error'
    | 'invalid_output' | 'rejected_output' | 'input_too_large' | 'internal_error';
}
export interface IncidentTimelineEventDto {
  id: string;
  incidentId: string;
  fromState: IncidentState | null;
  toState: IncidentState;
  reason: string | null;
  actor: string; // userId UUID or 'system'
  metadata: Record<string, unknown> | null;
  createdAt: string;
}
```

#### Endpoints

| Method | Path | Auth | Request | Response | Status |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/projects/:id/incidents` | JWT | `id: UUID`, `?page=1&perPage=30&state=` | `200 OK`: `PaginatedResponse<IncidentDto>` (includes `release`) | Implemented |
| `GET` | `/projects/:id/detection-checks` | JWT | `id: UUID`, `?perPage=30` | `200 OK`: `IncidentCheckDto[]` | Implemented |
| `GET` | `/incidents/:id` | JWT | `id: UUID` | `200 OK`: `IncidentDto` (includes `project`, `release`, `timeline`, and `explanation: IncidentExplanationDto | null`) | Implemented |
| `PATCH` | `/incidents/:id/state` | JWT | `id: UUID`, `{ state: IncidentState, reason?: string }` | `200 OK`: `IncidentDto` | Implemented |
| `POST` | `/releases/:id/check` | JWT | `id: UUID` | `200 OK`: detection check result | Implemented |
| `POST` | `/incidents/:id/approve-pr` | JWT | `id: UUID`, `{ comment?: string }` | `200 OK`: `{ remediationId, prUrl, status }` | Planned |
| `POST` | `/incidents/:id/reject` | JWT | `id: UUID`, `{ reason?: string }` | `200 OK`: `IncidentDto` | Planned |
| `POST` | `/incidents/:id/rollback` | JWT | `id: UUID`, `{ targetReleaseId?, reason? }` | `202 Accepted`: `{ rollbackJobId, targetReleaseId }` | Planned |
| `GET` | `/incidents/:id/audit` | JWT | `id: UUID` | `200 OK`: `AuditEventDto[]` | Planned |

---

### 2.7 Notifications (`notifications.controller.ts`)

| Method | Path | Auth | Request | Response | Status |
| --- | --- | --- | --- | --- | --- |
| `GET` | `/projects/:id/notification-settings` | JWT | `id: UUID` | `200 OK`: `NotificationSettingsDto` | Implemented |
| `PUT` | `/projects/:id/notification-settings` | JWT | `id: UUID`, `UpdateNotificationSettingsDto` | `200 OK`: `NotificationSettingsDto` | Implemented |
| `POST` | `/projects/:id/notifications/test` | JWT | `id: UUID`, `{ channel: 'TELEGRAM' \| 'EMAIL' }` | `202 Accepted`: `NotificationDeliveryDto` | Implemented |
| `GET` | `/projects/:id/notifications` | JWT | `id: UUID`, `?page=1&perPage=30&channel=&status=` | `200 OK`: `PaginatedResponse<NotificationDeliveryDto>` | Implemented |
| `POST` | `/projects/:id/notifications/telegram/link-code` | JWT | `id: UUID` | `201 Created`: `{ code, expiresAt, botUsername? }` | Implemented |
| `POST` | `/notifications/telegram/webhook` | Public | `TelegramUpdatePayload` | `200 OK` | Implemented |

---

## 3. WebSocket / Socket.IO Contracts (`Planned`)

Real-time updates allow the Next.js dashboard and VS Code extension to stream incident detections, state transitions, detection check progress, release deployments, and remediation/rollback jobs without polling.

### 3.1 Connection & Transport
- **Library:** Socket.IO (`@nestjs/platform-socket.io` + `socket.io-client`)
- **Namespace:** `/realtime` (URL: `ws://localhost:4000/realtime`)
- **Authentication:**
  - Browser dashboard connects with `withCredentials: true` so the `access_token` HttpOnly cookie is sent on the WebSocket handshake.
  - Non-browser clients (e.g., VS Code extension) may pass `auth: { token: '<jwt>' }` or `Authorization: Bearer <jwt>` header.
  - Unauthenticated connections are rejected with `connect_error` (`Unauthorized`).
- **Rooms:**
  - `user:<userId>` — automatically joined on connect for user-scoped alerts.
  - `project:<projectId>` — joined/left explicitly via client subscribe events (server verifies project ownership before joining).
  - `incident:<incidentId>` — joined/left explicitly when viewing an incident detail page.

### 3.2 Client → Server Events

| Event | Payload | Ack Response | Behavior |
| --- | --- | --- | --- |
| `project.subscribe` | `{ projectId: string }` | `{ ok: boolean; error?: string }` | Verifies ownership; joins `project:<projectId>` room. |
| `project.unsubscribe` | `{ projectId: string }` | `{ ok: true }` | Leaves `project:<projectId>` room. |
| `incident.subscribe` | `{ incidentId: string }` | `{ ok: boolean; error?: string }` | Verifies ownership; joins `incident:<incidentId>` room. |
| `incident.unsubscribe` | `{ incidentId: string }` | `{ ok: true }` | Leaves `incident:<incidentId>` room. |

### 3.3 Server → Client Events

All server-emitted events share a common envelope:
```ts
export interface SocketEventEnvelope<T> {
  eventId: string; // UUID for client-side deduplication
  timestamp: string; // ISO-8601
  projectId: string;
  payload: T;
}
```

| Event Name | Room(s) | Payload (`T`) | Trigger |
| --- | --- | --- | --- |
| `incident.created` | `project:<id>`, `user:<ownerId>` | `{ incident: IncidentDto }` | New incident opened by detection orchestrator. |
| `incident.updated` | `project:<id>`, `incident:<id>` | `{ incidentId: string; fromState: IncidentState \| null; toState: IncidentState; reason: string \| null; actor: string; timelineEvent: IncidentTimelineEventDto }` | State machine transition (`DETECTED` → `ANALYZING` → `SUSPECT_FOUND` → `NOTIFIED` → `RESOLVED`/`DISMISSED`). |
| `incident.suspects_ranked` | `project:<id>`, `incident:<id>` | `{ incidentId: string; suspects: RankedSuspectDto[]; decision?: RemediationDecisionDto }` | Attribution ranker finishes scoring commits. |
| `detection.check_completed` | `project:<id>` | `{ releaseId: string; check: IncidentCheckDto }` | Post-deploy scheduled or manual detection check finishes. |
| `release.status_changed` | `project:<id>` | `{ release: ReleaseDto }` | GitHub `deployment` or `deployment_status` webhook ingested. |
| `notification.delivery_updated` | `project:<id>` | `{ delivery: NotificationDeliveryDto }` | Telegram or Email notification transitions to `SENT` or `FAILED`. |
| `remediation.updated` | `project:<id>`, `incident:<id>` | `{ incidentId: string; type: 'PR' \| 'ROLLBACK'; status: 'PENDING' \| 'RUNNING' \| 'PASSED' \| 'FAILED' \| 'APPLIED'; prUrl?: string; targetReleaseId?: string; message?: string }` | Sandbox PR verification or image-digest rollback progresses. |
