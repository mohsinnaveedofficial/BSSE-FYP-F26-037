#!/usr/bin/env python3
"""
Deterministic single-commit fault injector for OpsIntel-Bench.

Applies a parameterized fault recipe on top of a chosen base commit in an app's
git repository, records the exact files and lines changed, and optionally adds
unrelated / near-miss commits for multi-suspect release scenarios.
"""

from __future__ import annotations

import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List

sys.path.insert(0, str(Path(__file__).resolve().parent))
from commit_messages import BENCH_ARTIFACTS, commit_message, recipe_files, release_key  # noqa: E402

RECIPES_PATH = Path(__file__).resolve().parent / "recipes.json"
FIXED_AUTHOR = "OpsIntel Bench"
FIXED_EMAIL = "bench@opsintel.local"
INJECT_BASE_TIME = datetime.datetime(2026, 2, 1, 12, 0, 0, tzinfo=datetime.timezone.utc)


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


def load_recipes(path: Path = RECIPES_PATH) -> Dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    return data["recipes"]


def _apply_patch(repo_dir: Path, patch: Dict[str, Any], params: Dict[str, Any]) -> None:
    file_path = repo_dir / patch["file"]
    op = patch["op"]
    replacement = patch["replacement"]
    for k, v in params.items():
        replacement = replacement.replace(f"{{{k}}}", str(v))
    target = patch.get("target", "")

    if op == "append":
        file_path.parent.mkdir(parents=True, exist_ok=True)
        existing = file_path.read_text(encoding="utf-8") if file_path.exists() else ""
        file_path.write_text(existing + replacement, encoding="utf-8", newline="\n")
        return

    if not file_path.exists():
        raise FileNotFoundError(f"Patch target file does not exist: {file_path}")

    content = file_path.read_text(encoding="utf-8")
    if target not in content:
        raise ValueError(f"Patch target not found in {patch['file']}: {target!r}")

    if op == "replace":
        updated = content.replace(target, replacement, 1)
    elif op == "insert_after":
        updated = content.replace(target, target + replacement, 1)
    else:
        raise ValueError(f"Unsupported patch op: {op}")

    file_path.write_text(updated, encoding="utf-8", newline="\n")


def _refresh_lockfile(repo_dir: Path, patched_files: List[str]) -> None:
    """Rewrite package-lock.json when a recipe changed package.json.

    Without this, `npm ci` refuses to install the bumped dependency, and the
    benchmark fails at image build instead of at the injected fault.
    """
    if "package.json" not in patched_files or not (repo_dir / "package-lock.json").exists():
        return
    npm = shutil.which("npm")
    if npm is None:
        raise RuntimeError("npm is required on the host to update package-lock.json for this recipe")
    res = subprocess.run(
        [npm, "install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"],
        cwd=str(repo_dir), capture_output=True, text=True, check=False,
    )
    if res.returncode != 0:
        raise RuntimeError(f"npm could not update package-lock.json: {res.stderr.strip()[-500:]}")


def _extract_changed_lines(repo_dir: Path, sha: str) -> Dict[str, List[int]]:
    diff_out = _git(repo_dir, ["show", "--unified=0", "--format=", sha])
    lines_by_file: Dict[str, List[int]] = {}
    current_file: str | None = None

    for line in diff_out.splitlines():
        if line.startswith("+++ b/"):
            current_file = line[6:]
            lines_by_file.setdefault(current_file, [])
        elif line.startswith("@@ ") and current_file is not None:
            match = re.search(r"\+(\d+)(?:,(\d+))?", line)
            if match:
                start = int(match.group(1))
                count = int(match.group(2)) if match.group(2) is not None else 1
                if count == 0:
                    lines_by_file[current_file].append(start)
                else:
                    lines_by_file[current_file].extend(range(start, start + count))

    return lines_by_file


def _commit_with_timestamp(repo_dir: Path, message: str, ts: datetime.datetime, paths: List[str]) -> str:
    """Commit exactly `paths`. Nothing else in the working tree is staged, so
    bench artifacts such as .bench_history.json never enter a release commit."""
    ts_str = ts.strftime("%Y-%m-%dT%H:%M:%SZ")
    env = {
        "GIT_AUTHOR_NAME": FIXED_AUTHOR,
        "GIT_AUTHOR_EMAIL": FIXED_EMAIL,
        "GIT_AUTHOR_DATE": ts_str,
        "GIT_COMMITTER_NAME": FIXED_AUTHOR,
        "GIT_COMMITTER_EMAIL": FIXED_EMAIL,
        "GIT_COMMITTER_DATE": ts_str,
    }
    staged = sorted({p for p in paths if Path(p).name not in BENCH_ARTIFACTS})
    if staged:
        _git(repo_dir, ["add", "--", *staged], env=env)
    _git(repo_dir, ["commit", "-m", message, "--allow-empty"], env=env)
    return _git(repo_dir, ["rev-parse", "HEAD"])


