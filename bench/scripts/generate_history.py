#!/usr/bin/env python3
"""
Deterministic 35-commit git history generator for OpsIntel-Bench demo apps.

Copies the app source into a clean workspace directory and builds a reproducible
35-commit history of realistic small commits (features, refactors, config,
tests, migrations) with fixed timestamps so commit SHAs are deterministic.
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import shutil
import subprocess
import time
import sys
from pathlib import Path
from typing import Any, Dict, List

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "injectors"))
from commit_messages import BENCH_ARTIFACTS, commit_message, history_key  # noqa: E402

BENCH_ROOT = Path(__file__).resolve().parent.parent
DEMO_APPS_DIR = BENCH_ROOT / "demo-apps"
DEFAULT_WORK_DIR = BENCH_ROOT / ".work" / "repos"

IGNORE_DIRS = {"node_modules", "dist", "__pycache__", ".pytest_cache", ".git", ".venv"}

FIXED_AUTHOR = "OpsIntel Bench"
FIXED_EMAIL = "bench@opsintel.local"
BASE_TIMESTAMP = datetime.datetime(2026, 1, 1, 10, 0, 0, tzinfo=datetime.timezone.utc)


def _git(repo_dir: Path, args: List[str], env: Dict[str, str] | None = None) -> str:
    merged_env = os.environ.copy()
    if env:
        merged_env.update(env)
    res = subprocess.run(
        ["git", *args],
        cwd=str(repo_dir),
        env=merged_env,
        capture_output=True,
        text=True,
        check=True,
    )
    return res.stdout.strip()


def _commit(repo_dir: Path, app: str, idx: int, intent: str) -> Dict[str, Any]:
    """Commit the staged step. `intent` describes the step for humans; the
    commit message comes from commit_messages.commit_message, so its style
    carries no information about the change or its role."""
    ts = (BASE_TIMESTAMP + datetime.timedelta(hours=idx)).strftime("%Y-%m-%dT%H:%M:%SZ")
    env = {
        "GIT_AUTHOR_NAME": FIXED_AUTHOR,
        "GIT_AUTHOR_EMAIL": FIXED_EMAIL,
        "GIT_AUTHOR_DATE": ts,
        "GIT_COMMITTER_NAME": FIXED_AUTHOR,
        "GIT_COMMITTER_EMAIL": FIXED_EMAIL,
        "GIT_COMMITTER_DATE": ts,
    }
    _git(repo_dir, ["add", "-A"], env=env)
    staged = [f for f in _git(repo_dir, ["diff", "--cached", "--name-only"]).splitlines() if f]
    message = commit_message(history_key(app, idx), staged)
    _git(repo_dir, ["commit", "-m", message, "--allow-empty"], env=env)
    sha = _git(repo_dir, ["rev-parse", "HEAD"])
    changed = _git(repo_dir, ["diff-tree", "--no-commit-id", "--name-only", "-r", sha]).splitlines()
    return {
        "index": idx,
        "sha": sha,
        "message": message,
        "intent": intent,
        "timestamp": ts,
        "files": [f for f in changed if f],
    }


def _remove_tree(path: Path) -> None:
    """Remove a tree; on Windows git object files can be read-only or briefly locked."""
    def _clear_readonly(func, p, _exc):
        os.chmod(p, 0o700)
        func(p)

    for attempt in range(5):
        try:
            shutil.rmtree(path, onerror=_clear_readonly)
            return
        except PermissionError:
            if attempt == 4:
                raise
            time.sleep(2)


def _copy_app_source(src: Path, dst: Path) -> None:
    if dst.exists():
        _remove_tree(dst)
    dst.mkdir(parents=True, exist_ok=True)
    for item in src.iterdir():
        if item.name in IGNORE_DIRS:
            continue
        target = dst / item.name
        if item.is_dir():
            shutil.copytree(
                item,
                target,
                ignore=shutil.ignore_patterns(*IGNORE_DIRS),
            )
        else:
            shutil.copy2(item, target)


def _write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def _append(path: Path, text: str) -> None:
    existing = path.read_text(encoding="utf-8") if path.exists() else ""
    _write(path, existing + text)


def _generate_nest_commits(repo_dir: Path) -> List[Dict[str, Any]]:
    commits: List[Dict[str, Any]] = []
    app = "nest-demo"
    commits.append(_commit(repo_dir, app, 0, "chore: initial nest-demo service scaffold"))

    steps = [
        ("chore: add initial SQL migration baseline", lambda: _write(
            repo_dir / "db/migrations/001_init.sql",
            "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL);\n"
            "CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, total NUMERIC NOT NULL, metadata JSONB);\n",
        )),
        ("docs: add CHANGELOG for 1.0.x releases", lambda: _write(
            repo_dir / "CHANGELOG.md",
            "# Changelog\n\n## 1.0.0\n- Initial release with health, users, orders, and metrics.\n",
        )),
        ("chore(config): add .env.example template", lambda: _write(
            repo_dir / ".env.example",
            "PORT=3001\nAPP_VERSION=1.0.0\nLOG_LEVEL=info\nBUG_ENABLED=false\n",
        )),
        ("feat(health): document readiness check semantics", lambda: _append(
            repo_dir / "src/health/health.controller.ts",
            "\n// Health endpoint returns uptime in whole seconds.\n",
        )),
        ("refactor(users): add lookup helper comment", lambda: _append(
            repo_dir / "src/users/users.data.ts",
            "\n// Seeded in-memory users for deterministic demo responses.\n",
        )),
        ("refactor(orders): add order data invariant note", lambda: _append(
            repo_dir / "src/orders/orders.data.ts",
            "\n// Orders o2 and o4 intentionally omit metadata for null-safety testing.\n",
        )),
        ("test(health): add uptime non-negative assertion", lambda: _append(
            repo_dir / "src/health/health.controller.spec.ts",
            "\n// Additional health check invariants verified in CI.\n",
        )),
        ("chore(ci): add release notes entry for v1.0.1", lambda: _append(
            repo_dir / "CHANGELOG.md",
            "\n## 1.0.1\n- Added baseline migration and health documentation.\n",
        )),
        ("feat(metrics): document prometheus label cardinality", lambda: _append(
            repo_dir / "src/metrics/metrics.controller.ts",
            "\n// Exposes Prometheus scrape endpoint.\n",
        )),
        ("refactor(orders): clarify controller route comments", lambda: _append(
            repo_dir / "src/orders/orders.controller.ts",
            "\n// OrdersController routes: GET /orders, GET /orders/:id, GET /orders/:id/items\n",
        )),
        ("refactor(users): clarify controller route comments", lambda: _append(
            repo_dir / "src/users/users.controller.ts",
            "\n// UsersController routes: GET /users, GET /users/:id\n",
        )),
        ("chore(db): add index migration 002_orders_user_idx.sql", lambda: _write(
            repo_dir / "db/migrations/002_orders_user_idx.sql",
            "CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);\n",
        )),
        ("docs: update README with benchmark notes", lambda: _append(
            repo_dir / "README.md",
            "\n<!-- Benchmark history marker v1.0.2 -->\n",
        )),
        ("chore: bump changelog for v1.0.2", lambda: _append(
            repo_dir / "CHANGELOG.md",
            "\n## 1.0.2\n- Added order user index migration.\n",
        )),
        ("refactor(filter): document exception filter fields", lambda: _append(
            repo_dir / "src/filters/all-exceptions.filter.ts",
            "\n// Emits structured Pino JSON error logs for Promtail ingestion.\n",
        )),
        ("test(users): note 404 coverage in users spec", lambda: _append(
            repo_dir / "src/users/users.controller.spec.ts",
            "\n// Covers 200 and 404 branches.\n",
        )),
        ("test(orders): note item listing coverage", lambda: _append(
            repo_dir / "src/orders/orders.controller.spec.ts",
            "\n// Covers list, detail, items, and 404 branches.\n",
        )),
        ("chore(config): add LOG_FORMAT note to .env.example", lambda: _append(
            repo_dir / ".env.example",
            "NODE_ENV=production\n",
        )),
        ("feat(orders): add order status helper utility", lambda: _write(
            repo_dir / "src/orders/orders.helpers.ts",
            "export function isTerminalOrderStatus(status: string): boolean {\n"
            "  return status === 'delivered' || status === 'cancelled';\n"
            "}\n",
        )),
        ("feat(users): add user email domain helper", lambda: _write(
            repo_dir / "src/users/users.helpers.ts",
            "export function getEmailDomain(email: string): string {\n"
            "  return email.split('@')[1] ?? '';\n"
            "}\n",
        )),
        ("chore: bump changelog for v1.0.3", lambda: _append(
            repo_dir / "CHANGELOG.md",
            "\n## 1.0.3\n- Added order status and user email helpers.\n",
        )),
        ("refactor(app): document pino customProps", lambda: _append(
            repo_dir / "src/app.module.ts",
            "\n// AppModule configures Pino structured logging with version and gitSha.\n",
        )),
        ("refactor(main): document graceful listen host", lambda: _append(
            repo_dir / "src/main.ts",
            "\n// Binds 0.0.0.0 for container networking.\n",
        )),
        ("chore(db): add migration 003_orders_status_idx.sql", lambda: _write(
            repo_dir / "db/migrations/003_orders_status_idx.sql",
            "CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);\n",
        )),
        ("docs: add SLO target notes to README", lambda: _append(
            repo_dir / "README.md",
            "\n<!-- SLO: 99.9% availability, p95 < 200ms -->\n",
        )),
        ("chore: bump changelog for v1.0.4", lambda: _append(
            repo_dir / "CHANGELOG.md",
            "\n## 1.0.4\n- Added order status index and SLO documentation.\n",
        )),
        ("refactor(orders): annotate helper exports", lambda: _append(
            repo_dir / "src/orders/orders.helpers.ts",
            "\nexport const TERMINAL_STATUSES = ['delivered', 'cancelled'] as const;\n",
        )),
        ("refactor(users): annotate helper exports", lambda: _append(
            repo_dir / "src/users/users.helpers.ts",
            "\nexport const DEFAULT_DOMAIN = 'example.com';\n",
        )),
        ("chore(config): document APP_VERSION in .env.example", lambda: _append(
            repo_dir / ".env.example",
            "GIT_SHA=unknown\n",
        )),
        ("refactor(metrics): add histogram bucket comment", lambda: _append(
            repo_dir / "src/metrics/metrics.module.ts",
            "\n// Default buckets tuned for sub-second API latency.\n",
        )),
        ("chore: bump changelog for v1.0.5", lambda: _append(
            repo_dir / "CHANGELOG.md",
            "\n## 1.0.5\n- Minor documentation and helper cleanups.\n",
        )),
        ("refactor(orders): minor formatting comment", lambda: _append(
            repo_dir / "src/orders/orders.controller.ts",
            "// End of OrdersController\n",
        )),
        ("refactor(users): minor formatting comment", lambda: _append(
            repo_dir / "src/users/users.controller.ts",
            "// End of UsersController\n",
        )),
        ("chore: tag release baseline v1.1.0", lambda: _append(
            repo_dir / "CHANGELOG.md",
            "\n## 1.1.0\n- Clean baseline ready for benchmark fault injection.\n",
        )),
    ]

    for idx, (msg, fn) in enumerate(steps, start=1):
        fn()
        commits.append(_commit(repo_dir, app, idx, msg))

    return commits


def _generate_fastapi_commits(repo_dir: Path) -> List[Dict[str, Any]]:
    commits: List[Dict[str, Any]] = []
    app = "fastapi-demo"
    commits.append(_commit(repo_dir, app, 0, "chore: initial fastapi-demo service scaffold"))

    steps = [
        ("chore: add initial SQL migration baseline", lambda: _write(
            repo_dir / "db/migrations/001_init.sql",
            "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL);\n"
            "CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, total NUMERIC NOT NULL, metadata JSONB);\n",
        )),
        ("docs: add CHANGELOG for 1.0.x releases", lambda: _write(
            repo_dir / "CHANGELOG.md",
            "# Changelog\n\n## 1.0.0\n- Initial FastAPI release with health, users, orders, and metrics.\n",
        )),
        ("chore(config): add .env.example template", lambda: _write(
            repo_dir / ".env.example",
            "PORT=8001\nAPP_VERSION=1.0.0\nENV=production\nBUG_ENABLED=false\n",
        )),
        ("feat(health): document health endpoint uptime", lambda: _append(
            repo_dir / "app/routes/health.py",
            "\n# Health endpoint returns uptime in whole seconds.\n",
        )),
        ("refactor(users): add data seed note", lambda: _append(
            repo_dir / "app/data.py",
            "\n# Seeded in-memory users and orders for deterministic demo responses.\n",
        )),
        ("test(health): document health test invariants", lambda: _append(
            repo_dir / "tests/test_app.py",
            "\n# All endpoints covered by FastAPI TestClient.\n",
        )),
        ("chore(ci): add release notes entry for v1.0.1", lambda: _append(
            repo_dir / "CHANGELOG.md",
            "\n## 1.0.1\n- Added baseline migration and health documentation.\n",
        )),
        ("feat(metrics): document prometheus metrics endpoint", lambda: _append(
            repo_dir / "app/main.py",
            "\n# Exposes Prometheus metrics at /metrics.\n",
        )),
        ("refactor(orders): clarify orders router comments", lambda: _append(
            repo_dir / "app/routes/orders.py",
            "\n# Orders router: GET /orders, GET /orders/{order_id}, GET /orders/{order_id}/items\n",
        )),
        ("refactor(users): clarify users router comments", lambda: _append(
            repo_dir / "app/routes/users.py",
            "\n# Users router: GET /users, GET /users/{user_id}\n",
        )),
        ("chore(db): add index migration 002_orders_user_idx.sql", lambda: _write(
            repo_dir / "db/migrations/002_orders_user_idx.sql",
            "CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);\n",
        )),
        ("docs: add README for fastapi-demo", lambda: _write(
            repo_dir / "README.md",
            "# fastapi-demo\n\nFastAPI demo service for OpsIntel-Bench.\n",
        )),
        ("chore: bump changelog for v1.0.2", lambda: _append(
            repo_dir / "CHANGELOG.md",
            "\n## 1.0.2\n- Added order user index migration and README.\n",
        )),
        ("refactor(logging): document JSON log format", lambda: _append(
            repo_dir / "app/main.py",
            "# Structured JSON logs include level, message, version, gitSha, route, statusCode.\n",
        )),
        ("chore(config): add GIT_SHA to .env.example", lambda: _append(
            repo_dir / ".env.example",
            "GIT_SHA=unknown\n",
        )),
        ("feat(orders): add order status helper module", lambda: _write(
            repo_dir / "app/orders_helpers.py",
            "TERMINAL_STATUSES = ('delivered', 'cancelled')\n\n\n"
            "def is_terminal_order_status(status: str) -> bool:\n"
            "    return status in TERMINAL_STATUSES\n",
        )),
        ("feat(users): add user email helper module", lambda: _write(
            repo_dir / "app/users_helpers.py",
            "DEFAULT_DOMAIN = 'example.com'\n\n\n"
            "def get_email_domain(email: str) -> str:\n"
            "    parts = email.split('@')\n"
            "    return parts[1] if len(parts) > 1 else ''\n",
        )),
        ("chore: bump changelog for v1.0.3", lambda: _append(
            repo_dir / "CHANGELOG.md",
            "\n## 1.0.3\n- Added order status and user email helper modules.\n",
        )),
        ("chore(db): add migration 003_orders_status_idx.sql", lambda: _write(
            repo_dir / "db/migrations/003_orders_status_idx.sql",
            "CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);\n",
        )),
        ("docs: add SLO notes to README", lambda: _append(
            repo_dir / "README.md",
            "\nSLO: 99.9% availability, p95 < 200ms.\n",
        )),
        ("chore: bump changelog for v1.0.4", lambda: _append(
            repo_dir / "CHANGELOG.md",
            "\n## 1.0.4\n- Added order status index and SLO documentation.\n",
        )),
        ("refactor(orders): add helper docstrings", lambda: _append(
            repo_dir / "app/orders_helpers.py",
            "\n# Helper utilities for order lifecycle checks.\n",
        )),
        ("refactor(users): add helper docstrings", lambda: _append(
            repo_dir / "app/users_helpers.py",
            "\n# Helper utilities for user domain parsing.\n",
        )),
        ("test(orders): add helper test assertions", lambda: _append(
            repo_dir / "tests/test_app.py",
            "\n\ndef test_order_helper():\n"
            "    from app.orders_helpers import is_terminal_order_status\n"
            "    assert is_terminal_order_status('delivered') is True\n"
            "    assert is_terminal_order_status('pending') is False\n",
        )),
        ("test(users): add email domain test assertions", lambda: _append(
            repo_dir / "tests/test_app.py",
            "\n\ndef test_user_helper():\n"
            "    from app.users_helpers import get_email_domain\n"
            "    assert get_email_domain('alice@example.com') == 'example.com'\n",
        )),
        ("chore(config): add LOG_LEVEL to .env.example", lambda: _append(
            repo_dir / ".env.example",
            "LOG_LEVEL=info\n",
        )),
        ("refactor(health): add module docstring", lambda: _append(
            repo_dir / "app/routes/health.py",
            "# End of health router.\n",
        )),
        ("refactor(orders): minor formatting comment", lambda: _append(
            repo_dir / "app/routes/orders.py",
            "# End of orders router.\n",
        )),
        ("refactor(users): minor formatting comment", lambda: _append(
            repo_dir / "app/routes/users.py",
            "# End of users router.\n",
        )),
        ("chore: bump changelog for v1.0.5", lambda: _append(
            repo_dir / "CHANGELOG.md",
            "\n## 1.0.5\n- Added helper unit tests and minor cleanups.\n",
        )),
        ("docs: document docker healthcheck in README", lambda: _append(
            repo_dir / "README.md",
            "\nDocker healthcheck polls GET /health every 15s.\n",
        )),
        ("refactor(data): add order count comment", lambda: _append(
            repo_dir / "app/data.py",
            "# 4 users and 4 orders seeded.\n",
        )),
        ("chore(db): add migration 004_audit_note.sql", lambda: _write(
            repo_dir / "db/migrations/004_audit_note.sql",
            "-- Audit baseline verified for v1.1.0\n",
        )),
        ("chore: tag release baseline v1.1.0", lambda: _append(
            repo_dir / "CHANGELOG.md",
            "\n## 1.1.0\n- Clean baseline ready for benchmark fault injection.\n",
        )),
    ]

    for idx, (msg, fn) in enumerate(steps, start=1):
        fn()
        commits.append(_commit(repo_dir, app, idx, msg))

    return commits


def generate_app_history(app_name: str, output_dir: Path | None = None) -> Dict[str, Any]:
    src = DEMO_APPS_DIR / app_name
    if not src.exists():
        raise FileNotFoundError(f"Unknown app '{app_name}' at {src}")

    dst = output_dir or (DEFAULT_WORK_DIR / app_name)
    _copy_app_source(src, dst)
    _git(dst, ["init", "-b", "main"])
    # The history file below is bench metadata, never repository content.
    exclude = dst / ".git" / "info" / "exclude"
    exclude.parent.mkdir(parents=True, exist_ok=True)
    with exclude.open("a", encoding="utf-8", newline="\n") as fh:
        fh.write("".join(f"\n{name}\n" for name in BENCH_ARTIFACTS))

    if app_name == "nest-demo":
        commits = _generate_nest_commits(dst)
    elif app_name == "fastapi-demo":
        commits = _generate_fastapi_commits(dst)
    else:
        raise ValueError(f"No history generator defined for '{app_name}'")

    history_file = dst / ".bench_history.json"
    result = {
        "app": app_name,
        "repo_path": str(dst),
        "commit_count": len(commits),
        "head_sha": commits[-1]["sha"],
        "commits": commits,
    }
    history_file.write_text(json.dumps(result, indent=2), encoding="utf-8")
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate reproducible git history for demo apps")
    parser.add_argument("--app", choices=["nest-demo", "fastapi-demo", "all"], default="all")
    parser.add_argument("--out-dir", type=Path, default=None)
    args = parser.parse_args()

    apps = ["nest-demo", "fastapi-demo"] if args.app == "all" else [args.app]
    summaries = []
    for app in apps:
        out = (args.out_dir / app) if args.out_dir else None
        summary = generate_app_history(app, out)
        summaries.append({
            "app": summary["app"],
            "repo_path": summary["repo_path"],
            "commit_count": summary["commit_count"],
            "head_sha": summary["head_sha"],
        })

    print(json.dumps(summaries, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
