# Features

Source: FYP overview §§4–4.5. Every feature has an evaluation; see [EVALUATION.md](EVALUATION.md).

## Engineering (C1–C5)

| ID | Feature | Behavior | Evaluation |
| --- | --- | --- | --- |
| **C1** | Telemetry ingestion and post-deploy detection | Loki + Prometheus. Parse/normalize Node/TS and Python traces. Fingerprint and dedupe. Statistical pre vs post deploy. | Recall, false alarms, detection latency on fault-injection set |
| **C2** | Change-attribution ranking | Rank commits in the release. Features: frame–hunk overlap, blame overlap, time-to-first-error, dep/config flags, message similarity. Heuristic then logreg/GB. Ablations. | Top-1, top-3, MRR vs latest-commit, file-overlap, LLM-only |
| **C3** | Remediation decision | Choose propose-PR, rollback, or notify-only (including “not a code change”). Calibrated confidence. | ECE, reliability diagram, correct-abstain rate |
| **C4** | Safe rollback | Previous **image digest**. Health check. Anti-flap. No auto-rollback on migrations. Idempotent webhooks. Audit log. | Chaos tests, success rate, MTTR |
| **C5** | Verified fix PR | LLM drafts from suspect diff + trace. Sandbox runs **project** tests. PR only if pass. Single-commit regressions only. | % injected faults with test-passing PR; false-fix rate |

## Product (P1–P4)

| ID | Feature | Behavior | Evaluation |
| --- | --- | --- | --- |
| **P1** | One-click onboarding | GitHub App, stack detect, Dockerfile + CI for NestJS and FastAPI, log-shipper, `/metrics`. Build-and-test loop. | % of 10 sample repos green with no edits; time to first deploy |
| **P2** | Incident UI and approval | Timeline, metric graph, suspect commit highlights, approve/reject PR or rollback. Slack, email, Telegram. | SUS (≥ 8 developers); timed diagnosis with vs without tool |
| **P3** | Self-hosted LLM | Local open-weight model; code stays on client/infra. | Quality gap vs hosted on the bench |
| **P4** | Security | Secret/PII redaction before LLM, prompt-injection guard, RBAC. | Redaction recall on seeded corpus; injection suite |

## Human-in-the-loop

- Never auto-merge.  
- Rollback is a **pre-approved safety fallback** the team can disable. It is not an unreviewed code change.  
- Auto-rollback is refused when the release contains a database migration.

## Stretch

- Migration-aware rollback planning  
- Third language  
- Kubernetes deploy target  
- Learn from accept/reject feedback  

## Out of scope

- Training or fine-tuning an LLM  
- CloudWatch, Azure Monitor, GCP operations  
- Multi-cloud  
- Auto-merge  
- IaC generation  
- Security scanning  
- Support for arbitrary languages/apps  
