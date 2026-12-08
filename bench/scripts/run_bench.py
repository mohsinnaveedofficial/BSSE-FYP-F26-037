#!/usr/bin/env python3
"""
OpsIntel-Bench Scenario Runner.

Brings up the isolated benchmark stack (Postgres, Redis, Loki, Promtail,
Prometheus, OpsIntel backend, and target app), replays release history via
signed GitHub webhooks, drives seeded synthetic traffic, waits for OpsIntel's
detector, collects incident & suspect results via the backend read API, and
saves raw Loki + Prometheus telemetry snapshots for offline reuse.
"""

from __future__ import annotations

import argparse
import datetime
import hashlib
import hmac
import json
import os
import re
import signal
import subprocess
import sys
import traceback
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

BENCH_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = BENCH_ROOT.parent
COMPOSE_FILE = BENCH_ROOT / "docker-compose.bench.yml"
MANIFEST_PATH = BENCH_ROOT / "manifest.json"
RESULTS_DIR = BENCH_ROOT / "results"

sys.path.insert(0, str(BENCH_ROOT))
from scripts.generate_history import generate_app_history  # noqa: E402
from scripts.traffic_gen import run_traffic  # noqa: E402
from injectors.inject_fault import inject_fault  # noqa: E402

BACKEND_URL = os.getenv("BENCH_BACKEND_URL", "http://localhost:3010")
LOKI_URL = os.getenv("BENCH_LOKI_URL", "http://localhost:3100")
PROMETHEUS_URL = os.getenv("BENCH_PROMETHEUS_URL", "http://localhost:9090")
WEBHOOK_SECRET = os.getenv("BENCH_WEBHOOK_SECRET", "opsintel_bench_webhook_secret")
COMPOSE_ENV: Dict[str, str] = {}
# Image ID of the backend container this run uses; recorded in every result.
BACKEND_IMAGE_ID: Optional[str] = None
ACTIVE_LOG_PATH: Optional[Path] = None


class StaleBackendError(RuntimeError):
    """The running backend is not the image the batch built. Not retried; the batch stops."""


def _log(message: str) -> None:
    if ACTIVE_LOG_PATH is not None:
        with ACTIVE_LOG_PATH.open("a", encoding="utf-8") as log_file:
            log_file.write(message.rstrip() + "\n")


class _Tee:
    def __init__(self, stream: Any, log_path: Path):
        self.stream = stream
        self.log_path = log_path

    def write(self, text: str) -> int:
        written = self.stream.write(text)
        if text:
            with self.log_path.open("a", encoding="utf-8") as log_file:
                log_file.write(text)
        return written

    def flush(self) -> None:
        self.stream.flush()

    def isatty(self) -> bool:
        return self.stream.isatty()


# Paths that define the code under test. Benchmark output and work copies are
# excluded, so writing results does not make the code look dirty.
CODE_PATHSPEC = [
    ".",
    ":(exclude)bench/results",
    ":(exclude)bench/.work",
]


def _git_metadata() -> Dict[str, Any]:
    def git(*args: str) -> str:
        result = subprocess.run(
            ["git", *args],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            check=False,
        )
        return result.stdout.strip() if result.returncode == 0 else "unknown"

    diff = subprocess.run(
        ["git", "diff", "--binary", "HEAD", "--", *CODE_PATHSPEC],
        cwd=str(REPO_ROOT),
        capture_output=True,
        check=False,
    )
    status = git("status", "--porcelain", "--", *CODE_PATHSPEC)
    return {
        "commit": git("rev-parse", "HEAD"),
        "dirty": bool(status),
        "tracked_diff_sha256": hashlib.sha256(diff.stdout).hexdigest(),
    }


# Inputs that affect one scenario's saved result. A change elsewhere in the repo
# (another recipe, docs, other apps) leaves the scenario's saved results valid.
IDENTITY_DETECTOR_DIRS = ["backend/src/incidents"]
IDENTITY_RUNNER_PATHS = [
    "bench/scripts/run_bench.py",
    "bench/scripts/traffic_gen.py",
    "bench/scripts/generate_history.py",
    "bench/injectors/inject_fault.py",
    "bench/injectors/commit_messages.py",
    "bench/docker-compose.bench.yml",
    "bench/infra",
]


def _tracked_files(paths: List[str]) -> List[str]:
    out = subprocess.run(
        ["git", "ls-files", "--", *paths],
        cwd=str(REPO_ROOT), capture_output=True, text=True, check=True,
    ).stdout
    return sorted(line for line in out.splitlines() if line)


def scenario_identity(scenario: Dict[str, Any]) -> Dict[str, Any]:
    """Code and data identity for one scenario.

    Covers the scenario's manifest entry, its recipe, its app source, the
    detector code and the runner code. `dirty` is true when any of those inputs
    has uncommitted changes.
    """
    recipes = json.loads((REPO_ROOT / "bench" / "injectors" / "recipes.json").read_text(encoding="utf-8"))["recipes"]
    recipe_id = scenario.get("recipe_id")
    recipe = recipes.get(recipe_id) if recipe_id else None
    app_paths = [f"bench/demo-apps/{scenario['app']}"]
    tracked = _tracked_files([*app_paths, *IDENTITY_DETECTOR_DIRS, *IDENTITY_RUNNER_PATHS])

    digest = hashlib.sha256()
    digest.update(b"manifest\0" + json.dumps(scenario, sort_keys=True).encode("utf-8") + b"\0")
    digest.update(b"recipe\0" + json.dumps(recipe, sort_keys=True).encode("utf-8") + b"\0")
    for rel in tracked:
        digest.update(rel.encode("utf-8") + b"\0")
        digest.update(hashlib.sha256((REPO_ROOT / rel).read_bytes()).digest())

    scope = ["bench/manifest.json", "bench/injectors/recipes.json", *app_paths,
             *IDENTITY_DETECTOR_DIRS, *IDENTITY_RUNNER_PATHS]
    status = subprocess.run(
        ["git", "status", "--porcelain", "--", *scope],
        cwd=str(REPO_ROOT), capture_output=True, text=True, check=False,
    ).stdout.strip()
    head = subprocess.run(
        ["git", "rev-parse", "HEAD"], cwd=str(REPO_ROOT), capture_output=True, text=True, check=False,
    ).stdout.strip() or "unknown"
    return {
        "commit": head,
        "dirty": bool(status),
        "scenario_identity_sha256": digest.hexdigest(),
        "scope_files": tracked,
    }


