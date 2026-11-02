# OpsIntel build plan

This plan turns the FYP overview into an implementation order. The repo today has a NestJS starter (`backend/`) and a Next.js starter (`frontend/`). Everything else is created as we execute each phase.

**Hard gate (overview §11.3):** by the end of month 3, OpsIntel-Bench and a ranking **baseline** must exist. If they do not, cut scope (drop C5 sandbox PRs or P3 local LLM first).

## Principles

1. Ship a thin vertical slice before polishing: GitHub webhook → fake incident → ranked commit on the dashboard.
2. Heuristic ranking first, trained model second. The heuristic is already a defensible baseline.
3. Never auto-merge. Never auto-rollback a release that includes a migration.
4. Idempotent webhooks from day one (dedupe on delivery id + event type).
5. Redact secrets/PII before any LLM call, even in demos.
6. Honest metrics. Low fix-PR rates are acceptable.

## Target stack (locked by the overview)

| Piece | Choice |
| --- | --- |
| Dashboard | Next.js + React (`frontend/`) |
| API | NestJS (`backend/`, listen on **3000**) |
| Data | PostgreSQL + Redis (add in Phase 0) |
| Containers / CI | Docker, GitHub Actions |
| Metrics / logs | Prometheus, Loki, Promtail |
| Ranking model | Heuristic → logistic regression or gradient boosting (`ml/`) |
| Explanations / patches | Hosted LLM API; optional local open-weight (P3) |
| Supported app stacks | NestJS and FastAPI only |
| Extra client | VS Code extension (`extension/`) |

## Proposed NestJS modules

Create these under `backend/src/` as phases unlock them:

| Module | Phase | Owns |
| --- | --- | --- |
| `auth` | 0 | Users, GitHub App install, RBAC |
| `github` | 1 | Webhooks, commits, diffs, blame, deployments |
| `onboarding` | 1 | Stack detect, template apply, build-and-test loop |
| `telemetry` | 2 | Loki/Prometheus clients, fingerprints, detection (C1) |
| `attribution` | 2–3 | Feature extraction, ranker client (C2) |
| `decision` | 3 | Propose-PR / rollback / notify-only + calibration (C3) |
| `rollback` | 3 | Image-digest redeploy, health, anti-flap, audit (C4) |
| `fixpr` | 3 | LLM draft + sandbox gate (C5) |
| `alerts` | 3 | Slack, email, Telegram |
| `security` | 3 | Redaction, prompt-injection guard (P4) |
| `llm` | 3 | Hosted vs local router (P3) |

---

## Phase 0 — Foundations (week 1–2)

**Goal:** a runnable monorepo story and shared contracts.

- [ ] Root `docker-compose.yml`: Postgres, Redis, Prometheus, Loki, Promtail, Grafana (dev only).
- [ ] Root `.env.example` (no secrets). Point backend `PORT=4000`.
- [ ] NestJS: ConfigModule, TypeORM or Prisma + Postgres, Redis, health endpoint `GET /health`.
- [ ] Enable CORS for `http://localhost:3000`.
- [ ] Shared TypeScript types for Incident, Release, CommitScore, RemediationDecision (start in `backend/src/common/`).
- [ ] Dashboard shell: login placeholder, empty Incidents list, Settings.
- [ ] VS Code extension stub that hits `GET /health`.

**Exit:** `docker compose up`, API health green, Next.js talks to NestJS.

---

## Phase 1 — GitHub + onboarding (P1) (week 3–6)

**Goal:** install the GitHub App, detect stack, generate files, prove a green pipeline on sample repos.

- [ ] GitHub App: installation, webhook signature verify, store installation tokens.
- [ ] Idempotent webhook inbox (unique on `X-GitHub-Delivery`).
- [ ] Repo tree + language/framework detect: NestJS (`package.json` + `@nestjs/core`) vs FastAPI (`requirements` + `FastAPI`).
- [ ] Templates in `templates/` for Dockerfile, GitHub Actions (build/test/push), Promtail/log-shipper, `/metrics` snippet.
- [ ] Open a “bootstrap” PR with generated files (developer merges).
- [ ] Build-and-test loop: clone, `docker build`, run unit tests in CI template.
- [ ] Dashboard: Connect GitHub, pick repo, show detected stack, “Generate pipeline”.
- [ ] Measure on **10 sample repos** (onboarding eval). Target: ≥ 80% green with no manual edits.

**Exit:** at least one NestJS and one FastAPI demo repo go green from OpsIntel templates.

---

## Phase 2 — Detection + heuristic attribution + UI (C1, C2 baseline, P2) (week 7–12)

**Goal:** month-3 gate. Bench exists. Heuristic ranker exists. Incident UI exists.

### C1 Telemetry

- [ ] Pull Loki logs and Prometheus metrics for a service + deploy window.
- [ ] Stack-trace parsers: Node/TS and Python; normalize frames (file, line, function).
- [ ] Error fingerprint + dedupe.
- [ ] Pre-deploy vs post-deploy statistical test (error rate, latency). Start with a simple proportion or Mann–Whitney; document the test.
- [ ] Incident record: service, deploy sha/digest, window, fingerprints, severity.

