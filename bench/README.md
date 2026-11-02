# OpsIntel-Bench

Student-built fault-injection benchmark (overview §11). Required by the **month-3 gate** together with a ranking baseline.

## Status

Not implemented. Phase 2.

## Design

- 6–8 apps with real test suites (include 2–3 microservice demos).  
- 30–50 commits of history per app.  
- ≥ 150 injected **single-commit** faults.  
- Decoy releases: no fault, multiple suspects, infrastructure-only.  
- Split **by repository** for train vs test.  
- Optional second set: SZZ-mined real bugs, labelled noisy.

## Fault taxonomy (inject at least some of each)

| Class | Examples |
| --- | --- |
| Crash / exception | thrown errors, unhandled promise |
| Null / undefined deref | missing object fields |
| Config / env | wrong port, missing env |
| Dependency bump | breaking semver |
| Latency regression | sleep, N+1 query |
| Memory leak | unbounded cache |
| Migration break | schema mismatch (rollback must **refuse** auto) |
| Silent wrong output | tests should fail if they exist; include a case tests miss |

## Scripts to add

```
bench/
  apps/              vendored or submodule sample apps
  injectors/
  labels.json        incident → commit or "not_code"
  scripts/run_eval.py
```

Report: detection recall/false alarms/latency; attribution top-1/top-3/MRR vs three baselines; decision ECE and abstain; fix-PR pass rate.

Do not train on held-out repos.
