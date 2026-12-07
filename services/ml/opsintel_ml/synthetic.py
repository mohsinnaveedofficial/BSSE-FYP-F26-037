"""Synthetic examples for scenarios that are defined in bench/manifest.json but
have no saved run with an incident.

How an example is made (all offline, git only, no Docker, no traffic):
  1. Build the app's deterministic 35-commit history with
     bench/scripts/generate_history.py in a temporary directory.
  2. Apply the scenario's fault recipe with bench/injectors/inject_fault.py,
     including the extra and near-miss commits the manifest asks for.
  3. Candidates are the same commits the bench sends the backend: the last
     three history commits plus the injected release commits.
  4. For fault types that raise (CRASH_FAULT_TYPES) derive the expected error
     frame from the recipe: the culprit's first changed application file, the
     first added line in it, and the function enclosing that line. The error
     message is the literal the recipe throws, if any. The frame is written as
     a stack trace and parsed by the same evidence code as real logs.
     Latency, memory and silent faults get no frame, as a real incident would not.

Every synthetic example has synthetic=True, split "synthetic" and the
"synthetic" quality flag. They are evaluated and reported on their own and are
never placed in train or held-out.
"""
from __future__ import annotations

import datetime as dt
import importlib.util
import json
import re
import tempfile
from pathlib import Path
from types import ModuleType
from typing import Any, Dict, List, Optional, Tuple

from . import config, dataset, diffs, evidence

SYNTHETIC_SPLIT = "synthetic"
BASE_COMMITS_SENT = 3  # run_bench.py sends history["commits"][-3:] with the baseline deploy


def _load(name: str, path: Path) -> ModuleType:
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


def bench_tools(bench_dir: Path = config.BENCH_DIR) -> Tuple[ModuleType, ModuleType]:
    history = _load("opsintel_bench_generate_history", bench_dir / "scripts" / "generate_history.py")
    injector = _load("opsintel_bench_inject_fault", bench_dir / "injectors" / "inject_fault.py")
    return history, injector


_THROWN = re.compile(
    r"""(?:throw\s+new\s+(?P<js_type>[A-Za-z_$][\w$]*)\(\s*(?P<jq>['"`])(?P<js_msg>.*?)(?P=jq)\s*\)"""
    r"""|raise\s+(?P<py_type>[A-Za-z_][\w]*)\(\s*(?P<pq>['"])(?P<py_msg>.*?)(?P=pq)\s*\))"""
)


def thrown_error(recipe: Dict[str, Any], params: Dict[str, Any]) -> Optional[Tuple[str, str]]:
    """(error type, message) of the first literal the recipe throws or raises."""
    for patch in recipe["patches"]:
        text = patch["replacement"]
        for k, v in params.items():
            text = text.replace(f"{{{k}}}", str(v))
        m = _THROWN.search(text)
        if m:
            if m.group("js_type"):
                return m.group("js_type"), m.group("js_msg")
            return m.group("py_type"), m.group("py_msg")
    return None


def stack_text(language: str, error_type: str, message: str, repo_path: str, function: str, line: int) -> str:
    if language == "python":
        return "\n".join([
            "Traceback (most recent call last):",
            '  File "/usr/local/lib/python3.12/site-packages/starlette/routing.py", line 74, in app',
            "    response = await func(request)",
            f'  File "/app/{repo_path}", line {line}, in {function.split(".")[-1]}',
            "    <source line>",
            f"{error_type}: {message}",
        ])
    return "\n".join([
        f"{error_type}: {message}",
        f"    at {function} (/app/{repo_path}:{line}:13)",
        "    at /app/node_modules/@nestjs/core/router/router-execution-context.js:38:29",
        "    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)",
    ])


def _culprit_frame(repo: Path, culprit: Dict[str, Any], head_sha: str) -> Optional[Dict[str, Any]]:
    for f in culprit["files"]:
        if not evidence.is_application_source_file(f["filename"]):
            continue
        hunks = diffs.parse_patch(f.get("patch"))
        added = [n for h in hunks for n, _ in h["added"]]
        if not added:
            continue
        line = added[0]
        source = diffs.read_file_at(repo, head_sha, f["filename"]) or ""
        fn = diffs.enclosing_function(source, f["filename"], line)
        return {"repo_path": f["filename"], "line": line,
                "function": fn["name"] if fn else "<anonymous>"}
    return None


