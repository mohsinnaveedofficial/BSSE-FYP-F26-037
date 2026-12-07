# nest-demo — OpsIntel Demo Target App

A small NestJS application used as the **monitored target** for the OpsIntel platform.  
It exposes realistic HTTP endpoints, Prometheus metrics, structured JSON logs, and a toggleable bug for incident simulation.

---

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/health` | Health check — always 200 |
| `GET` | `/users` | List all users (in-memory) |
| `GET` | `/users/:id` | Get a user; 404 if missing |
| `GET` | `/orders` | List all orders |
| `GET` | `/orders/:id` | **Bug endpoint** — crashes with null-deref when `BUG_ENABLED=true` and order has no metadata |
| `GET` | `/orders/:id/items` | List items for an order |
| `GET` | `/metrics` | Prometheus metrics (prom-client) |

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3001` | HTTP listen port |
| `APP_VERSION` | `dev` | Semver release (e.g. `1.2.3`) |
| `GIT_SHA` | `unknown` | Git commit SHA |
| `LOG_LEVEL` | `info` | Pino log level |
| `BUG_ENABLED` | `false` | Set to `true` to enable deliberate null-deref crash |
| `NODE_ENV` | `development` | `production` disables pino-pretty |

---

## Running Locally (bare Node)

```bash
cd bench/demo-apps/nest-demo
npm install
npm run build        # compile TypeScript → dist/

# Normal run
node dist/main.js

# Bug enabled
BUG_ENABLED=true APP_VERSION=1.0.0 GIT_SHA=abc1234 node dist/main.js
```

---

## Running the Full Stack (Docker Compose)

> Run from the **repo root**.

```bash
# 1. Start everything (Postgres, Redis, nest-demo, Prometheus, Loki, Promtail, Grafana)
docker compose up -d

# 2. Wait ~20 s, then verify:
#    nest-demo health:   http://localhost:3001/health
#    Prometheus targets: http://localhost:9090/targets   ← nest-demo must be UP
#    Grafana:            http://localhost:3000            (admin / admin)

# 3. Start the traffic generator (optional profile)
docker compose --profile traffic up -d traffic-gen

# 4. Enable the bug (triggers 500s on /orders/o2 and /orders/o4)
BUG_ENABLED=true docker compose up -d nest-demo
```

---

## Toggling the Bug

### Via environment variable (no code change)
```bash
# Enable
BUG_ENABLED=true docker compose up -d nest-demo

# Disable
BUG_ENABLED=false docker compose up -d nest-demo
```

### Via code (one-line change — `src/orders/orders.controller.ts`)
```ts
// Line 10 — change to:
const BUG_ENABLED = true;   // hard-coded on
// or
const BUG_ENABLED = false;  // hard-coded off
```
Commit the change; the GitHub Actions workflow fires a `deployment` webhook that OpsIntel receives.

---

## Traffic Generator

```bash
# Node (no extra deps — uses built-in fetch, Node 22+)
node bench/demo-apps/nest-demo/traffic-gen.js \
  --url http://localhost:3001 \
  --rps 10

# Or via Docker Compose profile
docker compose --profile traffic up -d
```

Options:
- `--url`      Target base URL (default `http://localhost:3001`)
- `--rps`      Requests per second (default `10`)
- `--duration` Seconds to run (default `0` = forever)

---

## Acceptance Checks

### 1. Prometheus shows nest-demo target as UP

Go to http://localhost:9090/targets — `nest-demo` must show **State: UP**.

PromQL sanity check:
```promql
up{job="nest-demo"}
```

### 2. Bug OFF — error rate ≈ 0

```promql
# 5xx rate per minute
sum(rate(http_requests_total{app="nest-demo", status_code=~"5.."}[1m]))
```
Expected: `0` (or very close)

### 3. Bug ON + traffic gen — errors appear within 1 minute

```bash
BUG_ENABLED=true docker compose up -d nest-demo
docker compose --profile traffic up -d
```

#### PromQL — error count per minute
```promql
sum(increase(http_requests_total{app="nest-demo", status_code=~"5.."}[1m]))
```

#### PromQL — error count per minute by route
```promql
sum by (route) (rate(http_requests_total{app="nest-demo", status_code=~"5.."}[1m])) * 60
```

#### PromQL — p95 latency for the bug route
```promql
histogram_quantile(0.95,
  sum(rate(http_request_duration_seconds_bucket{app="nest-demo", route="/orders/:id"}[2m])) by (le)
)
```

#### LogQL — error logs with stack traces (any version)
```logql
{app="nest-demo", level="error"} | json | line_format "[{{.level}}] {{.message}}\n{{.gitSha}} route={{.route}} status={{.statusCode}}"
```

#### LogQL — error logs for a specific version
```logql
{app="nest-demo", level="error", version="1.0.0"} | json | __error__=""
```

#### LogQL — error count per minute
```logql
sum(rate({app="nest-demo", level="error"}[1m]))
```

#### LogQL — stack traces only (non-empty err.stack field)
```logql
{app="nest-demo", level="error"} | json | err_stack != ""
```

---

## Metrics Exposed

| Metric | Type | Labels |
|--------|------|--------|
| `http_requests_total` | Counter | `method`, `route`, `status_code` |
| `http_request_duration_seconds` | Histogram | `method`, `route`, `status_code` |
| `app_info` | Gauge | `version`, `git_sha`, `app` |
| Node.js default metrics | — | (prom-client defaults) |

---

## Project Structure

```
bench/demo-apps/nest-demo/
├── src/
│   ├── main.ts                       # Bootstrap
│   ├── app.module.ts                 # Root module
│   ├── filters/
│   │   └── all-exceptions.filter.ts  # Global error logger → 500
│   ├── metrics/
│   │   ├── metrics.module.ts         # prom-client registry + middleware
│   │   └── metrics.controller.ts     # GET /metrics
│   ├── health/                       # GET /health
│   ├── users/                        # GET /users, /users/:id
│   └── orders/                       # GET /orders, /orders/:id  ← bug here
├── traffic-gen.js                    # Steady mixed-traffic script
├── Dockerfile                        # Multi-stage, non-root
├── package.json
└── tsconfig.json

infra/
├── prometheus/prometheus.yml
├── loki/loki-config.yml
├── promtail/promtail-config.yml
└── grafana/provisioning/
    ├── datasources/datasources.yml
    └── dashboards/
        ├── dashboards.yml
        └── nest-demo.json            # Pre-built dashboard

.github/workflows/
└── nest-demo.yml                     # CI: test → build → GitHub Deployment webhooks
```

---

## GitHub Actions — Deployment Webhooks

On every push to `main` that touches the demo app, the workflow:

1. Installs, builds, and tests the app.
2. Creates a **GitHub Deployment** (`environment: production`, `ref: <SHA>`).
3. Posts `deployment_status: in_progress`.
4. Builds and pushes the Docker image tagged `:<SHA>` to GHCR.
5. Posts `deployment_status: success` (or `failure`).

OpsIntel's backend receives the resulting `deployment` and `deployment_status` webhooks, creates a `Release` row, and flags it as having a migration if the commit touches `db/migrations/`.

<!-- Benchmark history marker v1.0.2 -->

<!-- SLO: 99.9% availability, p95 < 200ms -->
