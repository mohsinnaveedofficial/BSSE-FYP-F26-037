# OpsIntel-Bench Run Summary (`20261203T110431960035Z`)

- **Code Version**: `324bd8f`
- **Dataset Version**: `0.1.0`
- **Scenarios Executed**: `1`

## Detection Metrics

| Metric | Value |
| --- | --- |
| Overall Recall | 100.0% (1/1) |
| Crash Fault Recall | 100.0% |
| Latency / Error-Rate Recall | N/A |
| Decoy False Alarms | 0/0 (N/A) |
| Median Detection Latency | 75.88s |

## Per-Scenario Results

| Scenario | App | Type | Expected | Detected | Actual cause | Latency (s) | Top suspect | Incident ID |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `nest-multi-suspect-null-deref` | `nest-demo` | `null_deref` | `True` | `True` | `code_change` | 75.9 | `ce48ccf (30)` | `b71aff9a-01e8-4fba-8bd3-effc0fbea692` |

## Attribution Metrics (Stage 2 Stub)

> **Stub**: Top-1, Top-3, MRR, and baselines (`latest_commit`, `file_overlap_only`, `llm_only`) are prepared as stubs for Stage 2.
