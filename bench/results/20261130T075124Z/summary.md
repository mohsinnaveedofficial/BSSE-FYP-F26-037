# OpsIntel-Bench Run Summary (`20261130T075124Z`)

- **Code Version**: `8715bc3`
- **Dataset Version**: `0.1.0`
- **Scenarios Executed**: `1`

## Detection Metrics

| Metric | Value |
| --- | --- |
| Overall Recall | 100.0% (1/1) |
| Crash Fault Recall | 100.0% |
| Latency / Error-Rate Recall | N/A |
| Decoy False Alarms | 0/0 (N/A) |
| Median Detection Latency | 60.47s |

## Per-Scenario Results

| Scenario | App | Type | Expected | Detected | Latency (s) | Incident ID |
| --- | --- | --- | --- | --- | --- | --- |
| `nest-null-deref-orders` | `nest-demo` | `null_deref` | `True` | `True` | 60.5 | `a8630872-1ad5-42a5-99cf-36b9dcc5a8c2` |

## Attribution Metrics (Stage 2 Stub)

> **Stub**: Top-1, Top-3, MRR, and baselines (`latest_commit`, `file_overlap_only`, `llm_only`) are prepared as stubs for Stage 2.
