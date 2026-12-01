# OpsIntel-Bench Run Summary (`20261130T103456782Z-nest-infra-bad-env`)

- **Code Version**: `d130a52`
- **Dataset Version**: `0.1.0`
- **Scenarios Executed**: `1`

## Detection Metrics

| Metric | Value |
| --- | --- |
| Overall Recall | 100.0% (1/1) |
| Crash Fault Recall | N/A |
| Latency / Error-Rate Recall | N/A |
| Decoy False Alarms | 0/0 (N/A) |
| Median Detection Latency | 75.8s |

## Per-Scenario Results

| Scenario | App | Type | Expected | Detected | Actual cause | Latency (s) | Top suspect | Incident ID |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `nest-infra-bad-env` | `nest-demo` | `infrastructure` | `True` | `True` | `code_change` | 75.8 | `08157e8 (30)` | `52c1b527-824c-4c3e-a34f-5a945ed3b15a` |

## Attribution Metrics (Stage 2 Stub)

> **Stub**: Top-1, Top-3, MRR, and baselines (`latest_commit`, `file_overlap_only`, `llm_only`) are prepared as stubs for Stage 2.