def _write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def _mark_empty_result_folders() -> None:
    if not RESULTS_DIR.exists():
        return
    for folder in RESULTS_DIR.iterdir():
        if not folder.is_dir():
            continue
        if any(path.is_file() for path in folder.rglob("*")):
            continue
        marker = folder / "run_metadata.json"
        if not marker.exists():
            _write_json(marker, {
                "status": "preexisting_empty_unexplained",
                "note": "This result directory was already empty when the bounded runner setup began; its cause is unknown.",
            })


def _write_failure(path: Path, error: BaseException, status: str) -> None:
    log_tail = ""
    if ACTIVE_LOG_PATH is not None and ACTIVE_LOG_PATH.exists():
        log_tail = "\n".join(ACTIVE_LOG_PATH.read_text(encoding="utf-8", errors="replace").splitlines()[-200:])
    _write_json(path, {
        "status": status,
        "error": {"type": type(error).__name__, "message": str(error)},
        "traceback": "".join(traceback.format_exception(type(error), error, error.__traceback__)),
        "log_path": str(ACTIVE_LOG_PATH) if ACTIVE_LOG_PATH else None,
        "log_tail": log_tail,
        "recorded_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    })


def _incident_for_release(items: List[Dict[str, Any]], release_sha: str) -> Optional[Dict[str, Any]]:
    return next(
        (
            incident for incident in items
            if (incident.get("release") or {}).get("sha") == release_sha
        ),
        None,
    )


def _fetch_incident_checks(
    project_id: str,
    token: str,
    deployment_id: int,
) -> List[Dict[str, Any]]:
    query = urllib.parse.urlencode({
        "perPage": 100,
        "githubDeploymentId": str(deployment_id),
    })
    status, rows = _http_json(
        "GET",
        f"{BACKEND_URL}/projects/{project_id}/detection-checks?{query}",
        headers={"Cookie": f"access_token={token}"},
    )
    if status != 200 or not isinstance(rows, list):
        raise RuntimeError(
            f"Unable to export IncidentCheck rows for deployment {deployment_id}: HTTP {status}"
        )
    return rows


def _detector_compose_env(benchmark_mode: bool, soak: bool) -> Dict[str, str]:
    compose_env = {
        "BENCH_INITIAL_DELAY_MS": str(75_000 if benchmark_mode else 195_000),
        "BENCH_LONG_DELAY_MS": str(135_000 if benchmark_mode else 915_000),
        "BENCH_INITIAL_WINDOW_MINUTES": "1" if benchmark_mode else "3",
        "BENCH_LONG_WINDOW_MINUTES": "2" if benchmark_mode else "15",
        "BENCH_COOLDOWN_MINUTES": "0",
        "BENCH_MONITOR_ENABLED": "true" if soak else "false",
        "BENCH_MONITOR_INTERVAL_MINUTES": "1",
    }
    if benchmark_mode:
        compose_env["DETECTOR_CONFIG_JSON"] = json.dumps({"windows": {"stepSeconds": 5}})
    return compose_env


def _incidents_after(items: List[Dict[str, Any]], started_at: datetime.datetime) -> List[Dict[str, Any]]:
    matches = []
    for incident in items:
        detected_at = incident.get("detectedAt")
        if not detected_at:
            continue
        detected_dt = datetime.datetime.fromisoformat(detected_at.replace("Z", "+00:00"))
        if detected_dt >= started_at:
            matches.append(incident)
    return matches


def _compose(args: List[str], env: Dict[str, str] | None = None, check: bool = True) -> subprocess.CompletedProcess:
    merged = os.environ.copy()
    merged["BENCH_WEBHOOK_SECRET"] = WEBHOOK_SECRET
    merged.setdefault("COMPOSE_BAKE", "false")
    merged.setdefault("DOCKER_BUILDKIT", "0")
    merged.update(COMPOSE_ENV)
    if env:
        merged.update(env)
    command = ["docker", "compose", "-f", str(COMPOSE_FILE), *args]
    result = subprocess.run(
        command,
        cwd=str(BENCH_ROOT),
        env=merged,
        capture_output=True,
        text=True,
        check=False,
    )
    _log(f"$ {' '.join(command)}\n{result.stdout}\n{result.stderr}")
    if check and result.returncode:
        raise subprocess.CalledProcessError(
            result.returncode,
            command,
            output=result.stdout,
            stderr=result.stderr,
        )
    return result


def _http_json(
    method: str,
    url: str,
    body: Any = None,
    headers: Dict[str, str] | None = None,
    timeout: float = 10.0,
) -> tuple[int, Any]:
    hdrs = {"Accept": "application/json"}
    data = None
    if body is not None:
        raw = json.dumps(body).encode("utf-8") if not isinstance(body, (bytes, bytearray)) else body
        data = raw
        hdrs["Content-Type"] = "application/json"
    if headers:
        hdrs.update(headers)

    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            text = resp.read().decode("utf-8", errors="replace")
            return resp.status, json.loads(text) if text else None
    except urllib.error.HTTPError as exc:
        text = exc.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(text) if text else None
        except Exception:
            parsed = text
        return exc.code, parsed


def _wait_http(url: str, timeout_s: float = 90.0) -> None:
    deadline = time.monotonic() + timeout_s
    last_err = None
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=3.0) as resp:
                if resp.status < 500:
                    return
        except Exception as exc:
            last_err = exc
        time.sleep(2.0)
    raise RuntimeError(f"Timed out waiting for {url}: {last_err}")


def _verify_backend_image() -> str:
    """Return the image ID of the running backend container.

    If BENCH_EXPECT_BACKEND_IMAGE is set (the batch sets it after building the
    backend), refuse to continue when the container runs any other image: that
    container would be testing older code.
    """
    cid = _compose(["ps", "-q", "backend"]).stdout.strip()
    if not cid:
        raise RuntimeError("backend container is not running")
    inspected = subprocess.run(
        ["docker", "inspect", "-f", "{{.Image}}", cid],
        capture_output=True, text=True, check=True,
    )
    image_id = inspected.stdout.strip()
    expected = os.getenv("BENCH_EXPECT_BACKEND_IMAGE", "").strip()
    if expected and not image_id.startswith(expected):
        raise StaleBackendError(
            f"backend container runs image {image_id[:19]}, but the batch built {expected}; refusing to test stale code"
        )
    return image_id


def _wait_for_flowing(app_url: str, timeout_s: float = 60.0) -> datetime.datetime:
    """Return once the app answers three health probes in a row (traffic can flow)."""
    deadline = time.monotonic() + timeout_s
    streak = 0
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"{app_url}/health", timeout=3.0) as resp:
                streak = streak + 1 if resp.status == 200 else 0
        except Exception:
            streak = 0
        if streak >= 3:
            return datetime.datetime.now(datetime.timezone.utc)
        time.sleep(1.0)
    raise RuntimeError(f"app at {app_url} did not answer three health probes within {timeout_s:.0f}s")


