# Observability configs (C1)

Prometheus (metrics) and Loki (logs) for **apps onboarded by OpsIntel**, and for local platform development.

## Status

Not implemented. Add Compose services in Phase 0; scrape configs here.

## Planned files

```
observability/
  prometheus.yml
  loki-config.yml
  promtail-config.yml
  alerts/                 recording/alert rules for error rate and latency
  dashboards/             optional Grafana JSON (dev only)
```

## Detection contract

The backend `telemetry` module will:

1. Query Loki for logs in pre-deploy and post-deploy windows.  
2. Query Prometheus for error rate / latency.  
3. Parse Node/TS and Python stack traces.  
4. Fingerprint and dedupe.  
5. Run a documented statistical test vs baseline.  

Onboarded apps must expose `/metrics` and ship logs via the templates in `templates/`.

## Local ports (proposed)

| Service | Port |
| --- | --- |
| Prometheus | 9090 |
| Loki | 3100 |
| Grafana (dev) | 3001 |

Do not collide with Next.js `:3000` or NestJS `:4000`.
