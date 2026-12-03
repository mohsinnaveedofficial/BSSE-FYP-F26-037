# OpsIntel-Bench Run Summary (`20261203T082003336795Z`)

- **Code Version**: `107e44b`
- **Dataset Version**: `0.1.0`
- **Scenarios Executed**: `1`

## Detection Metrics

| Metric | Value |
| --- | --- |
| Overall Recall | 100.0% (1/1) |
| Crash Fault Recall | N/A |
| Latency / Error-Rate Recall | N/A |
| Decoy False Alarms | 0/0 (N/A) |
| Median Detection Latency | 76.64s |

## Per-Scenario Results

| Scenario | App | Type | Expected | Detected | Actual cause | Latency (s) | Top suspect | Incident ID |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `nest-infra-bad-env` | `nest-demo` | `infrastructure` | `True` | `True` | `not_code_change` | 76.6 | `08157e8 (30)` | `5e59f82f-d95b-4c58-bbeb-b3f98bfdedc1` |

## Attribution Metrics (Stage 2 Stub)

> **Stub**: Top-1, Top-3, MRR, and baselines (`latest_commit`, `file_overlap_only`, `llm_only`) are prepared as stubs for Stage 2.