PRE_DEPLOY_MIN_REQUESTS = 100  # successful baseline requests needed before the fault deploy
SOAK_DEPLOY_EVERY_S = 300.0  # clean redeploy interval during the clean-traffic soak


def _check_pre_deploy_traffic(
    stats: Dict[str, Any],
    started: datetime.datetime,
    ended: datetime.datetime,
    window_s: float,
) -> Dict[str, Any]:
    """Refuse to deploy the fault unless baseline traffic filled the pre-deploy window.

    The detector compares post-deploy traffic with the window just before the
    deploy. When that window holds almost no requests, its rates are meaningless.
    """
    deploy_at = datetime.datetime.now(datetime.timezone.utc)
    window_start = deploy_at - datetime.timedelta(seconds=window_s)
    overlap_s = max(0.0, (min(ended, deploy_at) - max(started, window_start)).total_seconds())
    ok_requests = int(stats.get("ok", 0))
    record = {
        "window_s": window_s,
        "checked_at": deploy_at.isoformat(),
        "baseline_ok_requests": ok_requests,
        "baseline_traffic_overlap_s": round(overlap_s, 1),
        "min_ok_requests": PRE_DEPLOY_MIN_REQUESTS,
    }
    if ok_requests < PRE_DEPLOY_MIN_REQUESTS or overlap_s < 0.4 * window_s:
        raise RuntimeError(
            f"pre-deploy window too quiet: {ok_requests} baseline requests succeeded and "
            f"{overlap_s:.0f}s of baseline traffic fell in the last {window_s:.0f}s; refusing to deploy the fault"
        )
    return record


def _require_traffic(stats: Dict[str, Any], label: str) -> None:
    """A window with requests sent but none answered is a failed run, not a result."""
    if int(stats.get("sent", 0)) > 0 and int(stats.get("ok", 0)) == 0:
        raise RuntimeError(f"{label} traffic not flowing: 0 of {stats['sent']} requests answered")


def _psql(sql: str) -> str:
    res = _compose(["exec", "-T", "postgres", "psql", "-U", "postgres", "-d", "opsintel", "-t", "-A", "-c", sql])
    return res.stdout.strip()


