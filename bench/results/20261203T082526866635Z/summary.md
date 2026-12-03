# OpsIntel-Bench Run Summary (`20261203T082526866635Z`)

- **Code Version**: `107e44b`
- **Dataset Version**: `0.1.0`
- **Scenarios Executed**: `1`

## Detection Metrics

| Metric | Value |
| --- | --- |
| Overall Recall | 100.0% (1/1) |
| Crash Fault Recall | 100.0% |
| Latency / Error-Rate Recall | N/A |
| Decoy False Alarms | 0/0 (N/A) |
| Median Detection Latency | 75.34s |

## Per-Scenario Results

| Scenario | App | Type | Expected | Detected | Actual cause | Latency (s) | Top suspect | Incident ID |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `nest-multi-suspect-null-deref` | `nest-demo` | `null_deref` | `True` | `True` | `N/A` | 75.3 | `4481a33 (30)` | `31505202-e145-49f2-a9fb-e3cc5886f4da` |

## Attribution Metrics (Stage 2 Stub)

> **Stub**: Top-1, Top-3, MRR, and baselines (`latest_commit`, `file_overlap_only`, `llm_only`) are prepared as stubs for Stage 2.
