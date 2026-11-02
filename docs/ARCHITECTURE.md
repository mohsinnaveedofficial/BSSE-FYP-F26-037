# Architecture

OpsIntel is a NestJS-centered platform. The Next.js dashboard and VS Code extension are clients of the same API. FastAPI appears as a **supported application stack** (templates and parsers), not as OpsIntel’s own API.

Per-module ownership, APIs, and dependencies: [MODULES.md](MODULES.md).

## Layers

1. **Ingestion** — GitHub App, REST, webhooks (duplicate- and reorder-tolerant).
2. **Automation** — Stack detection, Dockerfile/CI/log-shipper/`/metrics` templates, build-and-test validation.
3. **Observability** — Prometheus metrics, Loki logs, stack-trace normalize, fingerprint, statistical detection.
4. **AI reasoning and recovery** — Rank commits, calibrated action, sandbox PR, digest rollback, notifications.
5. **Security and privacy** — Redaction, prompt-injection guard, RBAC, optional local LLM.

## Runtime (target)

```
Developer ──► Next.js :3000 ──┐
Developer ──► VS Code ext ────┼──► NestJS :4000 ──► PostgreSQL
                              │                 ├──► Redis
GitHub webhooks ──────────────┘                 ├──► GitHub API
                                                ├──► Loki / Prometheus
                                                ├──► ml ranker (in-process or sidecar)
                                                ├──► LLM (hosted or local)
                                                └──► sandbox runner
```

## Core entities (Postgres)

| Entity | Meaning |
| --- | --- |
| `Organization` / `User` / `Membership` | RBAC |
| `GitHubInstallation` / `Repository` | App install |
| `Release` | Deploy: git sha, image digest, migration flag, previous digest |
| `Incident` | Detection window, fingerprints, severity, status |
| `CommitScore` | Per-commit features + rank |
| `Decision` | Action, confidence, calibration metadata |
| `Remediation` | PR url or rollback job |
| `AuditEvent` | Immutable log (webhooks, rollback, approvals) |
| `WebhookDelivery` | Idempotency key |

## Request flows

### Onboarding (P1)

1. Developer installs GitHub App.  
2. Selects repo. Backend detects NestJS or FastAPI.  
3. Renders templates, opens bootstrap PR.  
4. After merge, GitHub Actions builds, tests, pushes image, deploys.  
5. Deploy webhook stores **image digest** and migration flag.

### Incident (C1–C5)

1. Telemetry worker compares post-deploy vs baseline.  
2. On trip: parse traces, fingerprint, open `Incident`.  
3. Load commits in the release; extract features; rank (heuristic then model).  
4. Decision module emits action + confidence.  
5. If `propose_pr`: LLM draft → sandbox tests → PR only on pass.  
6. If `rollback`: redeploy previous digest if allowed; health check; audit.  
7. If `notify_only`: alert, no change.  
8. Dashboard/extension: approve merge or confirm rollback policy. Never auto-merge.

## API sketch (to implement)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Liveness |
| GET | `/auth/github` | OAuth / App start |
| POST | `/webhooks/github` | Signed webhooks |
| GET | `/repos` | Installed repos |
| POST | `/repos/:id/onboard` | Detect stack + open template PR |
| GET | `/incidents` | List |
| GET | `/incidents/:id` | Timeline, metrics, scores, evidence |
| POST | `/incidents/:id/approve-pr` | Human allow |
| POST | `/incidents/:id/reject` | Human reject |
| POST | `/incidents/:id/rollback` | Manual or confirm auto |
| GET | `/incidents/:id/audit` | Audit trail |

Version as `/api/v1/...` when the first real route lands.

## Rollback rules

- Roll back **image digest**, not git.  
- Verify health after.  
- Idempotent jobs.  
- Refuse auto-rollback if `Release.hasMigration`.  
- Anti-flap: cooldown + max N per window.  
- Always audit.

## LLM boundary

Allowed inputs after redaction: normalized trace, suspect hunks, test names, commit messages.

Forbidden: raw env files, tokens, customer PII, unredacted logs.

The ranker runs **without** the LLM. The LLM may be used as an **evaluation baseline** (LLM-only prompt) but not as production attribution.