### C2 Heuristic ranker (baseline)

Features to compute for each commit in the release:

1. Stack-frame ↔ diff-hunk overlap  
2. Blame-line overlap  
3. Time from deploy to first error  
4. Dependency or config change flags  
5. Commit-message similarity to error text  

Score = weighted sum. Persist scores. This is the “heuristic baseline” the trained model must beat.

### Bench (month-3 gate)

- [ ] `bench/` with 6–8 OSS (or demo) apps, 30–50 commit histories.
- [ ] Fault injector: ≥ 150 single-commit faults (exceptions, nulls, config, deps, latency, leaks, migrations, silent wrong output).
- [ ] Decoys: no-fault, multi-suspect, infrastructure-only (“not a code change”).
- [ ] Repo-level train/test split.
- [ ] Scripts: `inject`, `run-detect`, `rank`, `report` (recall, top-1, top-3, MRR).

### P2 UI (thin)

- [ ] Incident timeline, metric sparkline, suspect commit with highlighted hunks.
- [ ] Approve / reject placeholders (wire in Phase 3).

**Exit:** written baseline numbers on held-out bench repos. Dashboard can open one injected incident.

---

## Phase 3 — Decision, rollback, verified PRs, security (C3–C5, P3–P4) (FYP-2)

### C2 trained model

- [ ] Export feature matrix from bench.
- [ ] Train logistic regression **or** gradient boosting in `ml/`.
- [ ] Ablations (drop each feature family).
- [ ] Compare vs: latest commit, file-overlap only, LLM-only prompt.
- [ ] NestJS loads the serialized model for live ranking.

### C3 Calibrated decision

Actions: `propose_pr` | `rollback` | `notify_only` (includes “likely not a code change”).

- [ ] Features: top-1 score, score gap, detection severity, migration flag, test availability.
- [ ] Calibrate (Platt or isotonic). Report ECE, reliability diagram, correct-abstain rate.
- [ ] Abstain when confidence is low.

### C4 Safe rollback

- [ ] Record image digest per successful deploy.
- [ ] Redeploy **previous digest**, not `git revert`.
- [ ] Health check after rollback; audit log.
- [ ] Refuse auto-rollback if release contains a migration.
- [ ] Anti-flapping (cooldown, max rollbacks per service).
- [ ] Idempotent under duplicate/out-of-order webhooks.
- [ ] Chaos tests: replay 1,000 shuffled webhooks, kill mid-rollback, concurrent incidents.
- [ ] Team setting: enable/disable auto-rollback. Default off until health checks are proven.

### C5 Verified fix PR

- [ ] LLM sees redacted: suspect diff, normalized trace, failing test name if known.
- [ ] Draft patch scoped to **single-commit regressions**.
- [ ] `sandbox/` runs the **project’s** tests. Open PR **only** if tests pass.
- [ ] Never auto-merge. Dashboard + VS Code approve/reject.

### P2 complete + alerts

- [ ] Slack, email, Telegram.
- [ ] Timed diagnosis task + SUS (≥ 8 developers) when the UI is stable.

### P3 / P4

- [ ] Secret and PII redaction before LLM; seeded-corpus recall ≥ 95%.
- [ ] Prompt-injection test suite.
- [ ] RBAC: owner / member / viewer.
- [ ] Optional local open-weight model; measure quality gap vs hosted on the bench.

**Exit:** demo path: inject fault → detect → rank → notify → sandbox PR **or** rollback → human approval.

---

## Phase 4 — Evaluation, pilot, stretch (overview §11–12)

- [ ] Full eval report (see [EVALUATION.md](EVALUATION.md)). Report misses honestly.
- [ ] Pilot: one real team, ≥ 2 live services, ≥ 6 weeks, signed data-handling letter first.
- [ ] Replay arm if live incidents are scarce.
- [ ] Stretch only if core is green: migration-aware rollback, third language, Kubernetes target, learn from accept/reject.

---

## Demo script (keep this working at all times after Phase 2)

1. Connect a sample FastAPI or NestJS repo.  
2. Generate Dockerfile + workflow; show green Actions run.  
3. Deploy; show metrics and logs.  
4. Inject a crash in a commit; deploy.  
5. Incident appears; ranked commits; highlighted hunk.  
6. Decision: PR (tests pass in sandbox) or rollback (previous digest) or notify-only.  
7. Human approves. Audit log visible.

---

## Suggested first tickets (this week)

1. Set backend `PORT=4000` and a `/health` endpoint.  
2. Add root Docker Compose for Postgres + Redis.  
3. Dashboard: replace the Next.js starter page with an OpsIntel shell.  
4. Scaffold `templates/nestjs` and `templates/fastapi` folders (even empty files).  
5. Write `bench/FAULT_TAXONOMY.md` listing the 150-fault categories.

Do **not** start LLM patch generation until C1 + heuristic C2 work on one demo app.
