# OpsIntel modules

Catalog of every **repo package** and every **NestJS / frontend / ML module** the platform will contain. Status today: only the NestJS and Next.js starters exist. Paths below are the intended layout.

Related: [ARCHITECTURE.md](ARCHITECTURE.md) (data flow), [FEATURES.md](FEATURES.md) (C1–C5 / P1–P4), [BUILD_PLAN.md](BUILD_PLAN.md) (when to build).

---

## 1. Map: packages vs NestJS modules

```
opsintel/
├── frontend/                 Dashboard package (P2)
│   └── src/app/              Next.js routes (see §4)
├── backend/                  API package
│   └── src/
│       ├── common/           Shared DTOs, filters, guards
│       ├── health/           Liveness
│       ├── auth/             Users, GitHub OAuth, RBAC
│       ├── github/           App, webhooks, git data
│       ├── onboarding/       Stack detect + templates (P1)
│       ├── telemetry/        Loki / Prometheus / C1
│       ├── attribution/      Ranker features + C2
│       ├── decision/         Calibrated action C3
│       ├── rollback/         Digest rollback C4
│       ├── fixpr/            Sandbox-gated PR C5
│       ├── alerts/           Slack, email, Telegram
│       ├── security/         Redaction, injection guard P4
│       ├── llm/              Hosted vs local P3
│       └── incidents/        Incident aggregate API for clients
├── ml/                       Training + serialized ranker/decision
├── extension/                VS Code client
├── observability/            Prometheus, Loki, Promtail configs
├── templates/                NestJS + FastAPI file templates
├── sandbox/                  Isolated test runner
├── bench/                    OpsIntel-Bench
└── docs/                     This documentation
```

```mermaid
flowchart LR
  subgraph clients [Client packages]
    FE[frontend]
    EXT[extension]
  end

  subgraph api [backend NestJS]
    H[health]
    A[auth]
    G[github]
    O[onboarding]
    T[telemetry]
    AT[attribution]
    D[decision]
    R[rollback]
    F[fixpr]
    AL[alerts]
    S[security]
    L[llm]
    I[incidents]
  end

  subgraph workers [Other packages]
    ML[ml]
    SB[sandbox]
    TPL[templates]
    OBS[observability]
    BEN[bench]
  end

  FE --> I
  EXT --> I
  I --> T
  I --> AT
  I --> D
  O --> G
  O --> TPL
  T --> OBS
  AT --> ML
  D --> AT
  D --> R
  D --> F
  F --> L
  F --> S
  F --> SB
  R --> G
  AL --> D
```

---

## 2. Repo packages

| Package | Path | Role | Feature IDs | Phase |
| --- | --- | --- | --- | --- |
| Dashboard | `frontend/` | Next.js UI: onboard, incidents, approve/reject | P2 | 0–3 |
| API | `backend/` | NestJS coordinator for all layers | all | 0–3 |
| Ranking / decision training | `ml/` | Heuristic then logreg/GB; calibration | C2, C3 | 2–3 |
| VS Code extension | `extension/` | Second client of the same API | P2 | 0, 3 |
| Observability configs | `observability/` | Prometheus, Loki, Promtail, alert rules | C1 | 0, 2 |
| Onboarding templates | `templates/` | Dockerfile, Actions, log-shipper, `/metrics` | P1 | 1 |
| Sandbox runner | `sandbox/` | Run project tests on a draft patch | C5 | 3 |
| Benchmark | `bench/` | Fault injection, labels, eval scripts | §11 | 2 |
| Docs | `docs/` | Plan, architecture, this catalog | — | done |

---

## 3. Backend NestJS modules

Convention for each module: `backend/src/<name>/` with `*.module.ts`, controller, service, DTOs. Prefix HTTP with `/api/v1` once the first real route lands.

### 3.1 `common`

