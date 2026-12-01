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
python -m pip install -r bench/requirements.txt
python bench/scripts/validate_manifest.py
```

The validator applies `manifest.schema.json` as JSON Schema Draft 2020-12, then
performs the additional repository-split, recipe, and dataset-count checks.

## Adding a New Fault Recipe

1. Add an entry to `bench/injectors/recipes.json` with `app`, `fault_type`, `commit_message`, `defaults`, and `patches` (`file`, `op`: `replace`/`insert_after`/`append`, `target`, `replacement`).
2. Add a corresponding scenario entry to `bench/manifest.json`.
3. Verify with:

```bash
python bench/scripts/validate_manifest.py
python -m unittest bench/tests/test_bench.py
```

## Running Scenarios

The default is **normal detection timing**: 3-minute fast and 15-minute slow
windows, with matching check delays. Select `--benchmark-mode` explicitly to
use 1-minute and 2-minute windows; the corresponding checks run after 75 and
135 seconds (including the 15-second telemetry ingestion allowance). Benchmark
mode defaults to 60 seconds of baseline traffic, 60 seconds after deployment,
and up to 155 seconds of check polling. It also uses 5-second detector query
steps (normal mode uses 30 seconds), so a 1-minute latency window can satisfy
the default six-sample minimum. This is a shortened test mode, not the default
behavior.

Install the runner's Python dependency before validating or running:

```bash
python -m pip install -r bench/requirements.txt
```

Examples:

```bash
# Run one scenario with normal 3m/15m detection timing
python bench/scripts/run_bench.py --scenario nest-null-deref-orders

# Run a subset by tag using shortened benchmark timing
python bench/scripts/run_bench.py --tag smoke --benchmark-mode

# Run all 32 scenarios (explicitly opt in)
python bench/scripts/run_bench.py --all --benchmark-mode

# Keep services running, for example when using an existing benchmark stack
python bench/scripts/run_bench.py --scenario nest-decoy-docs --benchmark-mode --keep-up
```

Each run gets a unique directory and immediately writes `run_metadata.json`
(code commit/dirty state and diff hash, dataset version and manifest hash,
scenario IDs, timestamps, mode, check windows/delays, and seed). Each scenario
records baseline and post-deploy seeds, traffic/deploy/check timestamps,
release SHA correlation, and results. `runner.log` captures console and
Compose output. Failures and Ctrl-C/SIGTERM aborts write structured records
with the error, traceback, and recent log output. Existing empty result
folders are marked `preexisting_empty_unexplained`; the runner does not infer
why they were empty.

The clean baseline deployment is left `in_progress`, so it does not schedule
its own release checks. Incident polling only accepts an incident whose
associated release SHA matches the scenario's deployed SHA. This prevents a
baseline/older release incident from being reported as a fast detection of the
fault release.

#### Historical detection-latency variation

The two saved `nest-null-deref-orders` results report 60.47 seconds and 14.27
seconds. The earlier runner scheduled target-release checks no sooner than 25
seconds after deployment, so 14.27 seconds cannot be the target release's own
scheduled check. The runner also marked the clean baseline release successful
(scheduling its own checks) and accepted the first project incident without
checking its release SHA; this allowed an incident from another release to be
measured against the fault deploy. The 60.47-second result is consistent with
the configured 60-second long-check delay. Existing artifacts do not contain
the release SHA for the 14.27-second incident, so they cannot identify the
specific earlier check or prove the precise 60.47-second check that fired.
The runner now avoids checks on the clean baseline and requires a matching
release SHA; this addresses the evidenced attribution/scheduling cause rather
than changing the scrape interval.

The bounded latency-regression run did not alert. Its snapshot shows p95 moving
from approximately 5ms before deploy to approximately 1.8-2.4s afterward, but
the 1-minute fast window with the normal 30-second query step supplied at most
two latency samples; the detector requires at least six samples in both
windows. Benchmark mode now configures a 5-second query step for future
short-window runs. The latency scenario was not rerun after this adjustment.

### Clean soak (not run as part of scenario execution)

The runner also supports a configurable clean-traffic soak which enables
one-minute monitoring, sends no fault, and counts incidents detected after
clean traffic starts:

```bash
python bench/scripts/run_bench.py --soak --soak-seconds 900 --benchmark-mode --keep-up
```

The default clean period is 900 seconds (15 minutes). In benchmark mode, the
minimum runtime is the selected clean period plus up to 155 seconds for checks,
then stack/app startup and telemetry snapshot time (typically about 18 minutes
for the default). Normal mode waits up to 930 seconds for the 15-minute slow
check, so the same soak takes at least about 30 minutes plus startup. The
command writes a `soak_result.json` with the false-alarm count; this command
has not been run as part of the bounded scenario pass.

## Reading Results & Baseline Gate

Each run writes `bench/results/<run_id>/`:
- `run_metadata.json`, `runner.log`, and (for scenario runs) `summary.json` and `summary.md`
- `scenarios/<scenario_id>/result.json`
- `scenarios/<scenario_id>/loki_snapshot.json` and `prometheus_snapshot.json` (raw telemetry for offline training)
- `failure.json` or per-scenario `failure.json` if execution fails or is aborted

Check a run against the starting targets:

```bash
python bench/scripts/baseline.py --summary bench/results/<run_id>/summary.json
```

Starting targets:
- Crash fault recall >= 90%
- Latency / error-rate fault recall >= 70%
- False alarms <= 1 per service per day
- Median detection latency <= 2 minutes (120s)
- False alarms per service per day is **N/A** until at least one decoy has real result data; it is not reported as zero when no decoy was run.