def _ensure_bench_auth_and_projects(manifest: Dict[str, Any]) -> tuple[str, Dict[str, str]]:
    email = "bench@opsintel.local"
    password = "BenchPassword123!"
    _http_json("POST", f"{BACKEND_URL}/auth/register", {
        "email": email,
        "password": password,
        "name": "OpsIntel Bench",
    })
    _psql(f"UPDATE \"user\" SET \"isEmailVerified\" = true WHERE email = '{email}';")
    # The backend returns tokens as HttpOnly cookies (access_token), not in the body.
    login_req = urllib.request.Request(
        f"{BACKEND_URL}/auth/login",
        data=json.dumps({"email": email, "password": password}).encode("utf-8"),
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(login_req, timeout=15.0) as resp:
            set_cookies = resp.headers.get_all("Set-Cookie") or []
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Failed to login benchmark user: status={exc.code}") from exc
    token = ""
    for cookie in set_cookies:
        if cookie.startswith("access_token="):
            token = cookie.split(";", 1)[0].split("=", 1)[1]
    if not token:
        raise RuntimeError("Failed to login benchmark user: no access_token cookie returned")
    user_id = _psql(f"SELECT id FROM \"user\" WHERE email = '{email}' LIMIT 1;")

    project_ids: Dict[str, str] = {}
    for app_id, app in manifest["apps"].items():
        loki_json = json.dumps(app["loki_labels"]).replace("'", "''")
        sql = (
            f"INSERT INTO project (id, name, \"githubRepoId\", \"githubRepoFullName\", \"defaultBranch\", "
            f"\"isPrivate\", stack, \"lokiLabels\", \"prometheusJob\", \"ownerId\", \"createdAt\", \"updatedAt\") "
            f"VALUES ('{uuid.uuid4()}', '{app['name']}', '{app['github_repo_id']}', "
            f"'{app['github_repo_full_name']}', 'main', false, '{app['stack']}', "
            f"'{loki_json}'::jsonb, '{app['prometheus_job']}', '{user_id}', NOW(), NOW()) "
            f"ON CONFLICT (\"ownerId\", \"githubRepoId\") DO UPDATE SET "
            f"\"lokiLabels\" = EXCLUDED.\"lokiLabels\", \"prometheusJob\" = EXCLUDED.\"prometheusJob\" "
            f"RETURNING id;"
        )
        pid = next(line.strip() for line in _psql(sql).splitlines() if re.fullmatch(r"[0-9a-f-]{36}", line.strip()))
        project_ids[app_id] = pid

    return token, project_ids


def _reset_project_state(project_id: str) -> None:
    _psql(f"DELETE FROM incident WHERE \"projectId\" = '{project_id}';")
    _psql(f"DELETE FROM release WHERE \"projectId\" = '{project_id}';")
    _psql(f"DELETE FROM commit WHERE \"projectId\" = '{project_id}';")


def _send_webhook(event: str, payload: Dict[str, Any]) -> None:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    sig = "sha256=" + hmac.new(WEBHOOK_SECRET.encode("utf-8"), raw, hashlib.sha256).hexdigest()
    headers = {
        "Content-Type": "application/json",
        "X-Hub-Signature-256": sig,
        "X-GitHub-Delivery": str(uuid.uuid4()),
        "X-GitHub-Event": event,
    }
    req = urllib.request.Request(f"{BACKEND_URL}/webhooks/github", data=raw, headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=10.0) as resp:
        if resp.status not in (200, 202):
            raise RuntimeError(f"Webhook {event} returned {resp.status}")


def _send_release_webhooks(
    app: Dict[str, Any],
    commits: List[Dict[str, Any]],
    head_sha: str,
    deploy_id: int,
    environment: str = "production",
    success: bool = True,
) -> datetime.datetime:
    repo_obj = {
        "id": int(app["github_repo_id"]),
        "full_name": app["github_repo_full_name"],
        "default_branch": "main",
        "private": False,
    }

    if commits:
        push_commits = [
            {
                "id": c["sha"],
                "message": c["message"],
                "timestamp": c.get("timestamp") or datetime.datetime.now(datetime.timezone.utc).isoformat(),
                "author": {"name": "OpsIntel Bench", "email": "bench@opsintel.local"},
                "added": [],
                "modified": c.get("files", []),
                "removed": [],
            }
            for c in commits
        ]
        _send_webhook("push", {
            "ref": "refs/heads/main",
            "repository": repo_obj,
            "commits": push_commits,
            "head_commit": push_commits[-1],
        })

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    deployment_obj = {
        "id": deploy_id,
        "sha": head_sha,
        "ref": "main",
        "environment": environment,
        "description": f"Bench deploy {head_sha[:7]}",
        "created_at": now_iso,
        "updated_at": now_iso,
    }
    _send_webhook("deployment", {"deployment": deployment_obj, "repository": repo_obj})
    _send_webhook("deployment_status", {
        "deployment": deployment_obj,
        "deployment_status": {
            "id": deploy_id * 10 + 1,
            "state": "in_progress",
            "environment": environment,
            "created_at": now_iso,
            "updated_at": now_iso,
        },
        "repository": repo_obj,
    })

    if not success:
        return datetime.datetime.now(datetime.timezone.utc)

    success_dt = datetime.datetime.now(datetime.timezone.utc)
    success_iso = success_dt.isoformat()
    _send_webhook("deployment_status", {
        "deployment": deployment_obj,
        "deployment_status": {
            "id": deploy_id * 10 + 2,
            "state": "success",
            "environment": environment,
            "created_at": success_iso,
            "updated_at": success_iso,
        },
        "repository": repo_obj,
    })
    return success_dt


def _save_telemetry_snapshots(
    app: Dict[str, Any],
    start_dt: datetime.datetime,
    end_dt: datetime.datetime,
    out_dir: Path,
) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    start_ns = int(start_dt.timestamp() * 1_000_000_000)
    end_ns = int(end_dt.timestamp() * 1_000_000_000)
    loki_query = f'{{app="{app["id"]}"}}'
    loki_params = urllib.parse.urlencode({
        "query": loki_query,
        "start": str(start_ns),
        "end": str(end_ns),
        "limit": "2000",
    })
    _, loki_data = _http_json("GET", f"{LOKI_URL}/loki/api/v1/query_range?{loki_params}", timeout=15.0)
    (out_dir / "loki_snapshot.json").write_text(json.dumps(loki_data, indent=2), encoding="utf-8")

    job = app["prometheus_job"]
    prom_queries = {
        "http_requests_total": f'http_requests_total{{job="{job}"}}',
        "http_5xx_rate": f'sum(rate(http_requests_total{{job="{job}",status_code=~"5.."}}[1m])) or vector(0)',
        "http_p95_latency": f'histogram_quantile(0.95, sum(rate(http_request_duration_seconds_bucket{{job="{job}"}}[1m])) by (le))',
        "http_latency_buckets": f'sum by (le) (increase(http_request_duration_seconds_bucket{{job="{job}"}}[1m]))',
        # Target liveness and process state, for judging kill, restart and memory scenarios offline.
        "up": f'up{{job="{job}"}}',
        "process_start_time_seconds": f'process_start_time_seconds{{job="{job}"}}',
        "process_resident_memory_bytes": f'process_resident_memory_bytes{{job="{job}"}}',
        "nodejs_heap_size_used_bytes": f'nodejs_heap_size_used_bytes{{job="{job}"}}',
    }
    prom_snap: Dict[str, Any] = {}
    for key, q in prom_queries.items():
        params = urllib.parse.urlencode({
            "query": q,
            "start": str(int(start_dt.timestamp())),
            "end": str(int(end_dt.timestamp())),
            "step": "5s",
        })
        _, res = _http_json("GET", f"{PROMETHEUS_URL}/api/v1/query_range?{params}", timeout=15.0)
        prom_snap[key] = res
    (out_dir / "prometheus_snapshot.json").write_text(json.dumps(prom_snap, indent=2), encoding="utf-8")


def run_scenario(
    scenario: Dict[str, Any],
    app: Dict[str, Any],
    project_id: str,
    token: str,
    run_dir: Path,
    baseline_s: float,
    pre_deploy_window_s: float,
    detect_s: float,
    rps: float,
    wait_check_s: float,
    seed: int,
    code_version: Dict[str, Any],
    dataset_version: str,
) -> Dict[str, Any]:
    sid = scenario["id"]
    app_id = app["id"]
    port = app["port"]
    app_url = f"http://localhost:{port}"
    scenario_dir = run_dir / "scenarios" / sid
    scenario_dir.mkdir(parents=True, exist_ok=True)
    started_at = datetime.datetime.now(datetime.timezone.utc)
    _write_json(scenario_dir / "run_metadata.json", {
        "status": "started",
        "scenario_id": sid,
        "started_at": started_at.isoformat(),
        "code_version": code_version,
        "dataset_version": dataset_version,
        "seed": seed,
    })
    print(f"\n=== Running scenario: {sid} ({app_id}, {scenario['scenario_type']}) ===")

    _reset_project_state(project_id)
    repo_dir = run_dir / "work" / app_id
    history = generate_app_history(app_id, repo_dir)
    base_sha = history["head_sha"]

    context_env_key = "NEST_DEMO_CONTEXT" if app_id == "nest-demo" else "FASTAPI_DEMO_CONTEXT"
    base_env = {
        context_env_key: str(repo_dir),
        "APP_VERSION": "1.0.0",
        "GIT_SHA": base_sha[:7],
        "BUG_ENABLED": "false",
    }

    # 1. Start clean baseline container
    _compose(["up", "-d", "--build", "--force-recreate", app_id], env=base_env)
    _wait_http(f"{app_url}/health", timeout_s=60.0)
    time.sleep(3.0)  # Let Promtail attach to container

    window_start = datetime.datetime.now(datetime.timezone.utc)
    deploy_id_base = int(time.time() * 10) % 1_000_000_000
    fault_deploy_id = deploy_id_base + 1
    baseline_deploy_at = _send_release_webhooks(
        app,
        history["commits"][-3:],
        base_sha,
        deploy_id=deploy_id_base,
        success=False,
    )

    baseline_seed = seed
    post_seed = seed + 1
    # Build the fault image before the baseline traffic. The clean baseline container
    # keeps serving during the build, so the pre-deploy window is not left empty.
    # The fault container is recreated later without a rebuild.
    injection: Optional[Dict[str, Any]] = None
    fault_env: Dict[str, str] = {}
    if scenario["scenario_type"] != "infrastructure":
        injection = inject_fault(
            repo_dir=repo_dir,
            base_ref="main",
            recipe_id=scenario.get("recipe_id"),
            branch_name=f"bench/{sid}",
            params=scenario.get("params") or {},
            extra_commits=scenario.get("extra_commits", 0),
            near_miss_files=scenario.get("near_miss_files") or [],
            scenario_id=sid,
        )
        fault_env = {
            context_env_key: str(repo_dir),
            "APP_VERSION": "1.1.0",
            "GIT_SHA": injection["head_sha"][:7],
            "BUG_ENABLED": "false",
        }
        _compose(["build", app_id], env=fault_env)

    traffic_flowing_at = _wait_for_flowing(app_url)
    baseline_traffic_started = datetime.datetime.now(datetime.timezone.utc)
    baseline_traffic = run_traffic(app_url, rps=rps, duration_s=baseline_s, seed=baseline_seed)
    baseline_traffic_ended = datetime.datetime.now(datetime.timezone.utc)
    print(f"  Baseline traffic: {baseline_traffic}")
    _require_traffic(baseline_traffic, "baseline")

    # 2. Deploy fault / decoy / infra change
    pre_deploy_check = _check_pre_deploy_traffic(
        baseline_traffic, baseline_traffic_started, baseline_traffic_ended, pre_deploy_window_s,
    )
    print(f"  Pre-deploy traffic check: {pre_deploy_check}")
    culprit_sha: Optional[str] = None
    release_commits: List[Dict[str, Any]] = []
    head_sha = base_sha

    if scenario["scenario_type"] == "infrastructure":
        infra_fault = scenario.get("infra_fault")
        if infra_fault == "bad_env_var":
            _compose(
                ["up", "-d", "--force-recreate", app_id],
                env={**base_env, "BUG_ENABLED": "true"},
            )
            _wait_http(f"{app_url}/health", timeout_s=45.0)
        elif infra_fault == "kill_container":
            _compose(["stop", app_id], env=base_env)
        elif infra_fault == "cpu_throttle":
            cid = _compose(["ps", "-q", app_id], env=base_env).stdout.strip()
            if cid:
                subprocess.run(["docker", "update", "--cpus=0.05", cid], check=True, capture_output=True)
        deploy_dt = _send_release_webhooks(app, [], head_sha, deploy_id=fault_deploy_id)
    else:
        culprit_sha = injection["culprit_commit_sha"]
        head_sha = injection["head_sha"]
        release_commits = injection["release_commits"]

        # The image was built before the baseline traffic, so this only recreates the container.
        _compose(["up", "-d", "--force-recreate", app_id], env=fault_env)
        _wait_http(f"{app_url}/health", timeout_s=60.0)
        time.sleep(3.0)
        deploy_dt = _send_release_webhooks(app, release_commits, head_sha, deploy_id=fault_deploy_id)

    post_traffic_started = datetime.datetime.now(datetime.timezone.utc)
    post_traffic = run_traffic(app_url, rps=rps, duration_s=detect_s, seed=post_seed)
    post_traffic_ended = datetime.datetime.now(datetime.timezone.utc)
    print(f"  Post-deploy traffic: {post_traffic}")

    # 3. Poll OpsIntel backend for incidents
    auth_headers = {"Cookie": f"access_token={token}"}
    poll_deadline = time.monotonic() + wait_check_s
    detected_incident: Optional[Dict[str, Any]] = None
    first_incident_observed_at: Optional[str] = None
    incident_checks: List[Dict[str, Any]] = []
    while time.monotonic() < poll_deadline:
        status, inc_list = _http_json(
            "GET",
            f"{BACKEND_URL}/projects/{project_id}/incidents?perPage=10",
            headers=auth_headers,
        )
        if status == 200 and isinstance(inc_list, dict) and inc_list.get("items"):
            cand = _incident_for_release(inc_list["items"], head_sha)
            if cand and detected_incident is None:
                first_incident_observed_at = datetime.datetime.now(datetime.timezone.utc).isoformat()
                _, detail = _http_json("GET", f"{BACKEND_URL}/incidents/{cand['id']}", headers=auth_headers)
                detected_incident = detail if isinstance(detail, dict) else cand
        incident_checks = _fetch_incident_checks(
            project_id,
            token,
            fault_deploy_id,
        )
        if (
            len(incident_checks) >= 2
            and all(row.get("status") != "PENDING" for row in incident_checks)
        ):
            break
        time.sleep(3.0)

    end_dt = datetime.datetime.now(datetime.timezone.utc)
    _write_json(scenario_dir / "incident_checks.json", incident_checks)
    if len(incident_checks) < 2 or any(
        row.get("status") == "PENDING" for row in incident_checks
    ):
        raise RuntimeError(
            f"Expected two completed IncidentCheck rows for deployment {fault_deploy_id}; "
            f"found {len(incident_checks)}"
        )
    _save_telemetry_snapshots(app, window_start, end_dt, scenario_dir)

    detection_latency_s: Optional[float] = None
    suspects: List[Dict[str, Any]] = []
    incident_id: Optional[str] = None
    cause_hints: Optional[Dict[str, Any]] = None
    if detected_incident:
        incident_id = detected_incident.get("id")
        suspects = detected_incident.get("suspects") or []
        evidence = detected_incident.get("evidence") or {}
        cause_hints = evidence.get("causeHints") or detected_incident.get("causeHints")
        det_str = detected_incident.get("detectedAt")
        if det_str:
            det_dt = datetime.datetime.fromisoformat(det_str.replace("Z", "+00:00"))
            detection_latency_s = max(0.0, (det_dt - deploy_dt).total_seconds())

    result = {
        "scenario_id": sid,
        "app": app_id,
        "split": scenario["split"],
        "fault_type": scenario["fault_type"],
        "scenario_type": scenario["scenario_type"],
        "difficulty": scenario["difficulty"],
        "expected_detection": scenario["expected_detection"],
        "expected_action": scenario["expected_action"],
        "cause_hints": cause_hints,
        "culprit_commit_sha": culprit_sha,
        "head_sha": head_sha,
        "detected": detected_incident is not None,
        "incident_id": incident_id,
        "incident_release_sha": (
            (detected_incident.get("release") or {}).get("sha") if detected_incident else None
        ),
        "detection_latency_s": detection_latency_s,
        "suspects": suspects,
        "fault_commits": release_commits,
        "incident_checks_file": "incident_checks.json",
        "incident_checks_count": len(incident_checks),
        "baseline_traffic": baseline_traffic,
        "pre_deploy_check": pre_deploy_check,
        "post_traffic": post_traffic,
        "deploy_at": deploy_dt.isoformat(),
        "timestamps": {
            "scenario_started_at": started_at.isoformat(),
            "baseline_deploy_in_progress_at": baseline_deploy_at.isoformat(),
            "traffic_flowing_at": traffic_flowing_at.isoformat(),
            "baseline_traffic_started_at": baseline_traffic_started.isoformat(),
            "baseline_traffic_ended_at": baseline_traffic_ended.isoformat(),
            "fault_deploy_success_at": deploy_dt.isoformat(),
            "post_traffic_started_at": post_traffic_started.isoformat(),
            "post_traffic_ended_at": post_traffic_ended.isoformat(),
            "first_matching_incident_observed_at": first_incident_observed_at,
            "completed_at": end_dt.isoformat(),
        },
        "seeds": {"baseline": baseline_seed, "post_deploy": post_seed},
        "detection_correlation": {
            "required_release_sha": head_sha,
            "matched_release_sha": (
                (detected_incident.get("release") or {}).get("sha") if detected_incident else None
            ),
        },
        "completed_at": end_dt.isoformat(),
    }
    result["metadata"] = {
        "code_version": code_version,
        "dataset_version": dataset_version,
        "backend_image": BACKEND_IMAGE_ID,
    }
    _write_json(scenario_dir / "result.json", result)
    _write_json(scenario_dir / "run_metadata.json", {
        "status": "completed",
        "scenario_id": sid,
        "started_at": started_at.isoformat(),
        "completed_at": end_dt.isoformat(),
        "code_version": code_version,
        "dataset_version": dataset_version,
        "seed": seed,
        "seeds": result["seeds"],
    })
    print(f"  Result: detected={result['detected']} expected={result['expected_detection']} latency_s={detection_latency_s}")
    return result


def _wait_for_target_up(job: str, timeout_s: float = 120.0, required_consecutive: int = 3) -> None:
    """Block until Prometheus reports up == 1 for the job on several checks in a row.

    The soak must not start while the app has no running container: an absent or
    unreachable target reads as down and is counted as an outage.
    """
    query = urllib.parse.urlencode({"query": f'up{{job="{job}"}}'})
    deadline = time.monotonic() + timeout_s
    streak = 0
    while time.monotonic() < deadline:
        try:
            _, body = _http_json("GET", f"{PROMETHEUS_URL}/api/v1/query?{query}", timeout=10.0)
            results = (body.get("data") or {}).get("result") or []
            ok = bool(results) and all(float(r["value"][1]) == 1.0 for r in results)
        except Exception:
            ok = False
        streak = streak + 1 if ok else 0
        if streak >= required_consecutive:
            return
        time.sleep(5.0)  # one scrape interval apart
    raise RuntimeError(f"Prometheus target {job} was not up within {timeout_s:.0f}s")


def _run_clean_soak(
    app: Dict[str, Any],
    project_id: str,
    token: str,
    run_dir: Path,
    duration_s: float,
    rps: float,
    wait_check_s: float,
    seed: int,
    code_version: Dict[str, Any],
    dataset_version: str,
) -> Dict[str, Any]:
    scenario_dir = run_dir / "soak"
    scenario_dir.mkdir(parents=True, exist_ok=True)
    started_at = datetime.datetime.now(datetime.timezone.utc)
    _write_json(scenario_dir / "run_metadata.json", {
        "status": "started",
        "scenario_id": "clean-soak",
        "started_at": started_at.isoformat(),
        "code_version": code_version,
        "dataset_version": dataset_version,
        "seed": seed,
    })

    _reset_project_state(project_id)
    app_id = app["id"]
    repo_dir = run_dir / "work" / app_id
    history = generate_app_history(app_id, repo_dir)
    context_env_key = "NEST_DEMO_CONTEXT" if app_id == "nest-demo" else "FASTAPI_DEMO_CONTEXT"
    app_url = f"http://localhost:{app['port']}"
    _compose(["up", "-d", "--build", "--force-recreate", app_id], env={
        context_env_key: str(repo_dir),
        "APP_VERSION": "1.0.0",
        "GIT_SHA": history["head_sha"][:7],
        "BUG_ENABLED": "false",
    })
    _wait_http(f"{app_url}/health", timeout_s=60.0)
    time.sleep(3.0)
    # Start the clock only when the target is scraped as up and serving traffic.
    _wait_for_target_up(app["prometheus_job"], timeout_s=120.0)
    _wait_for_flowing(app_url)
    warm_up = run_traffic(app_url, rps=rps, duration_s=15.0, seed=seed)
    _require_traffic(warm_up, "soak warm-up")
    deploy_at = _send_release_webhooks(
        app,
        history["commits"][-3:],
        history["head_sha"],
        deploy_id=int(time.time() * 10) % 1_000_000_000,
    )
    soak_started_at = datetime.datetime.now(datetime.timezone.utc)
    # Clean traffic in chunks, with an ordinary clean redeploy between chunks, so the
    # detector also sees releases during the soak. No fault is ever deployed here.
    deploy_times = [deploy_at.isoformat()]
    traffic_parts: List[Dict[str, Any]] = []
    remaining = duration_s
    while remaining > 0:
        chunk = min(SOAK_DEPLOY_EVERY_S, remaining)
        part = run_traffic(app_url, rps=rps, duration_s=chunk, seed=seed + len(traffic_parts))
        traffic_parts.append(part)
        remaining -= chunk
        if remaining > 0:
            deploy_times.append(
                _send_release_webhooks(
                    app, [], history["head_sha"],
                    deploy_id=(int(time.time() * 10) + len(deploy_times)) % 1_000_000_000,
                ).isoformat()
            )
    traffic = {k: sum(p.get(k, 0) for p in traffic_parts) for k in traffic_parts[0]}
    traffic_ended_at = datetime.datetime.now(datetime.timezone.utc)
    print(f"  Clean soak traffic: {traffic}; clean deploys: {len(deploy_times)}")
    _require_traffic(traffic, "soak")
    time.sleep(wait_check_s)

    auth_headers = {"Cookie": f"access_token={token}"}
    status, incident_list = _http_json(
        "GET",
        f"{BACKEND_URL}/projects/{project_id}/incidents?perPage=100",
        headers=auth_headers,
    )
    if status != 200 or not isinstance(incident_list, dict):
        raise RuntimeError(f"Unable to read incidents after clean soak: HTTP {status}")
    incidents = _incidents_after(incident_list.get("items", []), soak_started_at)
    ended_at = datetime.datetime.now(datetime.timezone.utc)
    _save_telemetry_snapshots(app, started_at, ended_at, scenario_dir)
    result = {
        "scenario_id": "clean-soak",
        "app": app_id,
        "duration_seconds": duration_s,
        "exposure_seconds": (traffic_ended_at - soak_started_at).total_seconds(),
        "traffic": traffic,
        "false_alarm_count": len(incidents),
        "false_alarm_incidents": incidents,
        "deploy_at": deploy_at.isoformat(),
        "clean_deploys": deploy_times,
        "timestamps": {
            "started_at": started_at.isoformat(),
            "traffic_started_at": soak_started_at.isoformat(),
            "traffic_ended_at": traffic_ended_at.isoformat(),
            "completed_at": ended_at.isoformat(),
        },
        "seed": seed,
        "metadata": {
            "code_version": code_version,
            "dataset_version": dataset_version,
        },
    }
    _write_json(scenario_dir / "result.json", result)
    _write_json(scenario_dir / "run_metadata.json", {
        "status": "completed",
        "scenario_id": "clean-soak",
        "started_at": started_at.isoformat(),
        "completed_at": ended_at.isoformat(),
        "code_version": code_version,
        "dataset_version": dataset_version,
        "seed": seed,
    })
    return result


def main() -> int:
    global ACTIVE_LOG_PATH, COMPOSE_ENV, BACKEND_IMAGE_ID

    parser = argparse.ArgumentParser(description="Run OpsIntel-Bench scenarios or a clean soak")
    selection = parser.add_mutually_exclusive_group(required=True)
    selection.add_argument("--scenario", help="Run a single scenario ID")
    selection.add_argument("--tag", help="Run scenarios matching a tag")
    selection.add_argument("--all", action="store_true", help="Run all scenarios")
    selection.add_argument("--soak", action="store_true", help="Run clean traffic and count false alarms")
    parser.add_argument("--benchmark-mode", action="store_true", help="Use shortened detector windows (default: normal 3m/15m windows)")
    parser.add_argument("--soak-seconds", type=float, default=1800.0, help="Clean traffic duration for --soak (default: 1800 = 30 min)")
    parser.add_argument("--soak-app", choices=("nest-demo", "fastapi-demo"), default="nest-demo")
    parser.add_argument("--baseline-seconds", type=float, default=None)
    parser.add_argument("--detect-seconds", type=float, default=None)
    parser.add_argument("--wait-check-seconds", type=float, default=None)
    parser.add_argument("--rps", type=float, default=10.0)
    parser.add_argument("--seed", type=int, default=101)
    parser.add_argument(
        "--run-id",
        default=datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%S%fZ"),
    )
    parser.add_argument("--keep-up", action="store_true", help="Leave benchmark services running after completion")
    args = parser.parse_args()

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    from scripts.validate_manifest import validate_manifest  # noqa: E402
    manifest_errors = validate_manifest()
    if manifest_errors:
        for error in manifest_errors:
            print(f"ERROR: {error}", file=sys.stderr)
        return 2

    if args.soak:
        selected: List[Dict[str, Any]] = []
        if args.soak_seconds <= 0:
            parser.error("--soak-seconds must be greater than zero")
    elif args.scenario:
        selected = [s for s in manifest["scenarios"] if s["id"] == args.scenario]
    elif args.tag:
        selected = [s for s in manifest["scenarios"] if args.tag in s.get("tags", [])]
    else:
        selected = manifest["scenarios"]
    if not args.soak and not selected:
        print("No matching scenarios found.", file=sys.stderr)
        return 1

    benchmark_defaults = args.benchmark_mode
    baseline_s = args.baseline_seconds if args.baseline_seconds is not None else (60.0 if benchmark_defaults else 180.0)
    detect_s = args.detect_seconds if args.detect_seconds is not None else (60.0 if benchmark_defaults else 180.0)
    wait_check_s = args.wait_check_seconds if args.wait_check_seconds is not None else (155.0 if benchmark_defaults else 930.0)
    COMPOSE_ENV = _detector_compose_env(benchmark_defaults, args.soak)

    _mark_empty_result_folders()
    run_dir = RESULTS_DIR / args.run_id
    run_dir.mkdir(parents=True, exist_ok=False)
    ACTIVE_LOG_PATH = run_dir / "runner.log"
    old_stdout, old_stderr = sys.stdout, sys.stderr
    sys.stdout, sys.stderr = _Tee(old_stdout, ACTIVE_LOG_PATH), _Tee(old_stderr, ACTIVE_LOG_PATH)
    if len(selected) == 1 and not args.soak:
        code_version = scenario_identity(selected[0])
    else:
        code_version = _git_metadata()
    metadata = {
        "run_id": args.run_id,
        "status": "running",
        "started_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "code_version": code_version,
        "dataset_version": manifest.get("dataset_version", "unknown"),
        "manifest_sha256": hashlib.sha256(MANIFEST_PATH.read_bytes()).hexdigest(),
        "scenario_ids": [s["id"] for s in selected] if not args.soak else ["clean-soak"],
        "seed": args.seed,
        "benchmark_mode": args.benchmark_mode,
        "settings": {
            "baseline_seconds": baseline_s,
            "detect_seconds": detect_s,
            "wait_check_seconds": wait_check_s,
            "rps": args.rps,
            "soak_seconds": args.soak_seconds if args.soak else None,
            "detector_fast_window_minutes": 1 if benchmark_defaults else 3,
            "detector_slow_window_minutes": 2 if benchmark_defaults else 15,
            "detector_step_seconds": 5 if benchmark_defaults else 30,
            "fast_check_delay_ms": COMPOSE_ENV["BENCH_INITIAL_DELAY_MS"],
            "slow_check_delay_ms": COMPOSE_ENV["BENCH_LONG_DELAY_MS"],
        },
    }
    _write_json(run_dir / "run_metadata.json", metadata)
    result_code = 0
    active_scenario_dir: Optional[Path] = None

    def handle_sigterm(signum: int, _frame: Any) -> None:
        raise KeyboardInterrupt(f"Received signal {signum}")

    previous_sigterm = signal.signal(signal.SIGTERM, handle_sigterm)
    try:
        print(f"Starting OpsIntel-Bench core stack (backend={BACKEND_URL})...")
        _compose(["up", "-d", "postgres", "redis", "loki", "promtail", "prometheus", "backend"])
        _wait_http(f"{BACKEND_URL}/", timeout_s=120.0)
        BACKEND_IMAGE_ID = _verify_backend_image()
        print(f"Backend container image: {BACKEND_IMAGE_ID}")
        _wait_http(f"{LOKI_URL}/ready", timeout_s=60.0)
        _wait_http(f"{PROMETHEUS_URL}/-/ready", timeout_s=60.0)
        token, project_ids = _ensure_bench_auth_and_projects(manifest)

        if args.soak:
            app = manifest["apps"][args.soak_app]
            soak_result = _run_clean_soak(
                app=app,
                project_id=project_ids[args.soak_app],
                token=token,
                run_dir=run_dir,
                duration_s=args.soak_seconds,
                rps=args.rps,
                wait_check_s=wait_check_s,
                seed=args.seed,
                code_version=code_version,
                dataset_version=manifest.get("dataset_version", "unknown"),
            )
            _write_json(run_dir / "soak_result.json", soak_result)
            print(f"Clean soak complete: false_alarms={soak_result['false_alarm_count']}")
        else:
            results: List[Dict[str, Any]] = []
            failures: List[Dict[str, str]] = []
            for sc in selected:
                active_scenario_dir = run_dir / "scenarios" / sc["id"]
                app = manifest["apps"][sc["app"]]
                try:
                    result = run_scenario(
                        scenario=sc,
                        app=app,
                        project_id=project_ids[sc["app"]],
                        token=token,
                        run_dir=run_dir,
                        baseline_s=baseline_s,
        pre_deploy_window_s=120.0 if benchmark_defaults else 180.0,
                        detect_s=detect_s,
                        rps=args.rps,
                        wait_check_s=wait_check_s,
                        seed=args.seed,
                        code_version=code_version,
                        dataset_version=manifest.get("dataset_version", "unknown"),
                    )
                    results.append(result)
                except Exception as error:
                    active_scenario_dir.mkdir(parents=True, exist_ok=True)
                    _write_failure(active_scenario_dir / "failure.json", error, "failed")
                    _write_json(active_scenario_dir / "run_metadata.json", {
                        "status": "failed",
                        "scenario_id": sc["id"],
                        "code_version": code_version,
                        "dataset_version": manifest.get("dataset_version", "unknown"),
                        "seed": args.seed,
                        "failed_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    })
                    failures.append({"scenario_id": sc["id"], "error": str(error)})
                    print(f"  FAILED: {sc['id']}: {error}", file=sys.stderr)
                finally:
                    active_scenario_dir = None
            _write_json(run_dir / "raw_results.json", results)
            _write_json(run_dir / "failures.json", failures)
            from scripts.eval_results import evaluate_run  # noqa: E402
            evaluate_run(run_dir)
            if failures:
                result_code = 1
    except KeyboardInterrupt as error:
        if active_scenario_dir is not None:
            _write_failure(active_scenario_dir / "failure.json", error, "aborted")
            _write_json(active_scenario_dir / "run_metadata.json", {
                "status": "aborted",
                "scenario_id": active_scenario_dir.name,
                "code_version": code_version,
                "dataset_version": manifest.get("dataset_version", "unknown"),
                "seed": args.seed,
                "aborted_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            })
        _write_failure(run_dir / "failure.json", error, "aborted")
        metadata["status"] = "aborted"
        result_code = 130
    except Exception as error:
        _write_failure(run_dir / "failure.json", error, "failed")
        metadata["status"] = "failed"
        result_code = 1
        print(f"Benchmark run failed: {error}", file=sys.stderr)
    finally:
        if not args.keep_up:
            try:
                _compose(["down", "--remove-orphans"], check=False)
            except Exception as error:
                _write_failure(run_dir / "cleanup_failure.json", error, "failed")
                result_code = 1
        signal.signal(signal.SIGTERM, previous_sigterm)
        metadata["completed_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
        if metadata["status"] == "running":
            metadata["status"] = "completed" if result_code == 0 else "completed_with_failures"
        _write_json(run_dir / "run_metadata.json", metadata)
        sys.stdout, sys.stderr = old_stdout, old_stderr
        ACTIVE_LOG_PATH = None

    print(f"\nBenchmark run finished: {run_dir} (status={metadata['status']})")
    return result_code


if __name__ == "__main__":
    sys.exit(main())
