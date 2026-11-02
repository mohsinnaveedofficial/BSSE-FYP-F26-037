# OpsIntel API

NestJS backend. Coordinates GitHub ingestion, onboarding, telemetry, ranking, decisions, rollback, sandbox PRs, alerts, and security.

## Status

NestJS starter only (`AppController` / `AppService`). Default listen port is `process.env.PORT ?? 3000`, which **collides with Next.js**. Until ConfigModule lands, start with:

```bash
npx --prefix . # from backend/
set PORT=4000
npm run start:dev
```

PowerShell:

```powershell
$env:PORT=4000
npm run start:dev
```

## Scripts

```bash
npm install
npm run start:dev    # watch
npm run start:prod
npm run test
npm run test:e2e
npm run lint
```

## Planned modules

See [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) and [docs/BUILD_PLAN.md](../docs/BUILD_PLAN.md).

| Module | Features |
| --- | --- |
| `auth` | Users, GitHub App, RBAC (P4) |
| `github` | Webhooks, commits, blame, deploys |
| `onboarding` | Stack detect + templates (P1) |
| `telemetry` | Loki, Prometheus, C1 |
| `attribution` | Ranker client, C2 |
| `decision` | C3 |
| `rollback` | C4 |
| `fixpr` | C5 |
| `alerts` | Slack, email, Telegram |
| `security` | Redaction, injection guard |
| `llm` | Hosted vs local (P3) |

First real endpoint to add: `GET /health`.

## Invariants

- Verify GitHub webhook signatures.  
- Dedupe on delivery id (duplicate and out-of-order safe).  
- Redact before any LLM call.  
- Never auto-merge.  
- Refuse auto-rollback when `Release.hasMigration`.  
- Persist image digest on every successful deploy.
