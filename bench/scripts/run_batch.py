#!/usr/bin/env python3
"""
OpsIntel-Bench unattended batch runner.

Runs selected scenarios one after another in benchmark mode. Each scenario is a
separate `run_bench.py --scenario` process, so state cannot leak between runs.
Before every attempt the compose stack is torn down with its volumes, so
Postgres (projects, releases, incidents) and Loki/Prometheus start empty.

  python bench/scripts/run_batch.py --dry-run                 # what would run, and how long
  python bench/scripts/run_batch.py --tag smoke               # run a subset
  python bench/scripts/run_batch.py --app fastapi-demo --limit 5
  python bench/scripts/run_batch.py --ids nest-decoy-docs,nest-null-deref-orders
  python bench/scripts/run_batch.py --resume                  # continue after an interruption

A scenario is skipped when a valid result already exists: status completed, the
current dataset version, and the same code identity (commit plus the diff of
backend/, bench/ and infra/, excluding benchmark output). Anything else is run.
Each scenario gets at most two attempts in one invocation.

It does not start Docker when --dry-run is given.
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import statistics
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

BENCH_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BENCH_ROOT))

from scripts.baseline import evaluate_targets  # noqa: E402
from scripts.eval_results import _evaluated_result, summarize_results  # noqa: E402
from scripts.run_bench import COMPOSE_FILE, MANIFEST_PATH, RESULTS_DIR, _git_metadata, scenario_identity  # noqa: E402

MAX_ATTEMPTS = 2  # one attempt plus at most one retry
DEFAULT_SCENARIO_SECONDS = 360.0  # about 5 min run plus image builds, from the saved runs
INDICATIVE_BELOW = 20
BUILD_SERVICES = ["backend"]  # app images are built per scenario from its generated repository
STALE_ERROR_TYPE = "StaleBackendError"


# --------------------------------------------------------------------------- #
# selection and planning (no Docker; unit tested)
# --------------------------------------------------------------------------- #

def select_scenarios(
    scenarios: List[Dict[str, Any]],
    tag: Optional[str] = None,
    app: Optional[str] = None,
    ids: Optional[List[str]] = None,
    limit: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """Filters combine with AND, keep manifest order, and --limit takes the first N."""
    known = {s["id"] for s in scenarios}
    if ids:
        unknown = [i for i in ids if i not in known]
        if unknown:
            raise ValueError(f"unknown scenario id(s): {', '.join(unknown)}")
    picked = []
    for s in scenarios:
        if tag and tag not in s.get("tags", []):
            continue
        if app and s["app"] != app:
            continue
        if ids and s["id"] not in ids:
            continue
        picked.append(s)
    if limit is not None:
        picked = picked[: max(0, limit)]
    return picked


def may_retry(attempts_made: int) -> bool:
    """A failed attempt is retried only while the attempt count is below MAX_ATTEMPTS."""
    return attempts_made < MAX_ATTEMPTS


def _read_json(path: Path) -> Optional[Dict[str, Any]]:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _iter_scenario_results(results_root: Path):
    for result_path in sorted(results_root.glob("*/scenarios/*/result.json")):
        result = _read_json(result_path)
        if result is None or "scenario_id" not in result:
            continue
        scenario_dir = result_path.parent
        yield scenario_dir.parent.parent, scenario_dir, result


def scenario_validity(
    scenario_dir: Path,
    result: Dict[str, Any],
    identity: Dict[str, Any],
    dataset_version: str,
) -> Tuple[bool, str]:
    """(valid, reason). Valid means a completed run at the current code and dataset."""
    meta = _read_json(scenario_dir / "run_metadata.json") or {}
    if meta.get("status") != "completed":
        return False, f"attempt status {meta.get('status', 'missing')}"
    saved = result.get("metadata") or {}
    if not saved:
        return False, "legacy result without code or dataset metadata"
    if saved.get("dataset_version") != dataset_version:
        return False, f"dataset v{saved.get('dataset_version')}, current v{dataset_version}"
    code = saved.get("code_version") or {}
    if code.get("dirty"):
        return False, "saved from uncommitted code"
    if code.get("scenario_identity_sha256") != identity["scenario_identity_sha256"]:
        return False, "saved from different scenario inputs (app, recipe, manifest, detector or runner)"
    return True, "valid"


def find_latest_valid(
    results_root: Path,
    scenario_ids: List[str],
    identities: Dict[str, Dict[str, Any]],
    dataset_version: str,
) -> Tuple[Dict[str, Dict[str, Any]], List[Dict[str, str]]]:
    """Latest valid result per scenario (by completed_at), and why the others were rejected.

    `identities` maps each scenario ID to its scenario_identity() dictionary.
    """
    wanted = set(scenario_ids)
    latest: Dict[str, Dict[str, Any]] = {}
    rejected: List[Dict[str, str]] = []
    for run_dir, scenario_dir, result in _iter_scenario_results(results_root):
        sid = result["scenario_id"]
        if sid not in wanted:
            continue
        ok, reason = scenario_validity(scenario_dir, result, identities[sid], dataset_version)
        if not ok:
            rejected.append({"scenario": sid, "run": run_dir.name, "reason": reason})
            continue
        completed = str(result.get("completed_at") or "")
        current = latest.get(sid)
        if current is None or completed > current["completed_at"]:
            latest[sid] = {
                "run_id": run_dir.name,
                "folder": str(scenario_dir),
                "result": result,
                "completed_at": completed,
            }
    return latest, rejected


def estimate_seconds(
    scenario_ids: List[str],
    results_root: Path,
    default: float = DEFAULT_SCENARIO_SECONDS,
) -> Dict[str, Tuple[float, str]]:
    """Per scenario: (seconds, source). Median of completed past runs, else the default."""
    durations: Dict[str, List[float]] = {}
    for run_dir, scenario_dir, result in _iter_scenario_results(results_root):
        meta = _read_json(scenario_dir / "run_metadata.json") or {}
        if meta.get("status") != "completed":
            continue
        ts = result.get("timestamps") or {}
        try:
            start = datetime.datetime.fromisoformat(ts["scenario_started_at"])
            end = datetime.datetime.fromisoformat(ts["completed_at"])
        except (KeyError, ValueError, TypeError):
            continue
        seconds = (end - start).total_seconds()
        if seconds > 0:
            durations.setdefault(result["scenario_id"], []).append(seconds)
    out: Dict[str, Tuple[float, str]] = {}
    for sid in scenario_ids:
        if durations.get(sid):
            out[sid] = (statistics.median(durations[sid]), f"median of {len(durations[sid])} past run(s)")
        else:
            out[sid] = (default, "default estimate, no past run")
    return out


def plan(
    scenarios: List[Dict[str, Any]],
    latest: Dict[str, Dict[str, Any]],
    previous: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, str]]:
    """One decision per scenario: skip (valid result exists) or run (with the reason)."""
    prev = (previous or {}).get("scenarios", {})
    decisions = []
    for sc in scenarios:
        sid = sc["id"]
        rec = latest.get(sid)
        if rec is not None:
            folder = Path(rec["folder"])
            decisions.append({
                "id": sid,
                "action": "skip",
                "reason": f"valid result in {folder.parent.parent.name}",
            })
            continue
        reason = "no valid result at the current code and dataset"
        last = prev.get(sid, {})
        if last.get("status") == "failed":
            reason = f"last attempt failed ({last.get('last_error') or 'see run folder'}); rerun"
        decisions.append({"id": sid, "action": "run", "reason": reason})
    return decisions


# --------------------------------------------------------------------------- #
# batch state (interruption safe)
# --------------------------------------------------------------------------- #

def load_state(path: Path) -> Optional[Dict[str, Any]]:
    return _read_json(path)


def save_state(path: Path, state: Dict[str, Any]) -> None:
    """Write to a temp file and rename, so an interrupted write cannot corrupt the state."""
    state["updated_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(state, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def new_state(batch_id: str, identity: Dict[str, Any], dataset_version: str, scenario_ids: List[str]) -> Dict[str, Any]:
    return {
        "batch_id": batch_id,
        "started_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "code": {"commit": identity["commit"], "dirty": identity["dirty"],
                 "tracked_diff_sha256": identity["tracked_diff_sha256"]},
        "dataset_version": dataset_version,
        "queue": scenario_ids,
        "scenarios": {sid: {"status": "pending", "attempts": 0, "run_ids": []} for sid in scenario_ids},
        "interrupted": False,
        "finished": False,
    }


# --------------------------------------------------------------------------- #
# report
# --------------------------------------------------------------------------- #

def build_report(
    scenarios: List[Dict[str, Any]],
    latest: Dict[str, Dict[str, Any]],
    manifest: Dict[str, Any],
    identity: Dict[str, Any],
    batch_id: str,
    soak: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    rows = []
    for sc in scenarios:
        rec = latest.get(sc["id"])
        if rec is None:
            rows.append({
                "scenario": sc["id"], "app": sc["app"], "fault_type": sc["fault_type"],
                "expected": _expected(sc), "actual": "-", "passed": False, "latency_s": None,
                "folder": None, "valid": False,
            })
            continue
        r = rec["result"]
        ev = _evaluated_result(r)
        rows.append({
            "scenario": sc["id"], "app": sc["app"], "fault_type": sc["fault_type"],
            "expected": _expected(sc),
            "actual": f"detected={r.get('detected')} action={ev.get('actual_action') or 'none'}",
            "passed": bool(ev.get("passed")),
            "latency_s": r.get("detection_latency_s"),
            "folder": rec["folder"], "valid": True,
        })
    return {
        "batch_id": batch_id,
        "code_commit": identity["commit"],
        "rows": rows,
        "by_app": _slice(rows, "app"),
        "by_fault_type": _slice(rows, "fault_type"),
        "gate": _gate(scenarios, latest, manifest, identity, soak),
        "soak": _soak_line(soak),
    }


def _soak_line(soak: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Single soak summary: alarms per hour of clean traffic, with exposure and raw counts."""
    if not soak:
        return None
    exposure = float(soak.get("exposure_seconds") or 0.0)
    alarms = int(soak.get("false_alarm_count", 0))
    traffic = soak.get("traffic") or {}
    return {
        "alarms": alarms,
        "exposure_seconds": round(exposure, 1),
        "clean_deploys": len(soak.get("clean_deploys") or []),
        "requests_sent": traffic.get("sent"),
        "requests_ok": traffic.get("ok"),
        "alarms_per_hour": round(alarms / (exposure / 3600.0), 4) if exposure > 0 else None,
        "incidents": [i.get("id") for i in (soak.get("false_alarm_incidents") or [])],
    }


