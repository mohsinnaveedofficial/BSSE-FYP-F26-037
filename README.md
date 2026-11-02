# OpsIntel Platform

AI-assisted DevOps automation and application reliability platform. Final Year Project (FYP) academic prototype.

OpsIntel connects to a GitHub repository, generates Docker and CI/CD templates for NestJS and FastAPI, monitors the running app with Prometheus and Loki, then uses a custom change-attribution model to explain incidents and choose among **propose a PR**, **roll back**, or **notify only**. Humans always approve merges. The platform never auto-merges.

## Current status

| Area | Status |
| --- | --- |
| Next.js dashboard (`frontend/`) | Starter app only |
| NestJS API (`backend/`) | Starter app only |
| Ranking model, sandbox, VS Code extension, observability, templates, bench | Planned — see [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md) |

## Repository layout

```
opsintel/
├── frontend/          Next.js / React dashboard (P2)
├── backend/           NestJS API — coordinates all layers
├── ml/                Custom ranking + calibrated decision model (C2, C3)
├── extension/         VS Code client
├── observability/     Prometheus, Loki, Promtail configs (C1)
├── templates/         Dockerfile, GitHub Actions, log-shipper, /metrics (P1)
├── sandbox/           Isolated test runner for fix PRs (C5)
├── bench/             OpsIntel-Bench fault-injection dataset (Section 11)
└── docs/              Architecture, build plan, evaluation
```

## Architecture (five layers)

```mermaid
flowchart TB
  subgraph clients [Clients]
    Dash[Next.js dashboard]
    VSC[VS Code extension]
  end

  subgraph nest [NestJS backend]
    Ing[Ingestion: GitHub App and webhooks]
    Auto[Automation: stack detect and templates]
    Obs[Observability: Loki and Prometheus]
    AI[AI reasoning: rank, decide, PR, rollback]
    Sec[Security: redaction, injection guard, RBAC]
  end

  GitHub[GitHub]
  Prom[Prometheus]
  Loki[Loki]
  LLM[Hosted or local LLM]
  Rank[Custom ranking model]

  Dash --> nest
  VSC --> nest
  GitHub --> Ing
  Auto --> GitHub
  Prom --> Obs
  Loki --> Obs
  Obs --> AI
  Rank --> AI
  LLM --> AI
  Sec --> AI
```

**Ingestion** — GitHub App, API, and webhooks. Tolerate duplicate and out-of-order delivery.

**Automation** — Detect NestJS or FastAPI, emit Dockerfile, GitHub Actions, log-shipper, and `/metrics`. Validate with a build-and-test loop.

**Observability** — Parse Node/TS and Python stack traces, fingerprint errors, compare post-deploy vs pre-deploy windows.

**AI reasoning and recovery** — Rank commits in the release, pick propose-PR / rollback / notify-only with calibrated confidence, sandbox-verify fix PRs, redeploy the previous image digest with health checks.

**Security and privacy** — Redact secrets and PII before any LLM call, prompt-injection guard, RBAC, optional self-hosted open-weight model.

The LLM writes explanations and draft patches. It does **not** do the core attribution. That is the original ranking model.

## Feature map

Engineering: **C1** detection, **C2** attribution ranking, **C3** calibrated decision, **C4** safe rollback, **C5** verified fix PRs.

Product: **P1** one-click onboarding, **P2** incident UI and approvals, **P3** self-hosted LLM, **P4** security layer.

Out of scope: training an LLM, CloudWatch/Azure Monitor/GCP, multi-cloud, auto-merge, IaC generation, security scanning, “any language.”

Full definitions and evaluation targets: [docs/FEATURES.md](docs/FEATURES.md).

## Quick start (what exists today)

You need Node.js 20+. Backend and frontend both default toward port 3000; run the API on **4000**.

```bash
# API
cd backend
npm install
set PORT=4000
npm run start:dev

# Dashboard (new terminal)
cd frontend
npm install
npm run dev
```

Dashboard: http://localhost:3000  
API: http://localhost:4000

When Docker Compose lands (Phase 0 in the build plan), Postgres, Redis, Prometheus, and Loki will start from the repo root.

## How we will build it

Follow **[docs/BUILD_PLAN.md](docs/BUILD_PLAN.md)** in order. Month-3 gate from the FYP document: **OpsIntel-Bench plus a ranking baseline must exist**, or scope is cut.

## Docs

| Doc | Purpose |
| --- | --- |
| [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md) | Phased implementation plan |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Layers, data flow, APIs |
| [docs/MODULES.md](docs/MODULES.md) | All packages and NestJS / UI / ML modules |
| [docs/FEATURES.md](docs/FEATURES.md) | C1–C5, P1–P4, stretch, out of scope |
| [docs/EVALUATION.md](docs/EVALUATION.md) | OpsIntel-Bench and starting targets |
| [docs/PROJECT_OVERVIEW.md](docs/PROJECT_OVERVIEW.md) | Condensed FYP overview |

Package READMEs: [frontend](frontend/README.md), [backend](backend/README.md), [ml](ml/README.md), [extension](extension/README.md), [observability](observability/README.md), [templates](templates/README.md), [sandbox](sandbox/README.md), [bench](bench/README.md).

## Responsible use

This is an academic prototype. Rankings are likely causes, not guaranteed diagnoses. Fix PRs require human approval. Auto-rollback is refused when a release contains a database migration. Secrets and PII must be redacted before LLM calls.

## License

UNLICENSED while this remains an FYP prototype. Confirm with the project supervisor before publishing.