| | |
| --- | --- |
| **Purpose** | Shared types, exceptions, pagination, logging, request IDs |
| **Owns** | `Incident`, `Release`, `CommitScore`, `RemediationDecision` types; HTTP exception filter |
| **Depends on** | nothing |
| **Used by** | every module |
| **Phase** | 0 |

Not a feature by itself. Keeps feature names identical between NestJS extractors and `ml/`.

### 3.2 `health`

| | |
| --- | --- |
| **Purpose** | Liveness/readiness for Compose, the dashboard, and the VS Code stub |
| **HTTP** | `GET /health` — process up; later `GET /health/ready` (Postgres + Redis) |
| **Depends on** | Config, later TypeORM/Prisma + Redis |
| **Phase** | 0 |

### 3.3 `auth`

| | |
| --- | --- |
| **Purpose** | Users, sessions/JWT, GitHub login, RBAC (owner / member / viewer) |
| **Feature** | P4 (RBAC) |
| **HTTP** | `GET /auth/github`, callback, `GET /auth/me`, org members |
| **Entities** | `User`, `Organization`, `Membership` |
| **Depends on** | `common` |
| **Invariants** | Viewer cannot approve PRs or trigger rollback |
| **Phase** | 0–1 |

### 3.4 `github`

| | |
| --- | --- |
| **Purpose** | GitHub App installs, signed webhooks, commits, diffs, blame, deployments, image digest |
| **Feature** | Ingestion layer; feeds P1 and C2–C4 |
| **HTTP** | `POST /webhooks/github`, `GET /repos` |
| **Entities** | `GitHubInstallation`, `Repository`, `WebhookDelivery`, `Release` |
| **Depends on** | `auth`, `common` |
| **Invariants** | Verify signature. Dedupe `X-GitHub-Delivery`. Tolerate out-of-order events. Store **image digest** and **migration flag** on deploy |
| **Phase** | 1 |

Webhook types to handle: `installation`, `push`, `pull_request`, `deployment_status` / `registry_package` (digest), `workflow_run`.

### 3.5 `onboarding`

| | |
| --- | --- |
| **Purpose** | Detect NestJS vs FastAPI; render files from `templates/`; open bootstrap PR; optional local build-and-test |
| **Feature** | P1 |
| **HTTP** | `POST /repos/:id/onboard`, `GET /repos/:id/stack` |
| **Depends on** | `github`, `templates/` package |
| **Detection** | NestJS: `package.json` + `@nestjs/core`. FastAPI: requirements/pyproject + FastAPI import |
| **Does not** | Force-push to `main`. Developer merges the bootstrap PR |
| **Eval** | ≥ 80% of 10 sample repos green with no manual edits |
| **Phase** | 1 |

### 3.6 `telemetry`

| | |
| --- | --- |
| **Purpose** | Pull Loki logs and Prometheus metrics; parse Node/TS and Python traces; fingerprint; statistical pre vs post deploy |
| **Feature** | C1 |
| **HTTP** | Internal workers; `GET /incidents/:id/telemetry` via `incidents` |
| **Entities** | raw windows stored on `Incident` (error rate, latency, fingerprints) |
| **Depends on** | `github` (deploy windows), `observability/` configs on the app side |
| **Invariants** | Document the statistical test. Dedupe fingerprints |
| **Eval** | Recall, false alarms, median detect ≤ 2 min |
| **Phase** | 2 |

### 3.7 `attribution`

| | |
| --- | --- |
| **Purpose** | Feature extraction per commit in the release; heuristic then trained ranker |
| **Feature** | C2 |
| **Entities** | `CommitScore` |
| **Depends on** | `github` (diff, blame, messages), `telemetry` (frames, ttf-error), `ml/` artifact |
| **Features** | frame–hunk overlap, blame overlap, time-to-first-error, dep/config flags, message similarity |
| **Does not** | Call the LLM for production ranking |
| **Eval** | Top-1, top-3, MRR vs latest-commit, file-overlap, LLM-only |
| **Phase** | 2 (heuristic), 3 (trained model) |

