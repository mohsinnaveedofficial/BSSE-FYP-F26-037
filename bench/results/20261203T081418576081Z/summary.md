# OpsIntel-Bench Run Summary (`20261203T081418576081Z`)

- **Code Version**: `107e44b`
- **Dataset Version**: `0.1.0`
- **Scenarios Executed**: `1`

## Detection Metrics

| Metric | Value |
| --- | --- |
| Overall Recall | 100.0% (1/1) |
| Crash Fault Recall | N/A |
| Latency / Error-Rate Recall | 100.0% |
| Decoy False Alarms | 0/0 (N/A) |
| Median Detection Latency | 75.3s |

## Per-Scenario Results

| Scenario | App | Type | Expected | Detected | Actual cause | Latency (s) | Top suspect | Incident ID |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `nest-latency-regression-orders` | `nest-demo` | `latency_regression` | `True` | `True` | `N/A` | 75.3 | `04c3ae4 (30)` | `22f75902-ce92-4e5b-ae9c-1f44733f3103` |

## Attribution Metrics (Stage 2 Stub)

> **Stub**: Top-1, Top-3, MRR, and baselines (`latest_commit`, `file_overlap_only`, `llm_only`) are prepared as stubs for Stage 2.