def _expected(sc: Dict[str, Any]) -> str:
    return f"detected={sc['expected_detection']} action={sc['expected_action']}"


def _slice(rows: List[Dict[str, Any]], key: str) -> Dict[str, Dict[str, Any]]:
    out: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        out.setdefault(row[key], []).append(row)  # type: ignore[union-attr]
    result = {}
    for name, members in sorted(out.items()):
        n = len(members)
        passed = sum(1 for m in members if m["passed"])
        latencies = [m["latency_s"] for m in members if m["latency_s"] is not None and m["valid"]]
        result[name] = {
            "scenarios": n,
            "valid": sum(1 for m in members if m["valid"]),
            "passed": passed,
            "pass_rate": round(passed / n, 3) if n else None,
            "median_latency_s": round(statistics.median(latencies), 1) if latencies else None,
            "indicative_only": n < INDICATIVE_BELOW,
        }
    return result


def _gate(
    scenarios: List[Dict[str, Any]],
    latest: Dict[str, Dict[str, Any]],
    manifest: Dict[str, Any],
    identity: Dict[str, Any],
    soak: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    results = [latest[sc["id"]]["result"] for sc in scenarios if sc["id"] in latest]
    summary = summarize_results(results, manifest, "latest-valid-per-scenario", identity["commit"], soak=soak)
    return {
        "valid_scenarios": len(results),
        "indicative_only": len(results) < INDICATIVE_BELOW,
        "rows": evaluate_targets(summary),
    }


def format_report(report: Dict[str, Any]) -> str:
    lines = [f"Batch {report['batch_id']} at code {report['code_commit'][:12]}", ""]
    header = f"{'scenario':<38}{'app':<14}{'expected':<36}{'actual':<36}{'pass':<6}{'latency':<10}folder"
    lines += [header, "-" * len(header)]
    for r in report["rows"]:
        lat = f"{r['latency_s']:.1f}s" if r["latency_s"] is not None else "-"
        lines.append(
            f"{r['scenario']:<38}{r['app']:<14}{r['expected']:<36}{r['actual']:<36}"
            f"{('yes' if r['passed'] else 'no') if r['valid'] else 'NO RESULT':<6}{lat:<10}"
            f"{r['folder'] or '-'}"
        )
    for title, key in (("By app", "by_app"), ("By fault type", "by_fault_type")):
        lines += ["", title]
        for name, s in report[key].items():
            tag = "  [indicative only]" if s["indicative_only"] else ""
            lat = f"{s['median_latency_s']}s" if s["median_latency_s"] is not None else "-"
            lines.append(
                f"  {name:<28} scenarios {s['scenarios']:>3}  valid {s['valid']:>3}  "
                f"passed {s['passed']:>3}  pass rate {s['pass_rate']}  median latency {lat}{tag}"
            )
    gate = report["gate"]
    tag = "  [indicative only]" if gate["indicative_only"] else ""
    lines += ["", f"Baseline gate over the latest valid result per scenario ({gate['valid_scenarios']} scenarios){tag}",
              f"{'Metric':<32} {'Actual':<14} {'Target':<18} Status"]
    for name, actual, target, status in gate["rows"]:
        lines.append(f"{name:<32} {actual:<14} {target:<18} {status}")
    soak = report.get("soak")
    if soak:
        lines += ["", (
            f"Clean soak: {soak['alarms']} alarm(s) in {soak['exposure_seconds'] / 3600:.2f} h of clean traffic "
            f"({soak['clean_deploys']} clean deploys; {soak['requests_ok']} of {soak['requests_sent']} requests ok) "
            f"= {soak['alarms_per_hour']} alarms per hour  [one run; indicative]"
        )]
    else:
        lines += ["", "Clean soak: not run or not completed"]
    return "\n".join(lines)


# --------------------------------------------------------------------------- #
# Docker and execution (not exercised by unit tests)
# --------------------------------------------------------------------------- #

def _docker_env() -> Dict[str, str]:
    env = os.environ.copy()
    env.setdefault("COMPOSE_BAKE", "false")
    env.setdefault("DOCKER_BUILDKIT", "0")
    env.setdefault("BENCH_WEBHOOK_SECRET", "opsintel_bench_webhook_secret")
    return env


def _compose(args: List[str], capture: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["docker", "compose", "-f", str(COMPOSE_FILE), *args],
        cwd=str(BENCH_ROOT), env=_docker_env(), capture_output=capture, text=True, check=False,
    )


def teardown() -> None:
    """Stop the stack and delete its volumes: Postgres, Loki and Prometheus start empty next time."""
    res = _compose(["down", "-v", "--remove-orphans"])
    if res.returncode != 0:
        print(f"WARNING: compose teardown returned {res.returncode}: {res.stderr.strip()[-300:]}")


def preflight(skip_build: bool, allow_dirty: bool, identity: Dict[str, Any]) -> str:
    """Check the code is committed, Docker works, and the backend is built. Returns the backend image ID."""
    if identity["dirty"] and not allow_dirty:
        raise SystemExit(
            "refusing to run: backend/, bench/ or infra/ has uncommitted changes. Commit them, "
            "or pass --allow-dirty (those results will never count as valid)."
        )
    version = subprocess.run(["docker", "version", "--format", "{{.Server.Version}}"],
                             capture_output=True, text=True, check=False)
    if version.returncode != 0:
        raise SystemExit("refusing to run: Docker is not reachable (`docker version` failed)")
    if not skip_build:
        print("Pre-building backend image ...")
        built = _compose(["build", *BUILD_SERVICES], capture=False)
        if built.returncode != 0:
            raise SystemExit(f"refusing to run: backend build failed (exit {built.returncode})")
    # Read the tag the stack will run, not `compose images`, which can list an old image left by a stopped container.
    names = [n for n in _compose(["config", "--images"]).stdout.split() if n.endswith("-backend")]
    if len(names) != 1:
        raise SystemExit(f"refusing to run: expected one backend image name, found {names}")
    inspected = subprocess.run(["docker", "image", "inspect", "-f", "{{.Id}}", names[0]],
                               capture_output=True, text=True, check=False)
    image_id = inspected.stdout.strip()
    if not image_id:
        raise SystemExit("refusing to run: could not read the backend image ID")
    print(f"Backend image: {image_id}")
    return image_id


def run_attempt(sid: str, run_id: str, seed: int, backend_image: str, log_path: Path) -> int:
    cmd = [sys.executable, str(BENCH_ROOT / "scripts" / "run_bench.py"), "--scenario", sid,
           "--benchmark-mode", "--run-id", run_id, "--seed", str(seed)]
    env = _docker_env()
    env["BENCH_EXPECT_BACKEND_IMAGE"] = backend_image
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("a", encoding="utf-8") as log:
        proc = subprocess.Popen(cmd, cwd=str(BENCH_ROOT.parent), env=env,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                                errors="replace")
        assert proc.stdout is not None
        for line in proc.stdout:
            sys.stdout.write(line)
            log.write(line)
        return proc.wait()


def attempt_succeeded(run_dir: Path, sid: str) -> bool:
    scenario_dir = run_dir / "scenarios" / sid
    meta = _read_json(scenario_dir / "run_metadata.json") or {}
    return (scenario_dir / "result.json").exists() and meta.get("status") == "completed"


def stale_error(run_dir: Path, sid: str) -> bool:
    for path in (run_dir / "scenarios" / sid / "failure.json", run_dir / "failure.json"):
        failure = _read_json(path) or {}
        if (failure.get("error") or {}).get("type") == STALE_ERROR_TYPE:
            return True
    return False


# --------------------------------------------------------------------------- #
# main
# --------------------------------------------------------------------------- #

SOAK_MINUTES_DEFAULT = 30.0


def run_soak(batch_id: str, minutes: float, backend_image: str, log_path: Path) -> Dict[str, Any]:
    """Clean-traffic soak after the scenarios: ordinary clean deploys, no fault.

    Runs in its own process with the stack torn down before and after, so it
    starts from empty volumes like every scenario. Returns the state record.
    """
    run_id = f"{batch_id}-soak"
    cmd = [sys.executable, str(BENCH_ROOT / "scripts" / "run_bench.py"), "--soak",
           "--soak-seconds", str(int(round(minutes * 60))), "--benchmark-mode",
           "--run-id", run_id, "--seed", "101"]
    log_path.parent.mkdir(parents=True, exist_ok=True)
    teardown()
    with open(log_path, "a", encoding="utf-8") as fh:
        fh.write(f"\n=== soak {run_id}: {minutes:g} min ===\n")
        fh.flush()
        env = {**os.environ, "BENCH_EXPECT_BACKEND_IMAGE": backend_image}
        rc = subprocess.run(cmd, cwd=str(BENCH_ROOT.parent), env=env, stdout=fh,
                            stderr=subprocess.STDOUT, check=False).returncode
    teardown()
    run_dir = RESULTS_DIR / run_id
    meta = _read_json(run_dir / "soak" / "run_metadata.json") or {}
    if rc == 0 and meta.get("status") == "completed" and (run_dir / "soak_result.json").exists():
        return {"status": "completed", "run_id": run_id, "minutes": minutes}
    error = (_read_json(run_dir / "failure.json") or {}).get("error", {}).get("message") or f"soak exit code {rc}"
    return {"status": "failed", "run_id": run_id, "minutes": minutes, "last_error": error}


def load_soak_result(state_soak: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not state_soak or state_soak.get("status") != "completed":
        return None
    return _read_json(RESULTS_DIR / state_soak["run_id"] / "soak_result.json")


def main(argv: Optional[List[str]] = None, results_root: Path = RESULTS_DIR) -> int:
    parser = argparse.ArgumentParser(description="Run benchmark scenarios unattended, one after another")
    parser.add_argument("--tag", help="only scenarios with this tag")
    parser.add_argument("--app", choices=("nest-demo", "fastapi-demo"), help="only this app")
    parser.add_argument("--ids", help="comma-separated scenario IDs")
    parser.add_argument("--limit", type=int, help="run at most N scenarios (after the other filters)")
    parser.add_argument("--resume", action="store_true", help="continue the batch recorded in batch_state.json")
    parser.add_argument("--dry-run", action="store_true", help="print what would run and the estimate; start nothing")
    parser.add_argument("--skip-build", action="store_true", help="do not rebuild the backend before the batch")
    parser.add_argument("--allow-dirty", action="store_true", help="run with uncommitted code (results not valid)")
    parser.add_argument("--seed", type=int, default=101)
    parser.add_argument("--soak-minutes", type=float, default=SOAK_MINUTES_DEFAULT,
                        help="clean-traffic soak after the scenarios (default: 30)")
    parser.add_argument("--no-soak", action="store_true", help="skip the clean-traffic soak")
    args = parser.parse_args(argv)

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    dataset_version = manifest.get("dataset_version", "unknown")
    ids = [s.strip() for s in args.ids.split(",")] if args.ids else None
    try:
        scenarios = select_scenarios(manifest["scenarios"], args.tag, args.app, ids, args.limit)
    except ValueError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    if not scenarios:
        print("No scenarios match the selection.", file=sys.stderr)
        return 2
    scenario_ids = [s["id"] for s in scenarios]

    state_path = results_root / "batch_state.json"
    previous = load_state(state_path) if args.resume else None
    identity = _git_metadata()
    identities = {sc["id"]: scenario_identity(sc) for sc in scenarios}
    any_dirty = any(v["dirty"] for v in identities.values())
    latest, rejected = find_latest_valid(results_root, scenario_ids, identities, dataset_version)
    decisions = plan(scenarios, latest, previous)
    estimates = estimate_seconds(scenario_ids, results_root)
    to_run = [d for d in decisions if d["action"] == "run"]
    total = sum(estimates[d["id"]][0] for d in to_run)
    unknown_estimates = sum(1 for d in to_run if estimates[d["id"]][1].startswith("default"))

    print(f"Selection: {len(scenarios)} scenario(s); commit {identity['commit'][:12]}"
          f"{' (uncommitted scenario inputs)' if any_dirty else ''}; dataset v{dataset_version}")
    print(f"To run: {len(to_run)}; already valid (skipped): {len(decisions) - len(to_run)}")
    print(f"Estimated time: {total / 3600:.1f} h ({total / 60:.0f} min) for {len(to_run)} scenario(s)"
          f" plus backend build; {unknown_estimates} use the default of {DEFAULT_SCENARIO_SECONDS / 60:.0f} min per scenario")
    print()
    print(f"{'scenario':<38}{'action':<8}{'estimate':<10}reason")
    for d in decisions:
        est = f"{estimates[d['id']][0] / 60:.1f} min" if d["action"] == "run" else "-"
        print(f"{d['id']:<38}{d['action']:<8}{est:<10}{d['reason']}")
    if rejected:
        print(f"\n{len(rejected)} saved attempt(s) not valid for this code and dataset (examples):")
        for r in rejected[:5]:
            print(f"  {r['scenario']} in {r['run']}: {r['reason']}")
    if args.dry_run:
        print("\nDry run: nothing started.")
        return 0
    if not to_run:
        print("\nNothing to run.")
    else:
        print("\nRunning. Interrupt with Ctrl-C; continue later with --resume.")

    batch_id = (previous or {}).get("batch_id") if args.resume and previous else None
    batch_id = batch_id or datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    if args.resume and previous and previous.get("dataset_version") != dataset_version:
        print("WARNING: the batch state was made for another dataset version; starting a new state.")
        previous = None
    state = (previous if previous else new_state(batch_id, identity, dataset_version, scenario_ids))
    state["queue"] = scenario_ids
    for sid in scenario_ids:
        state["scenarios"].setdefault(sid, {"status": "pending", "attempts": 0, "run_ids": []})
    state["interrupted"] = False
    state["finished"] = False
    save_state(state_path, state)

    batch_dir = results_root / f"batch_{batch_id}"
    log_path = batch_dir / "batch.log"
    exit_code = 0
    try:
        backend_image = preflight(args.skip_build, args.allow_dirty, {"dirty": any_dirty})
        for d in decisions:
            sid = d["id"]
            if d["action"] == "skip":
                continue
            entry = state["scenarios"][sid]
            for attempt in range(1, MAX_ATTEMPTS + 1):
                if attempt > 1 and not may_retry(attempt - 1):
                    break
                run_id = f"{batch_id}-{sid}-a{attempt}"
                entry.update(status="running", attempts=entry.get("attempts", 0) + 1)
                entry.setdefault("run_ids", []).append(run_id)
                save_state(state_path, state)
                print(f"\n=== [{sid}] attempt {attempt}/{MAX_ATTEMPTS} (run {run_id}) ===")
                teardown()  # start from an empty stack, whatever the previous attempt left
                rc = run_attempt(sid, run_id, args.seed, backend_image, log_path)
                run_dir = results_root / run_id
                teardown()
                if attempt_succeeded(run_dir, sid):
                    entry.update(status="completed", last_error=None, finished_at=datetime.datetime.now(datetime.timezone.utc).isoformat())
                    save_state(state_path, state)
                    print(f"[{sid}] completed")
                    break
                failure = _read_json(run_dir / "scenarios" / sid / "failure.json") or _read_json(run_dir / "failure.json") or {}
                error = (failure.get("error") or {}).get("message") or f"run_bench exit code {rc}"
                entry.update(status="failed", last_error=error)
                save_state(state_path, state)
                print(f"[{sid}] attempt {attempt} failed: {error}")
                if stale_error(run_dir, sid):
                    raise SystemExit(f"stopping the batch: {error}")
        state["finished"] = True
    except KeyboardInterrupt:
        state["interrupted"] = True
        save_state(state_path, state)
        print("\nInterrupted. Stack torn down; continue with --resume.")
        teardown()
        return 130
    finally:
        save_state(state_path, state)

    soak_state = state.get("soak")
    if not args.no_soak and not (soak_state and soak_state.get("status") == "completed"):
        print(f"\n=== clean-traffic soak: {args.soak_minutes:g} min ===")
        soak_state = run_soak(batch_id, args.soak_minutes, backend_image, batch_dir / "soak.log")
        state["soak"] = soak_state
        save_state(state_path, state)
        print(f"soak {soak_state['status']}: {soak_state.get('run_id')}")
    soak_result = load_soak_result(soak_state)
    report = build_report(scenarios, find_latest_valid(results_root, scenario_ids, identities, dataset_version)[0],
                          manifest, identity, batch_id, soak=soak_result)
    text = format_report(report)
    print("\n" + text)
    batch_dir.mkdir(parents=True, exist_ok=True)
    (batch_dir / "summary.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    (batch_dir / "summary.txt").write_text(text + "\n", encoding="utf-8")
    missing = [r["scenario"] for r in report["rows"] if not r["valid"]]
    if missing:
        exit_code = 1
        print(f"\n{len(missing)} scenario(s) without a valid result: {', '.join(missing)}")
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
