# Evaluation plan (OpsIntel-Bench)

From FYP overview §11. Targets are proposals. If a target is missed, report it honestly.

## Dataset

- 6–8 open-source apps with tests, including 2–3 microservice demos.  
- Each: 30–50 commit release history.  
- ≥ 150 **single-commit** injected faults: exceptions, null deref, config/env, dependency bumps, latency, memory leaks, migration breaks, silent wrong-output.  
- Decoys: no-fault releases, multi-suspect, infrastructure-caused (**correct label: not a code change**).  
- Split **by repository** (train on some, test on held-out).  
- Optional noisy SZZ-mined real bug-inducing commits, labelled as noisy.

Live in `bench/` — see [../bench/README.md](../bench/README.md).

## Starting targets

| Area | Target |
| --- | --- |
| Detection | Recall ≥ 90% crashes; ≥ 70% latency/error-rate; ≤ 1 false alarm/service/day on 24h clean soak; median detect ≤ 2 min |
| Attribution | Top-3 ≥ 80%, top-1 ≥ 60% on held-out repos; beat latest-commit and file-overlap by ≥ 10 points (or report failure) |
| Calibration | ECE ≤ 0.10; correct “not code” abstain ≥ 80% |
| Rollback | ≥ 95% success / 100 runs; 0 double rollbacks / 1,000 replayed webhooks; recover from kill mid-rollback; MTTR cut ≥ 50% vs manual |
| Fix PR | ≥ 30% attributable faults get a test-passing PR; **zero** PRs with failing tests |
| Onboarding | ≥ 80% of 10 sample repos green unassisted |
| Privacy | ≥ 95% recall on seeded secrets |

## Gate

Benchmark **and** a ranking baseline by end of **month 3**. Otherwise cut scope.

## Pilot (FYP-2)

One real team (ideally an unrelated Pakistani software house/startup), ≥ 2 live services, ≥ 6 weeks. Signed data-handling letter first.

If live incidents are rare, replay past git + log history.

Measure: incidents captured, share of confirmed suspects, time-to-root-cause vs their history, false alarms, would-you-pay interview.
