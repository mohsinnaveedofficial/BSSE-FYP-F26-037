# Remediation: approval, recommendations and rollback

This document describes how OpsIntel proposes a response to an incident, who may approve it, and how a rollback is executed and verified. Values named here are defaults in `backend/src/remediations/remediation-config.ts`. Every one can be changed by the environment variable listed in [Configuration](#configuration).

Scope: rule-based recommendations, an approval workflow, and a rollback executor with two deploy targets. Out of scope: fix-PR generation (`PROPOSE_PR` is recorded only), LLM calls, probability calibration, and workspaces.

## Confidence is not a probability

Every recommendation carries `confidence` in [0, 1]. It is a rule-based score, not a probability. `confidenceUncalibrated` is always `true` until the scores are calibrated against labelled incidents. The UI and any report must not present it as a likelihood.

For a ROLLBACK recommendation, the score is `0.5 * max(0, codeScore) + 0.5 * min(1, topSuspect.score / 100)`. For anything else it is `|codeScore|`. Both are clamped to [0, 1].

## Recommendation rules

The recommendation runs when an incident reaches `SUSPECT_FOUND` (or `NOTIFIED`). It is a job on the `remediations` queue, so detection never waits for it. Rules are evaluated in order:

| Rule | Condition | Result |
| --- | --- | --- |
| R2 | No cause analysis stored | NOTIFY_ONLY |
| R1 | Cause verdict `LIKELY_NOT_CODE` | NOTIFY_ONLY |
| R3 | Cause verdict `UNCERTAIN` | NOTIFY_ONLY. An admin may still request a rollback; that request carries a warning. |
| R4 | Verdict `LIKELY_CODE_CHANGE`, no ranked suspect | NOTIFY_ONLY |
| R4b | Top suspect score below `REMEDIATION_ROLLBACK_MIN_SUSPECT_SCORE` (default 40) | NOTIFY_ONLY |
| R5 | Any ROLLBACK safety block applies | NOTIFY_ONLY, blocks recorded |
| R4 | Verdict `LIKELY_CODE_CHANGE`, suspect at or above threshold, no safety block | ROLLBACK |

Safety blocks are computed for every verdict. A migration in the suspect release is always recorded, even when the verdict is not a code change.

Each stored remediation keeps `reasons` (one entry per rule: `rule`, `outcome`, `detail`) and `safetyBlocks` (code, message, time).

## Safety rules

These apply to a ROLLBACK at recommendation, request, approval and immediately before execution. Any block is a hard refusal.

| Code | Blocks when |
| --- | --- |
| `INCIDENT_CLOSED` | The incident is RESOLVED or DISMISSED. |
| `NO_CAUSE_ANALYSIS` | No cause analysis is stored. |
| `CAUSE_NOT_CODE` | Verdict is `LIKELY_NOT_CODE`. |
| `MIGRATION_IN_RELEASE` | The suspect release has `hasMigration`. Previous code would run against a changed schema. |
| `NO_PREVIOUS_SUCCESS` | No earlier SUCCESS release exists in the same environment. |
| `NEWER_RELEASE_EXISTS` | A SUCCESS release in the same environment was deployed after the suspect release. |
| `PREVIOUS_ROLLED_BACK` | The rollback target was itself rolled back from (an executing or succeeded rollback targets it). It is never used again. |
| `PREVIOUS_UNHEALTHY` | The rollback target has an open incident of its own. |
| `SECOND_ROLLBACK_FOR_INCIDENT` | Another rollback for the same incident is executing, succeeded or failed. Only one is allowed per incident. |
| `ROLLBACK_RATE_LIMITED` | Rollbacks started for the project in the flap window reached `REMEDIATION_ROLLBACK_MAX_PER_WINDOW` (default 2 in 60 minutes). |
| `NO_HEALTH_URL` | The project has no `healthUrl`. A rollback cannot be verified without one. |
| `NO_DEPLOY_TARGET` | No usable deploy target: wrong type, missing workflow file, or local compose not enabled. |
| `TARGET_RELEASE_MISSING` | The suspect release was deleted. |

"Healthy previous release" means no `PREVIOUS_UNHEALTHY` and no `PREVIOUS_ROLLED_BACK` block.

A member's rollback request that already fails a rule is stored as `REFUSED` with the reasons. It is visible on the record but cannot be approved.

## States

```
                 recommend (system)          request (member/admin)
                        |                             |
                        v                             v
  (none) --------> PENDING ----------------------------+
                    |  |  \                 safety block now -> REFUSED (terminal)
     reject (admin)  |   \ expires_at passed (sweep / approve)
                    v    v
              REJECTED   EXPIRED (terminal)
                    |
          PENDING --approve (admin), safety re-checked-->
                    |                      | block -> REFUSED (terminal)
                    v (NOTIFY_ONLY)        v (ROLLBACK, no block)
               SUCCEEDED               APPROVED
                                          | job claims row (conditional update) and takes project lock
                                          v
                                      EXECUTING
                                   /      |        \
                 safety block again      verified   health/recovery/dispatch failed
                       v                  v                 v
                   REFUSED            SUCCEEDED           FAILED (terminal)
```

Rules that follow from the diagram:
- Only PENDING can be approved or rejected. Anything else returns 409.
- An open remediation (PENDING, APPROVED or EXECUTING) is unique per incident and type. A second one returns 409.
- A remediation never leaves a terminal state.
- NOTIFY_ONLY needs one approval and succeeds immediately: the developer is notified, production is not changed.
- `PROPOSE_PR` is never created by the system. Requesting or approving it returns 501 "PROPOSE_PR is not implemented yet".

## One open incident per project

A project has at most one incident that is not RESOLVED or DISMISSED. The database enforces this with a partial unique index on `Incident(projectId)` (`UQ_incident_one_open_per_project`). While an incident is open, a firing check for the same project updates it and creates nothing. A check that runs at the same time as another check (for example a release check and the monitor sweep) can still try to insert. The insert fails on the index, and that check returns the open incident with `incidentCreated: false` and a timeline note. The planner in `incident-dedup.ts` decides UPDATE, REOPEN or CREATE. The index only guards the open case.

Before this index can be created, a database that already has two open incidents for one project must resolve one of them. With `DB_SYNCHRONIZE=true`, startup fails until that is done.

## Roles and scope

- Members may request a rollback or a notify action. The row has `requestedByMember = true`.
- Only ADMIN and SUPER_ADMIN may approve or reject (`@Roles(Role.ADMIN)`). A member gets 403.
- Every route is scoped to projects the caller owns. Anything else returns 404. Access uses the existing project rule: the project owner. This is the only team scope the app has today.

## Approval and double approval

Each state change is a conditional `UPDATE ... WHERE status = <expected>`. Two admins approving at once cannot both succeed: the loser gets 409.

Approving a remediation re-runs every ROLLBACK safety rule against current state. A newer release, a second rollback, or a changed target produces `REFUSED` and a 409 with `code: "SAFETY_REFUSED"` and the reasons.

## Execution

The approved rollback runs as a job on the `remediations` queue (`attempts: 1`). The job ID is `remediation:<id>`, so a duplicate enqueue is ignored.

1. **Project lock.** One rollback per project at a time, using a row in `project_rollout_lock` that expires after `REMEDIATION_LOCK_TTL_MINUTES`. If the lock is busy, the job is rescheduled after 60 s, up to 30 times.
2. **Claim.** `APPROVED -> EXECUTING` as a conditional update. A retry that finds the row elsewhere does nothing.
3. **Safety re-check** with current state. A block means `REFUSED`.
4. **Dispatch** through the deploy target.
5. **Deployment result.**
   - GitHub workflow: wait for a ROLLBACK release (polling, bounded by `REMEDIATION_ROLLBACK_DEPLOY_TIMEOUT_MINUTES`).
   - Local compose: the executor records the ROLLBACK release itself.
6. **Health check**: GET `healthUrl`, retried `REMEDIATION_HEALTH_RETRIES` times with a per-attempt timeout.
7. **Recovery**: wait one recovery window, then compare the post-rollback 5xx share (Prometheus) and error-log rate (Loki) with the pre-incident baseline in the incident evidence. Limits: `baseline * REMEDIATION_RECOVERY_MAX_RATIO + slack`. No traffic, or no telemetry configured, is not recovery.

Outcomes:
- **SUCCEEDED**: the incident becomes RESOLVED with a timeline event (`incident.auto_resolved` audit entry). A result notification is sent.
- **FAILED**: the reason is stored, the incident stays open with a timeline note, and a result notification is sent. Nothing is retried.
- **REFUSED** (at execution): same as FAILED for the incident, with the blocks recorded.

A failed rollback is never retried. A second rollback for that incident is refused by `SECOND_ROLLBACK_FOR_INCIDENT`.

Any unexpected error after the claim ends the attempt as FAILED, so the row cannot stay in EXECUTING.

## Rollback releases and detection

A deployment of the sha being rolled back to is recorded as `kind = ROLLBACK` with `remediationId` set. Release ingestion does this when an EXECUTING rollback's target sha matches the deployment.

Fault detection skips ROLLBACK releases. Their check is stored as `SKIPPED` with `verificationOnly: true`, and no incident is created or auto-resolved from it. The monitor anchors only to DEPLOY releases.

## Deploy targets

Set per project with `PATCH /projects/:id`: `deployTargetType`, `rollbackWorkflowFile`, `healthUrl`.

- **GITHUB_WORKFLOW**: calls `workflow_dispatch` on the project's default branch with input `REMEDIATION_WORKFLOW_IMAGE_INPUT` (default `image_tag`) set to the previous release's sha. The installation is found by the repository owner's login among active installations, because installation IDs only arrive with webhooks. The workflow must declare that input.
- **LOCAL_COMPOSE**: only when `LOCAL_COMPOSE_ROLLBACK_ENABLED=true`. Runs `docker compose -f <file> up -d --no-deps <service>` with the image tag in `LOCAL_COMPOSE_IMAGE_TAG_VARIABLE`. Arguments go through an argument array, never a shell. The tag must be a hex sha or the call is refused. Intended for the demo and benchmark stack only.

## Notifications

Two event types go through the existing notifications module and its delivery table:
- `APPROVAL_NEEDED`: when a remediation is created as PENDING, to the project's alert recipients (owner and configured extra recipients).
- `REMEDIATION_RESULT`: when a remediation becomes SUCCEEDED, FAILED or REFUSED.

Deliveries are idempotent per remediation, type, channel and recipient (`UQ_notification_delivery_remediation`).

## Audit log

`GET /projects/:id/audit-log` lists entries for projects the caller owns, newest first. Actor is `user` (with id and IP) or `system` (no id).

| Action | When |
| --- | --- |
| `remediation.recommended` | System recommendation stored |
| `remediation.requested` | Member or admin request stored |
| `remediation.approved` | Approval accepted |
| `remediation.rejected` | Rejection |
| `remediation.expired` | Expiry sweep or late approval |
| `remediation.refused` | Refused at request, approval or execution |
| `remediation.execution_started` | Claim succeeded |
| `remediation.succeeded` | Rollback verified, or notify action completed |
| `remediation.failed` | Dispatch, health or recovery failed |
| `incident.auto_resolved` | Incident resolved by the system (including after a verified rollback) |
| `incident.state_changed` | Any other incident transition |

## Endpoints

All require a JWT. Errors: 404 for other teams, 403 for insufficient role, 409 for state conflicts (body includes `code` and `safetyBlocks` where relevant), 501 for `PROPOSE_PR`.

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/approvals` | any signed-in user | Remediations across owned projects. Optional `status`, `page`, `perPage`. |
| GET | `/incidents/:id/remediations` | owner | |
| POST | `/incidents/:id/remediations` | owner (member or admin) | Body `{ type: ROLLBACK \| NOTIFY_ONLY, comment? }`. Optional `Idempotency-Key` header. Returns 201. A rollback that fails a rule returns 201 with `status: REFUSED`. |
| POST | `/remediations/:id/approve` | owner, ADMIN+ | Body `{ comment? }`. Returns 200. 409 if not pending, expired, or refused by a safety rule. |
| POST | `/remediations/:id/reject` | owner, ADMIN+ | Body `{ comment? }`. Returns 200. 409 if not pending. |
| GET | `/projects/:id/audit-log` | owner | Paginated. |

## Configuration

Set in `backend/.env` (see `backend/.env.example`).

| Variable | Default | Meaning |
| --- | --- | --- |
| `REMEDIATION_TTL_MINUTES` | 120 | Pending lifetime. |
| `REMEDIATION_ROLLBACK_MIN_SUSPECT_SCORE` | 40 | Ranker points needed for R4. |
| `REMEDIATION_ROLLBACK_MAX_PER_WINDOW` | 2 | Flap limit. |
| `REMEDIATION_ROLLBACK_WINDOW_MINUTES` | 60 | Flap window. |
| `REMEDIATION_ROLLBACK_DEPLOY_TIMEOUT_MINUTES` | 15 | Wait for the GitHub rollback release. |
| `REMEDIATION_ROLLBACK_DEPLOY_POLL_MS` | 15000 | Poll interval for that wait. |
| `REMEDIATION_HEALTH_RETRIES` | 5 | Health retries after the first attempt. |
| `REMEDIATION_HEALTH_RETRY_DELAY_MS` | 5000 | Delay between health attempts. |
| `REMEDIATION_HEALTH_TIMEOUT_MS` | 5000 | Timeout per health attempt. |
| `REMEDIATION_RECOVERY_WINDOW_MINUTES` | 5 | Post-rollback recovery window. |
| `REMEDIATION_RECOVERY_MAX_RATIO` | 1.5 | Allowed growth over baseline. |
| `REMEDIATION_RECOVERY_SHARE_SLACK` | 0.005 | Absolute 5xx-share slack. |
| `REMEDIATION_RECOVERY_ERROR_SLACK_PER_MINUTE` | 0.5 | Absolute error-log slack. |
| `REMEDIATION_LOCK_TTL_MINUTES` | 30 | Project rollout lock lifetime. |
| `REMEDIATION_WORKFLOW_IMAGE_INPUT` | `image_tag` | Workflow input name for the image tag. |
| `LOCAL_COMPOSE_ROLLBACK_ENABLED` | false | Enables the local compose target. |
| `LOCAL_COMPOSE_FILE` | (empty) | Compose file path. |
| `LOCAL_COMPOSE_SERVICE` | (empty) | Compose service to redeploy. |
| `LOCAL_COMPOSE_IMAGE_TAG_VARIABLE` | `OPSINTEL_IMAGE_TAG` | Env var the compose file reads for the tag. |

## Known limits

- Access is owner-based, matching the rest of the app. There are no team roles beyond owner.
- The per-project lock uses a database row with a TTL. A worker that outlives the TTL can overlap with a new rollout.
- A recovery check measures one window after the rollback. A slow-burning regression that appears later is not caught here; it returns to detection.
- The executor has been exercised with mocked GitHub, Prometheus, Loki and Docker. It has not run against a real deployment.
