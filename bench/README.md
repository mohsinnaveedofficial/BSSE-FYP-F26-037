# OpsIntel-Bench (Stage 1)

Reproducible fault-injection benchmark for evaluating OpsIntel's incident detection (Stage 1) and commit attribution (Stage 2 stub).

## Directory Layout

```text
bench/
  demo-apps/
    nest-demo/             # NestJS demo app (train split) + Jest tests
    fastapi-demo/          # FastAPI demo app (test split) + pytest tests
  injectors/
    recipes.json           # Declarative parameterized fault recipes
    inject_fault.py        # Single-commit fault & multi-suspect injector
  infra/
    backend.Dockerfile     # OpsIntel backend image for isolated bench stack
    prometheus.bench.yml   # Fast 5s scrape config for nest-demo & fastapi-demo
  scripts/
    generate_history.py    # Deterministic 35-commit git history generator
    validate_manifest.py   # Manifest schema & semantic validator
    traffic_gen.py         # Seeded synthetic traffic generator
    run_bench.py           # End-to-end Docker + webhook + telemetry runner
    eval_results.py        # Detection metrics + Stage 2 attribution stubs
    baseline.py            # Pass/Fail check against starting targets
  tests/
    test_bench.py          # Unit tests for manifest, history, injector, eval
  docker-compose.bench.yml # Isolated Postgres, Redis, Loki, Promtail, Prometheus, Backend, Apps
  manifest.schema.json     # JSON Schema for manifest.json
  manifest.json            # 32 benchmark scenarios (21 faults, 5 decoys, 3 multi-suspect, 3 infra)
```

## Dataset Format (`manifest.json`)

- **Repository-level train/test split**: `nest-demo` is `train`; `fastapi-demo` is `test`. Every scenario inherits its `split` from its `app`.
- **Scenario fields**:
  - `id`, `app`, `split`, `base_commit`
  - `fault_type`: `unhandled_exception`, `null_deref`, `config_env_error`, `bad_dependency_bump`, `latency_regression`, `memory_leak`, `migration_break`, `silent_wrong_output`, `none` (decoy), `infrastructure`
  - `scenario_type`: `plain_fault`, `decoy`, `multi_suspect`, `infrastructure`
  - `culprit_commit_sha` (populated on injection, or `null` for decoys/infra)
  - `files_changed`, `lines_changed`
  - `expected_detection` (`true`/`false`), `expected_action` (`code_change`, `not_code_change`, `none`)
  - `difficulty` (`easy`, `medium`, `hard`), `tags`, `notes`

Validate the manifest anytime with:

```bash
python bench/scripts/validate_manifest.py
```

## Adding a New Fault Recipe

1. Add an entry to `bench/injectors/recipes.json` with `app`, `fault_type`, `commit_message`, `defaults`, and `patches` (`file`, `op`: `replace`/`insert_after`/`append`, `target`, `replacement`).
2. Add a corresponding scenario entry to `bench/manifest.json`.
3. Verify with:

```bash
python bench/scripts/validate_manifest.py
python -m unittest bench/tests/test_bench.py
```

## Running Scenarios

Benchmark mode shrinks the backend's detection windows (`INCIDENT_INITIAL_DELAY_MS=25000`, `INCIDENT_INITIAL_WINDOW_MINUTES=1`, `DETECTOR_COOLDOWN_MINUTES=0`) so each scenario completes in ~2 minutes.

```bash
# Run a single scenario
python bench/scripts/run_bench.py --scenario nest-null-deref-orders

# Run a subset by tag (e.g. smoke)
python bench/scripts/run_bench.py --tag smoke

# Run all 32 scenarios
python bench/scripts/run_bench.py --all
```

## Reading Results & Baseline Gate

Each run writes `bench/results/<run_id>/`:
- `summary.json` and `summary.md` (tagged with `code_version` and `dataset_version`)
- `scenarios/<scenario_id>/result.json`
- `scenarios/<scenario_id>/loki_snapshot.json` and `prometheus_snapshot.json` (raw telemetry for offline training)

Check a run against the starting targets:

```bash
python bench/scripts/baseline.py --summary bench/results/<run_id>/summary.json
```

Starting targets:
- Crash fault recall >= 90%
- Latency / error-rate fault recall >= 70%
- False alarms <= 1 per service per day
- Median detection latency <= 2 minutes (120s)
