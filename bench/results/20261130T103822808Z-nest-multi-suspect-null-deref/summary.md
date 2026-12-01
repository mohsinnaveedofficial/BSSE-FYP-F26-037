# OpsIntel-Bench Run Summary (`20261130T103822808Z-nest-multi-suspect-null-deref`)

- **Code Version**: `d130a52`
- **Dataset Version**: `0.1.0`
- **Scenarios Executed**: `1`

## Detection Metrics

| Metric | Value |
| --- | --- |
| Overall Recall | 100.0% (1/1) |
| Crash Fault Recall | 100.0% |
| Latency / Error-Rate Recall | N/A |
| Decoy False Alarms | 0/0 (N/A) |
| Median Detection Latency | 135.32s |

## Per-Scenario Results

| Scenario | App | Type | Expected | Detected | Actual cause | Latency (s) | Top suspect | Incident ID |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `nest-multi-suspect-null-deref` | `nest-demo` | `null_deref` | `True` | `True` | `N/A` | 135.3 | `521cf52 (30)` | `e1cea965-cf8b-4ec4-8a47-5a39567cbf63` |

## Attribution Metrics (Stage 2 Stub)

> **Stub**: Top-1, Top-3, MRR, and baselines (`latest_commit`, `file_overlap_only`, `llm_only`) are prepared as stubs for Stage 2.