def build_synthetic_examples(manifest: Dict[str, Any], real_examples: List[Dict[str, Any]],
                             bench_dir: Path = config.BENCH_DIR) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    recipes = json.loads((bench_dir / "injectors" / "recipes.json").read_text(encoding="utf-8"))["recipes"]
    have_real = {e["meta"]["scenario_id"] for e in real_examples}
    todo: List[Dict[str, Any]] = []
    skipped: List[Dict[str, Any]] = []
    for sc in sorted(manifest["scenarios"], key=lambda s: s["id"]):
        sid = f"synthetic/{sc['id']}"
        if sc["id"] in have_real:
            continue
        if not sc.get("recipe_id"):
            skipped.append({"example_id": sid, "reason": f"no fault recipe ({sc['scenario_type']}); "
                                                         "nothing to derive a frame or culprit from"})
            continue
        if not sc.get("expected_detection", True):
            skipped.append({"example_id": sid, "reason": "scenario is not expected to raise an incident"})
            continue
        todo.append(sc)
    if not todo:
        return [], skipped

    history_mod, injector = bench_tools(bench_dir)
    examples: List[Dict[str, Any]] = []
    tmp = Path(tempfile.mkdtemp(prefix="opsintel-ml-synth-"))
    try:
        repos: Dict[str, Tuple[Path, Dict[str, Any]]] = {}
        for sc in todo:
            app = sc["app"]
            if app not in repos:
                repo = tmp / app
                history = history_mod.generate_app_history(app, repo)
                # The history file is untracked here; drop it so injected commits
                # do not contain it (it would mark the culprit, and its absolute
                # path would make shas machine-dependent).
                (repo / ".bench_history.json").unlink(missing_ok=True)
                repos[app] = (repo, history)
            repo, history = repos[app]
            recipe = recipes[sc["recipe_id"]]
            params = {**recipe.get("defaults", {}), **(sc.get("params") or {})}
            injection = injector.inject_fault(
                repo_dir=repo, base_ref="main", recipe_id=sc["recipe_id"], branch_name=f"synthetic/{sc['id']}",
                params=sc.get("params") or {}, extra_commits=sc.get("extra_commits", 0),
                near_miss_files=sc.get("near_miss_files") or [], scenario_id=sc["id"],
            )
            examples.append(_synthetic_example(sc, manifest, repo, history, injection, recipe, params))
    finally:
        history_mod._remove_tree(tmp)
    return examples, skipped


def _synthetic_example(sc: Dict[str, Any], manifest: Dict[str, Any], repo: Path, history: Dict[str, Any],
                       injection: Dict[str, Any], recipe: Dict[str, Any], params: Dict[str, Any]) -> Dict[str, Any]:
    app = manifest["apps"][sc["app"]]
    shas = [c["sha"] for c in history["commits"][-BASE_COMMITS_SENT:]] + \
           [c["sha"] for c in injection["release_commits"]]
    candidates = []
    for sha in shas:
        commit = diffs.read_commit(repo, sha)
        commit["files"] = sorted(dataset.strip_artifacts(commit["files"]), key=lambda f: f["filename"])
        commit["diff_source"] = "synthetic_injection"
        candidates.append(commit)
    candidates = dataset.order_candidates(candidates)
    culprit_sha = injection["culprit_commit_sha"]
    culprit = next(c for c in candidates if c["sha"] == culprit_sha)
    newest = max(dataset.parse_time(c["authoredAt"]) for c in candidates)
    deploy_at = newest + dt.timedelta(minutes=15)
    start = deploy_at + dt.timedelta(seconds=30)
    flags = ["synthetic"]

    groups: List[Dict[str, Any]] = []
    frame = _culprit_frame(repo, culprit, injection["head_sha"]) if sc["fault_type"] in config.CRASH_FAULT_TYPES else None
    if frame:
        thrown = thrown_error(recipe, params)
        if thrown:
            error_type, message = thrown
        else:
            error_type = "TypeError" if sc["fault_type"] == "null_deref" else "Error"
            message = f"synthetic {sc['fault_type']} (message not derivable from the recipe)"
            flags.append("synthetic_generic_message")
        language = "python" if app["stack"] == "fastapi" else "node"
        stack = stack_text(language, error_type, message, frame["repo_path"], frame["function"], frame["line"])
        line = json.dumps({"level": 50, "msg": f"Unhandled exception: {message}",
                           "err": {"message": message, "stack": stack, "type": error_type}})
        parsed = evidence.parse_log_entry(line)
        assert parsed is not None
        groups.append({
            "fingerprint": parsed["fingerprint"], "error_type": parsed["error_type"], "message": parsed["message"],
            "count": 20, "is_new": True, "first_seen": dataset.iso(start),
            "frames": [dataset._frame_view(f) for f in parsed["frames"][:8]], "sample_stack_trace": stack,
        })
        flags.append("frame_derived_from_recipe")
    else:
        flags.append("no_stack_frames")
    frames = dataset.top_app_frames(groups)
    tree = diffs.list_tree(repo, injection["head_sha"])
    dataset.attach_function_spans(frames, repo, injection["head_sha"], tree)
    release_files = [f["filename"] for c in candidates if c["sha"] in {r["sha"] for r in injection["release_commits"]}
                     for f in c["files"]]
    return {
        "example_id": f"synthetic/{sc['id']}",
        "synthetic": True,
        "meta": {
            "scenario_id": sc["id"], "run_id": None, "app": sc["app"], "repository": app["github_repo_full_name"],
            "fault_type": sc["fault_type"], "scenario_type": sc["scenario_type"], "difficulty": sc["difficulty"],
            "split": SYNTHETIC_SPLIT, "bench_dataset_version": manifest.get("dataset_version"),
            "quality_flags": sorted(set(flags)),
        },
        "incident": {
            "deploy_at": dataset.iso(deploy_at), "detected_at": None, "start_time": dataset.iso(start),
            "affected_endpoint": None, "error_groups": groups, "top_app_frames": frames,
            "repository_files": tree,
            "fingerprints": [g["fingerprint"] for g in groups], "cause_hints": None,
            "no_application_source_changes": not any(evidence.is_application_source_file(f) for f in release_files),
        },
        "candidates": candidates,
        "label": {
            "culprit_sha": culprit_sha, "label_source": "synthetic_injection", "culprit_in_candidates": True,
            "existing_ranker_culprit_rank": None, "existing_ranker_order": None,
        },
    }
