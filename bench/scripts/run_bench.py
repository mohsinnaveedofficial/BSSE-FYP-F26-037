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
import subprocess
import sys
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
WORK_REPOS_DIR = BENCH_ROOT / ".work" / "repos"

sys.path.insert(0, str(BENCH_ROOT))
from scripts.generate_history import generate_app_history  # noqa: E402
from scripts.traffic_gen import run_traffic  # noqa: E402
from injectors.inject_fault import inject_fault  # noqa: E402

BACKEND_URL = os.getenv("BENCH_BACKEND_URL", "http://localhost:3000")
LOKI_URL = os.getenv("BENCH_LOKI_URL", "http://localhost:3100")
PROMETHEUS_URL = os.getenv("BENCH_PROMETHEUS_URL", "http://localhost:9090")
WEBHOOK_SECRET = os.getenv("BENCH_WEBHOOK_SECRET", "opsintel_bench_webhook_secret")


def _compose(args: List[str], env: Dict[str, str] | None = None, check: bool = True) -> subprocess.CompletedProcess:
    merged = os.environ.copy()
    merged["BENCH_WEBHOOK_SECRET"] = WEBHOOK_SECRET
    merged.setdefault("COMPOSE_BAKE", "false")
    merged.setdefault("DOCKER_BUILDKIT", "0")
    if env:
        merged.update(env)
    return subprocess.run(
        ["docker", "compose", "-f", str(COMPOSE_FILE), *args],
        cwd=str(BENCH_ROOT),
        env=merged,
        capture_output=True,
        text=True,
        check=check,
    )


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
    detect_s: float,
    rps: float,
    wait_check_s: float,
) -> Dict[str, Any]:
    sid = scenario["id"]
    app_id = app["id"]
    port = app["port"]
    app_url = f"http://localhost:{port}"
    print(f"\n=== Running scenario: {sid} ({app_id}, {scenario['scenario_type']}) ===")

    _reset_project_state(project_id)
    repo_dir = WORK_REPOS_DIR / app_id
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
    _send_release_webhooks(app, history["commits"][-3:], base_sha, deploy_id=deploy_id_base)

    baseline_traffic = run_traffic(app_url, rps=rps, duration_s=baseline_s, seed=101)
    print(f"  Baseline traffic: {baseline_traffic}")

    # 2. Deploy fault / decoy / infra change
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
        deploy_dt = _send_release_webhooks(app, [], head_sha, deploy_id=deploy_id_base + 1)
    else:
        inj = inject_fault(
            repo_dir=repo_dir,
            base_ref="main",
            recipe_id=scenario.get("recipe_id"),
            branch_name=f"bench/{sid}",
            params=scenario.get("params") or {},
            extra_commits=scenario.get("extra_commits", 0),
            near_miss_files=scenario.get("near_miss_files") or [],
        )
        culprit_sha = inj["culprit_commit_sha"]
        head_sha = inj["head_sha"]
        release_commits = inj["release_commits"]

        _compose(
            ["up", "-d", "--build", "--force-recreate", app_id],
            env={
                context_env_key: str(repo_dir),
                "APP_VERSION": "1.1.0",
                "GIT_SHA": head_sha[:7],
                "BUG_ENABLED": "false",
            },
        )
        _wait_http(f"{app_url}/health", timeout_s=60.0)
        time.sleep(3.0)
        deploy_dt = _send_release_webhooks(app, release_commits, head_sha, deploy_id=deploy_id_base + 1)

    post_traffic = run_traffic(app_url, rps=rps, duration_s=detect_s, seed=202)
    print(f"  Post-deploy traffic: {post_traffic}")

    # 3. Poll OpsIntel backend for incidents
    auth_headers = {"Cookie": f"access_token={token}"}
    poll_deadline = time.monotonic() + wait_check_s
    detected_incident: Optional[Dict[str, Any]] = None
    while time.monotonic() < poll_deadline:
        status, inc_list = _http_json(
            "GET",
            f"{BACKEND_URL}/projects/{project_id}/incidents?perPage=10",
            headers=auth_headers,
        )
        if status == 200 and isinstance(inc_list, dict) and inc_list.get("items"):
            cand = inc_list["items"][0]
            _, detail = _http_json("GET", f"{BACKEND_URL}/incidents/{cand['id']}", headers=auth_headers)
            detected_incident = detail if isinstance(detail, dict) else cand
            break
        time.sleep(3.0)

    end_dt = datetime.datetime.now(datetime.timezone.utc)
    scenario_dir = run_dir / "scenarios" / sid
    _save_telemetry_snapshots(app, window_start, end_dt, scenario_dir)

    # Cleanup target container
    _compose(["rm", "-sf", app_id], check=False)

    detection_latency_s: Optional[float] = None
    suspects: List[Dict[str, Any]] = []
    incident_id: Optional[str] = None
    if detected_incident:
        incident_id = detected_incident.get("id")
        suspects = detected_incident.get("suspects") or []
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
        "culprit_commit_sha": culprit_sha,
        "head_sha": head_sha,
        "detected": detected_incident is not None,
        "incident_id": incident_id,
        "detection_latency_s": detection_latency_s,
        "suspects": suspects,
        "baseline_traffic": baseline_traffic,
        "post_traffic": post_traffic,
        "deploy_at": deploy_dt.isoformat(),
        "completed_at": end_dt.isoformat(),
    }
    scenario_dir.mkdir(parents=True, exist_ok=True)
    (scenario_dir / "result.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(f"  Result: detected={result['detected']} expected={result['expected_detection']} latency_s={detection_latency_s}")
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description="Run OpsIntel-Bench scenarios")
    parser.add_argument("--scenario", help="Run a single scenario ID")
    parser.add_argument("--tag", help="Run scenarios matching a tag")
    parser.add_argument("--all", action="store_true", help="Run all scenarios")
    parser.add_argument("--baseline-seconds", type=float, default=25.0)
    parser.add_argument("--detect-seconds", type=float, default=35.0)
    parser.add_argument("--wait-check-seconds", type=float, default=35.0)
    parser.add_argument("--rps", type=float, default=10.0)
    parser.add_argument("--run-id", default=datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ"))
    parser.add_argument("--keep-up", action="store_true", help="Leave bench stack running after completion")
    args = parser.parse_args()

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    scenarios = manifest["scenarios"]

    if args.scenario:
        selected = [s for s in scenarios if s["id"] == args.scenario]
    elif args.tag:
        selected = [s for s in scenarios if args.tag in s.get("tags", [])]
    elif args.all:
        selected = scenarios
    else:
        parser.error("Specify --scenario <id>, --tag <tag>, or --all")
        return 2

    if not selected:
        print("No matching scenarios found.", file=sys.stderr)
        return 1

    run_dir = BENCH_ROOT / "results" / args.run_id
    run_dir.mkdir(parents=True, exist_ok=True)

    print("Starting OpsIntel-Bench core stack...")
    _compose(["up", "-d", "postgres", "redis", "loki", "promtail", "prometheus", "backend"])
    _wait_http(f"{BACKEND_URL}/", timeout_s=120.0)
    _wait_http(f"{LOKI_URL}/ready", timeout_s=60.0)
    _wait_http(f"{PROMETHEUS_URL}/-/ready", timeout_s=60.0)

    token, project_ids = _ensure_bench_auth_and_projects(manifest)
    results = []
    try:
        for sc in selected:
            app = manifest["apps"][sc["app"]]
            res = run_scenario(
                scenario=sc,
                app=app,
                project_id=project_ids[sc["app"]],
                token=token,
                run_dir=run_dir,
                baseline_s=args.baseline_seconds,
                detect_s=args.detect_seconds,
                rps=args.rps,
                wait_check_s=args.wait_check_seconds,
            )
            results.append(res)
    finally:
        if not args.keep_up:
            _compose(["down", "--remove-orphans"], check=False)

    (run_dir / "raw_results.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    from scripts.eval_results import evaluate_run  # noqa: E402
    evaluate_run(run_dir)
    print(f"\nBenchmark run complete: {run_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