### 3.8 `decision`

| | |
| --- | --- |
| **Purpose** | Choose `propose_pr` \| `rollback` \| `notify_only` with calibrated confidence |
| **Feature** | C3 |
| **Entities** | `Decision` |
| **Depends on** | `attribution`, `github` (migration flag), `telemetry` (severity) |
| **Invariants** | Abstain (`notify_only`) when confidence is low or incident is likely not a code change |
| **Eval** | ECE ≤ 0.10, reliability diagram, correct-abstain ≥ 80% |
| **Phase** | 3 |

### 3.9 `rollback`

| | |
| --- | --- |
| **Purpose** | Redeploy **previous image digest**; health check; anti-flap; audit |
| **Feature** | C4 |
| **HTTP** | `POST /incidents/:id/rollback` (also invoked by `decision` when policy allows) |
| **Entities** | rollback job on `Remediation`, `AuditEvent` |
| **Depends on** | `github` / deploy target, `telemetry` (health) |
| **Invariants** | Not a git revert. Refuse auto-rollback if `Release.hasMigration`. Idempotent. Cooldown. Team can disable auto-rollback |
| **Eval** | Chaos: replayed webhooks, kill mid-rollback, concurrent incidents |
| **Phase** | 3 |

### 3.10 `fixpr`

| | |
| --- | --- |
| **Purpose** | LLM draft patch from suspect diff + trace; run `sandbox/`; open PR only if tests pass |
| **Feature** | C5 |
| **HTTP** | Approval: `POST /incidents/:id/approve-pr`, `POST /incidents/:id/reject` |
| **Depends on** | `attribution`, `llm`, `security`, `sandbox/`, `github` |
| **Invariants** | Never auto-merge. Single-commit regressions only. Zero PRs with failing tests |
| **Phase** | 3 |

### 3.11 `alerts`

| | |
| --- | --- |
| **Purpose** | Notify developers on incident + decision |
| **Feature** | P2 |
| **Channels** | Slack, email, Telegram |
| **Depends on** | `decision`, `incidents`, `auth` (destinations) |
| **Phase** | 3 |

### 3.12 `security`

| | |
| --- | --- |
| **Purpose** | Secret/PII redaction before LLM; prompt-injection guard |
| **Feature** | P4 |
| **Depends on** | `common` |
| **Used by** | `llm`, `fixpr` |
| **Eval** | ≥ 95% redaction recall on seeded corpus; injection test suite |
| **Phase** | 3 |

RBAC lives in `auth`; this module is content safety for model calls.

### 3.13 `llm`

| | |
| --- | --- |
| **Purpose** | Route explanation + patch drafting to hosted API or local open-weight model |
| **Feature** | P3 |
| **Depends on** | `security` (always redact first) |
| **Does not** | Train or fine-tune. Does not own attribution |
| **Eval** | Quality gap hosted vs local on the bench |
| **Phase** | 3 |

### 3.14 `incidents`

| | |
| --- | --- |
| **Purpose** | Aggregate read model for dashboard and VS Code: timeline, metrics, scores, decision, remediations, audit |
| **Feature** | P2 (API for the UI) |
| **HTTP** | `GET /incidents`, `GET /incidents/:id`, `GET /incidents/:id/audit` |
| **Entities** | `Incident` plus joins |
| **Depends on** | `telemetry`, `attribution`, `decision`, `fixpr`, `rollback` |
| **Phase** | 2 (list/detail), 3 (approvals wired) |

---

## 4. Frontend modules (Next.js)

Package: `frontend/`. App Router under `src/app/`.