def inject_fault(
    repo_dir: Path,
    base_ref: str,
    recipe_id: str | None,
    branch_name: str,
    params: Dict[str, Any] | None = None,
    extra_commits: int = 0,
    near_miss_files: List[str] | None = None,
    scenario_id: str | None = None,
) -> Dict[str, Any]:
    """scenario_id seeds the commit messages (see commit_messages.py); pass the
    manifest scenario id so subjects match manifest culprit_identifier. Without
    it the branch name is used as the seed."""
    _git(repo_dir, ["checkout", "-B", branch_name, base_ref])
    seed = scenario_id or branch_name

    release_commits: List[Dict[str, Any]] = []
    culprit_sha: str | None = None
    files_changed: List[str] = []
    lines_changed: Dict[str, List[int]] = {}
    ts_cursor = INJECT_BASE_TIME
    position = 0

    if recipe_id is not None:
        recipes = load_recipes()
        if recipe_id not in recipes:
            raise KeyError(f"Unknown recipe_id: {recipe_id}")
        recipe = recipes[recipe_id]
        merged_params = {**recipe.get("defaults", {}), **(params or {})}

        for patch in recipe["patches"]:
            _apply_patch(repo_dir, patch, merged_params)

        patched = recipe_files(recipe)
        _refresh_lockfile(repo_dir, patched)
        msg = commit_message(release_key(seed, position), patched)
        culprit_sha = _commit_with_timestamp(repo_dir, msg, ts_cursor, patched)
        lines_changed = _extract_changed_lines(repo_dir, culprit_sha)
        files_changed = sorted(lines_changed.keys())
        release_commits.append({
            "sha": culprit_sha,
            "message": msg,
            "is_culprit": True,
            "files": files_changed,
        })
        ts_cursor += datetime.timedelta(minutes=5)
        position += 1

    # Optional unrelated / near-miss commits for decoy or multi-suspect releases.
    # Their content and messages are neutral: nothing in them names their role.
    near_miss_list = near_miss_files or []
    for i in range(extra_commits):
        if i < len(near_miss_list) and (repo_dir / near_miss_list[i]).exists():
            rel = near_miss_list[i]
            target_file = repo_dir / rel
            existing = target_file.read_text(encoding="utf-8")
            comment_prefix = "#" if target_file.suffix == ".py" else "//"
            target_file.write_text(existing + f"\n{comment_prefix} note {i + 1}\n", encoding="utf-8", newline="\n")
        else:
            rel = "CHANGELOG.md"
            doc_file = repo_dir / rel
            existing = doc_file.read_text(encoding="utf-8") if doc_file.exists() else ""
            doc_file.write_text(existing + f"\n- Release note {i + 1}\n", encoding="utf-8", newline="\n")
        msg = commit_message(release_key(seed, position + i), [rel])

        sha = _commit_with_timestamp(repo_dir, msg, ts_cursor, [rel])
        changed = sorted(_extract_changed_lines(repo_dir, sha).keys())
        release_commits.append({
            "sha": sha,
            "message": msg,
            "is_culprit": False,
            "files": changed,
        })
        ts_cursor += datetime.timedelta(minutes=5)

    head_sha = _git(repo_dir, ["rev-parse", "HEAD"])
    return {
        "recipe_id": recipe_id,
        "base_ref": base_ref,
        "branch": branch_name,
        "culprit_commit_sha": culprit_sha,
        "head_sha": head_sha,
        "files_changed": files_changed,
        "lines_changed": lines_changed,
        "release_commits": release_commits,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Inject a single-commit fault into a demo app repo")
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--base-ref", default="main")
    parser.add_argument("--recipe", default=None)
    parser.add_argument("--branch", default="bench/injected")
    parser.add_argument("--params", default="{}")
    parser.add_argument("--extra-commits", type=int, default=0)
    parser.add_argument("--near-miss", nargs="*", default=[])
    parser.add_argument("--scenario-id", default=None, help="seed for commit messages (manifest scenario id)")
    args = parser.parse_args()

    result = inject_fault(
        repo_dir=args.repo,
        base_ref=args.base_ref,
        recipe_id=args.recipe,
        branch_name=args.branch,
        params=json.loads(args.params),
        extra_commits=args.extra_commits,
        near_miss_files=args.near_miss,
        scenario_id=args.scenario_id,
    )
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