| Module / route | UI | Uses API | Phase |
| --- | --- | --- | --- |
| `layout` + shell | Nav: Overview, Repos, Incidents, Settings | `/auth/me` | 0 |
| `/` overview | Connect GitHub CTA | `/health`, `/auth/github` | 0 |
| `/repos` | Installed repos, detected stack | `/repos` | 1 |
| `/repos/[id]/onboard` | Generate pipeline, bootstrap PR status | `POST /repos/:id/onboard` | 1 |
| `/incidents` | List, severity, status | `GET /incidents` | 2 |
| `/incidents/[id]` | Timeline, metric graph, highlighted hunks, scores, decision, approve/reject | incident + approval endpoints | 2–3 |
| `/settings` | Rollback enable/disable, alerts, LLM mode, members | settings + `auth` | 3 |

Shared UI pieces (create under `src/components/`): `IncidentTimeline`, `MetricChart`, `SuspectDiff`, `DecisionBadge`, `ApprovalBar`.

The browser never holds GitHub App private keys.

---

## 5. VS Code extension modules

Package: `extension/`.

| Module | Responsibility | Phase |
| --- | --- | --- |
| `auth` | Token / API URL (`opsintel.apiUrl`) | 0 |
| `health` | Command: ping `GET /health` | 0 |
| `incidentsView` | Tree view of incidents | 3 |
| `suspectOpen` | Open blamed file at line | 3 |
| `approval` | Approve/reject PR or rollback (same rules as dashboard) | 3 |

No merge from the extension. Show “rollback blocked: migration” explicitly.

---

## 6. ML package modules

Package: `ml/`. Training lives here; NestJS `attribution` / `decision` load the artifact.

| Module | Responsibility | Feature |
| --- | --- | --- |
| `features/` | Same five feature families as the backend extractor | C2 |
| `ranker/heuristic` | Weighted sum baseline (month-3 gate) | C2 |
| `ranker/model` | Logistic regression or gradient boosting + ablations | C2 |
| `decision/` | Action classifier + Platt/isotonic calibration | C3 |
| `eval/` | Top-k, MRR, ECE, vs three baselines | §11 |
| `models/` | Serialized weights (not huge binaries in git) | — |

---

## 7. Supporting packages (not NestJS)

| Package | Modules / folders | Responsibility |
| --- | --- | --- |
| `templates/` | `nestjs/`, `fastapi/` | Dockerfile, `ci.yml`, `/metrics` snippet, Promtail |
| `observability/` | `prometheus.yml`, Loki, Promtail, `alerts/` | Scrape and log pipeline for onboarded apps + local Compose |
| `sandbox/` | runner image + entry command | Clone, apply patch, `npm test` / `pytest`, return pass/fail |
| `bench/` | `apps/`, `injectors/`, `labels.json`, `scripts/` | 6–8 apps, ≥ 150 faults, decoys, repo-level split |

---

## 8. Feature → module index

| ID | Primary modules | Supporting |
| --- | --- | --- |
| C1 | `telemetry` | `observability/`, `github` |
| C2 | `attribution`, `ml/ranker` | `github`, `telemetry`, `bench/` |
| C3 | `decision`, `ml/decision` | `attribution` |
| C4 | `rollback` | `github`, `telemetry`, `auth` (policy) |
| C5 | `fixpr`, `sandbox/` | `llm`, `security`, `github` |
| P1 | `onboarding`, `templates/` | `github` |
| P2 | `incidents`, `frontend/`, `extension/`, `alerts` | — |
| P3 | `llm` | `security` |
| P4 | `security`, `auth` (RBAC) | — |

---

## 9. Build order (modules)

1. `health`, `common`, frontend shell, extension health stub  
2. `auth`, `github`, `onboarding` + `templates/`  
3. `telemetry` + `observability/` + `incidents` (read) + `attribution` heuristic + `bench/`  
4. `ml` train, `decision`, `rollback`, `fixpr` + `sandbox/`, `llm`, `security`, `alerts`, frontend/extension approvals  

If month 3 misses the bench + baseline gate, cut `fixpr`/`sandbox` or `llm` local mode first — not `telemetry` or heuristic `attribution`.
