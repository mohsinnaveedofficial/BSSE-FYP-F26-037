"""Turn saved bench runs into attribution examples and write a versioned dataset.

One example per saved scenario run that produced an incident:

  meta       scenario id, run id, app, repository, fault type, scenario type,
             difficulty, split, quality flags. Never shown to rankers.
  incident   evidence the backend had at incident time: error groups with
             fingerprints and frames, top application frames, start time,
             affected endpoint, cause hints. Shown to rankers.
  candidates the commits the backend ranked for that release, in the shape of
             the backend Commit entity, newest first. Shown to rankers.
  label      ground-truth culprit sha, or "none" for infrastructure scenarios,
             plus where the existing backend ranker put it. Never shown to rankers.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from . import config, diffs, evidence

ERROR_LEVELS = {"50", "60", "error", "fatal", "critical"}
SPLIT_FROM_MANIFEST = {"train": "train", "test": "held_out"}
CODE_FREE_SCENARIO_TYPES = {"infrastructure", "decoy"}


# --------------------------------------------------------------------------- #
# helpers
# --------------------------------------------------------------------------- #

def load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def parse_time(value: Optional[str]) -> Optional[dt.datetime]:
    if not value:
        return None
    v = value.strip().replace("Z", "+00:00")
    try:
        t = dt.datetime.fromisoformat(v)
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)


def iso(t: Optional[dt.datetime]) -> Optional[str]:
    return None if t is None else t.astimezone(dt.timezone.utc).isoformat().replace("+00:00", "Z")


def load_manifest(bench_dir: Path = config.BENCH_DIR) -> Dict[str, Any]:
    return load_json(bench_dir / "manifest.json")


def repository_splits(manifest: Dict[str, Any]) -> Dict[str, str]:
    """repository full name -> "train" | "held_out", from the manifest apps."""
    out: Dict[str, str] = {}
    for app in manifest["apps"].values():
        repo = app["github_repo_full_name"]
        split = SPLIT_FROM_MANIFEST[app["split"]]
        if out.get(repo, split) != split:
            raise ValueError(f"repository {repo} is assigned to two splits")
        out[repo] = split
    return out


def strip_artifacts(files: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return [f for f in files if f["filename"].split("/")[-1] not in config.BENCH_ARTIFACT_FILES]


# --------------------------------------------------------------------------- #
# commits from saved git copies
# --------------------------------------------------------------------------- #

class CommitSource:
    """Finds commit data in the git working copies saved under bench/results."""

    def __init__(self, results_dir: Path):
        self.repos = sorted(p.parent for p in results_dir.glob("*/work/*/.git"))
        self._index: Optional[Dict[Tuple[str, str], List[Tuple[Path, str]]]] = None
        self._cache: Dict[Tuple[str, str], Dict[str, Any]] = {}

    def _subject_index(self) -> Dict[Tuple[str, str], List[Tuple[Path, str]]]:
        if self._index is None:
            self._index = {}
            for repo in self.repos:
                app = repo.name
                for sha, subject in diffs.list_commits(repo):
                    self._index.setdefault((app, subject), []).append((repo, sha))
        return self._index

    def _read(self, repo: Path, sha: str) -> Dict[str, Any]:
        key = (str(repo), sha)
        if key not in self._cache:
            self._cache[key] = diffs.read_commit(repo, sha)
        return json.loads(json.dumps(self._cache[key]))

    def find(self, app: str, sha: str, preferred: Optional[Path], message: str,
             expected_files: Optional[List[str]]) -> Tuple[Optional[Dict[str, Any]], str, Optional[str]]:
        """Return (commit, diff_source, equivalent_sha).

        diff_source is "run_repo" (this run's own git copy), "other_saved_repo"
        (same sha in another run's copy; base history is deterministic),
        "equivalent_commit" (same app, subject and files in another copy; the
        injector is deterministic, only the sha differs), or "unavailable".
        """
        order = ([preferred] if preferred else []) + [r for r in self.repos if r != preferred and r.name == app]
        for repo in order:
            if diffs.has_commit(repo, sha):
                source = "run_repo" if repo == preferred else "other_saved_repo"
                return self._read(repo, sha), source, None
        subject = message.split("\n")[0].strip()
        wanted = sorted(f for f in (expected_files or []) if f.split("/")[-1] not in config.BENCH_ARTIFACT_FILES)
        for repo, other_sha in self._subject_index().get((app, subject), []):
            commit = self._read(repo, other_sha)
            files = sorted(f["filename"] for f in strip_artifacts(commit["files"]))
            if expected_files is None or files == wanted:
                equivalent = commit["sha"]
                commit["sha"] = sha
                return commit, "equivalent_commit", equivalent
        return None, "unavailable", None


# --------------------------------------------------------------------------- #
# incident evidence
# --------------------------------------------------------------------------- #

def loki_error_events(snapshot: Dict[str, Any]) -> List[Tuple[dt.datetime, str, Dict[str, str]]]:
    events = []
    for stream in ((snapshot.get("data") or {}).get("result") or []):
        labels = stream.get("stream") or {}
        if str(labels.get("level", "")).lower() not in ERROR_LEVELS:
            continue
        for ts, line in stream.get("values") or []:
            t = dt.datetime.fromtimestamp(int(ts) / 1e9, tz=dt.timezone.utc)
            events.append((t, line, labels))
    events.sort(key=lambda e: (e[0], e[1]))
    return events


def group_errors(post: List[Tuple[dt.datetime, str]], baseline: List[Tuple[dt.datetime, str]]) -> List[Dict[str, Any]]:
    """Fingerprint groups ordered like ErrorGroupingService: new first, then count."""
    baseline_fps = set()
    for _, line in baseline:
        parsed = evidence.parse_log_entry(line)
        if parsed:
            baseline_fps.add(parsed["fingerprint"])
    groups: Dict[str, Dict[str, Any]] = {}
    for t, line in post:
        parsed = evidence.parse_log_entry(line)
        if not parsed:
            continue
        g = groups.get(parsed["fingerprint"])
        if g is None:
            groups[parsed["fingerprint"]] = {
                "fingerprint": parsed["fingerprint"],
                "error_type": parsed["error_type"],
                "message": parsed["message"],
                "count": 1,
                "is_new": parsed["fingerprint"] not in baseline_fps,
                "first_seen": iso(t),
                "frames": [_frame_view(f) for f in parsed["frames"][:8]],
                "sample_stack_trace": parsed["stack_trace"] if parsed["frames"] else None,
            }
        else:
            g["count"] += 1
    return sorted(groups.values(), key=lambda g: (not g["is_new"], -g["count"], g["fingerprint"]))


def _frame_view(f: Dict[str, Any]) -> Dict[str, Any]:
    return {"file": f["file"], "function": f["function"], "line": f.get("line"),
            "repo_path": f.get("repo_path"), "is_app": f["is_app"], "is_native": f["is_native"]}


def top_app_frames(groups: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    out = []
    for rank, g in enumerate(groups[: config.TOP_ERROR_GROUPS]):
        app = [f for f in g["frames"] if f["is_app"] and not f["is_native"]]
        for depth, f in enumerate(app[: config.TOP_APP_FRAMES_PER_GROUP]):
            out.append({**f, "depth": depth, "group_rank": rank, "fingerprint": g["fingerprint"],
                        "function_span": None})
    return out


def attach_function_spans(frames: List[Dict[str, Any]], repo: Optional[Path], head_sha: Optional[str],
                          known_files: List[str]) -> None:
    """Add the span of the function containing each frame's line, read at the deployed sha."""
    if repo is None or head_sha is None:
        return
    for f in frames:
        if not f.get("line"):
            continue
        res = evidence.resolve_frame_file(
            {"file": f.get("file") or f.get("repo_path") or "", "is_native": f.get("is_native"),
             "source_file": f.get("source_file")}, known_files) if known_files else None
        if res is not None and res["status"] == "ambiguous":
            continue  # do not guess which file the line belongs to
        path = res["file"] if res is not None and res["status"] == "matched" else f.get("repo_path")
        if not path:
            continue
        source = diffs.read_file_at(repo, head_sha, path)
        if source is None:
            continue
        fn = diffs.enclosing_function(source, path, int(f["line"]))
        if fn:
            f["function_span"] = [fn["start"], fn["end"]]
            f["function_span_name"] = fn["name"]


def endpoint_from_prometheus(snapshot: Dict[str, Any], deploy_at: dt.datetime) -> Optional[str]:
    """Route with the largest rise in 5xx rate after the deploy (counts per sample)."""
    series = (((snapshot.get("http_requests_total") or {}).get("data") or {}).get("result")) or []
    t0 = deploy_at.timestamp()
    deltas: Dict[str, float] = {}
    for s in series:
        m = s.get("metric") or {}
        if not str(m.get("status_code", "")).startswith("5") or not m.get("route"):
            continue
        pre = [float(v) for t, v in s.get("values") or [] if float(t) < t0]
        post = [float(v) for t, v in s.get("values") or [] if float(t) >= t0]
        if not post:
            continue
        # http_requests_total holds increase() per step; compare mean levels.
        rise = sum(post) / len(post) - (sum(pre) / len(pre) if pre else 0.0)
        deltas[m["route"]] = deltas.get(m["route"], 0.0) + rise
    positive = [(r, d) for r, d in deltas.items() if d > 0]
    if not positive:
        return None
    return sorted(positive, key=lambda x: (-x[1], x[0]))[0][0]


def cause_hints_view(hints: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not hints:
        return None
    feats = hints.get("features") or {}
    return {
        "verdict": hints.get("verdict"),
        "code_score": hints.get("codeScore"),
        "features": {k: {"direction": v.get("direction"), "weight": v.get("weight"), "note": v.get("note")}
                     for k, v in sorted(feats.items())},
    }


def no_app_source_from_hints(hints: Optional[Dict[str, Any]]) -> Optional[bool]:
    feat = ((hints or {}).get("features") or {}).get("noApplicationSourceChanges")
    if not feat or feat.get("direction") in (None, "UNKNOWN"):
        return None
    return feat.get("direction") == "NOT_CODE"


# --------------------------------------------------------------------------- #
# real examples
# --------------------------------------------------------------------------- #

def _scenario_index(manifest: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    return {s["id"]: s for s in manifest["scenarios"]}


def build_real_examples(results_dir: Path, manifest: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    scenarios = _scenario_index(manifest)
    splits = repository_splits(manifest)
    source = CommitSource(results_dir)
    examples: List[Dict[str, Any]] = []
    skipped: List[Dict[str, Any]] = []
    for result_path in sorted(results_dir.glob("*/scenarios/*/result.json")):
        scenario_dir = result_path.parent
        run_dir = scenario_dir.parent.parent
        run_id = run_dir.name
        result = load_json(result_path)
        sid = result["scenario_id"]
        ref = f"{run_id}/{sid}"
        if not result.get("detected") or not result.get("incident_id"):
            skipped.append({"example_id": ref, "reason": "no incident was created, nothing to attribute"})
            continue
        suspects = result.get("suspects") or []
        if not suspects:
            skipped.append({"example_id": ref, "reason": "incident has no candidate commits"})
            continue
        scenario = scenarios.get(sid)
        if scenario is None:
            skipped.append({"example_id": ref, "reason": "scenario not in bench manifest"})
            continue
        examples.append(_real_example(run_dir, scenario_dir, result, scenario, manifest, splits, source))
    return examples, skipped


def _real_example(run_dir: Path, scenario_dir: Path, result: Dict[str, Any], scenario: Dict[str, Any],
                  manifest: Dict[str, Any], splits: Dict[str, str], source: CommitSource) -> Dict[str, Any]:
    app_id = result["app"]
    app = manifest["apps"][app_id]
    repository = app["github_repo_full_name"]
    flags: List[str] = []
    run_repo = run_dir / "work" / app_id
    run_repo = run_repo if (run_repo / ".git").exists() else None

    # candidates ----------------------------------------------------------- #
    fault_files = {c["sha"]: c.get("files") for c in result.get("fault_commits") or []}
    candidates = []
    for s in result["suspects"]:
        commit, diff_source, equivalent = source.find(
            app_id, s["sha"], run_repo, s.get("message") or "", fault_files.get(s["sha"]))
        if commit is None:
            commit = {"sha": s["sha"], "message": s.get("message") or "", "authorName": s.get("author"),
                      "authorEmail": None, "authoredAt": None, "htmlUrl": None,
                      "files": [{"filename": f, "status": "modified", "patch": None, "truncated": True}
                                for f in fault_files.get(s["sha"]) or []]}
        commit["files"] = sorted(strip_artifacts(commit["files"]), key=lambda f: f["filename"])
        commit["diff_source"] = diff_source
        if equivalent:
            commit["equivalent_sha"] = equivalent
        candidates.append(commit)
    saved_order = [c["sha"] for c in candidates]
    candidates = order_candidates(candidates)
    if [c["sha"] for c in candidates] != saved_order:
        flags.append("candidate_order_differs_from_saved_suspects")
    sources = {c["diff_source"] for c in candidates}
    if "equivalent_commit" in sources:
        flags.append("diff_from_equivalent_commit")
    if "unavailable" in sources:
        flags.append("diff_unavailable_for_some_commits")
    if len(candidates) == 1:
        flags.append("single_candidate")

    # incident evidence ---------------------------------------------------- #
    timestamps = result.get("timestamps") or {}
    deploy_at = parse_time(result.get("deploy_at"))
    post_end = parse_time(timestamps.get("post_traffic_ended_at")) or parse_time(result.get("completed_at"))
    detected_at = parse_time(timestamps.get("first_matching_incident_observed_at"))
    if detected_at is None and deploy_at and result.get("detection_latency_s") is not None:
        detected_at = deploy_at + dt.timedelta(seconds=float(result["detection_latency_s"]))
    loki_path = scenario_dir / "loki_snapshot.json"
    events = loki_error_events(load_json(loki_path)) if loki_path.exists() else []
    if not loki_path.exists():
        flags.append("no_log_snapshot")
    post = [(t, line) for t, line, _ in events if deploy_at and t >= deploy_at and (post_end is None or t <= post_end)]
    baseline = [(t, line) for t, line, _ in events if deploy_at and t < deploy_at]
    groups = group_errors(post, baseline)
    frames = top_app_frames(groups)
    if not frames:
        flags.append("no_stack_frames")
    # Resolve frames against the repository tree at the deployed sha when this
    # run kept its git copy; otherwise only the candidates' files are known.
    tree = diffs.list_tree(run_repo, result["head_sha"]) if run_repo and result.get("head_sha") else None
    all_files = tree or sorted({f["filename"] for c in candidates for f in c["files"]})
    attach_function_spans(frames, run_repo, result.get("head_sha"), all_files)

    hints = result.get("cause_hints")
    if not hints:
        flags.append("no_cause_hints")
    endpoint = None
    ec = ((hints or {}).get("features") or {}).get("endpointConcentration") or {}
    if (ec.get("detail") or {}).get("topRoute"):
        endpoint = ec["detail"]["topRoute"]
    else:
        prom = scenario_dir / "prometheus_snapshot.json"
        if prom.exists() and deploy_at:
            endpoint = endpoint_from_prometheus(load_json(prom), deploy_at)
    if not result.get("detection_correlation"):
        flags.append("release_sha_not_correlated")
    first_new = next((g["first_seen"] for g in sorted(groups, key=lambda g: g["first_seen"]) if g["is_new"]), None)
    first_any = min((g["first_seen"] for g in groups), default=None)

    # label ---------------------------------------------------------------- #
    if scenario["scenario_type"] in CODE_FREE_SCENARIO_TYPES:
        culprit = config.NO_CODE_CULPRIT
    else:
        culprit = result.get("culprit_commit_sha") or next(
            (c["sha"] for c in result.get("fault_commits") or [] if c.get("is_culprit")), None)
        if culprit is None:
            raise ValueError(f"{run_dir.name}/{result['scenario_id']}: code scenario without a culprit sha")
    label_source = "run_result"
    ident = scenario.get("culprit_identifier")
    if ident and culprit != config.NO_CODE_CULPRIT:
        matches = [c["sha"] for c in candidates
                   if c["message"].split("\n")[0].strip() == ident["subject"]
                   and sorted(f["filename"] for f in c["files"]) == sorted(ident["files"])]
        if matches:
            if matches != [culprit]:
                raise ValueError(f"{run_dir.name}/{result['scenario_id']}: manifest culprit_identifier "
                                 f"matches {matches}, run result says {culprit}")
            label_source = "manifest_identifier"
        else:
            # Runs made before commit messages were de-leaked use other subjects.
            flags.append("label_from_run_result")
    sha_order = [c["sha"] for c in result["suspects"]]
    existing_rank = sha_order.index(culprit) + 1 if culprit in sha_order else None

    return {
        "example_id": f"{run_dir.name}/{result['scenario_id']}",
        "synthetic": False,
        "meta": {
            "scenario_id": result["scenario_id"],
            "run_id": run_dir.name,
            "app": app_id,
            "repository": repository,
            "fault_type": scenario["fault_type"],
            "scenario_type": scenario["scenario_type"],
            "difficulty": scenario["difficulty"],
            "split": splits[repository],
            "bench_dataset_version": (result.get("metadata") or {}).get("dataset_version"),
            "quality_flags": sorted(set(flags)),
        },
        "incident": {
            "deploy_at": iso(deploy_at),
            "detected_at": iso(detected_at),
            "start_time": first_new or first_any or iso(deploy_at),
            "affected_endpoint": endpoint,
            "error_groups": groups[: config.TOP_ERROR_GROUPS * 2],
            "top_app_frames": frames,
            "repository_files": tree,
            "fingerprints": [g["fingerprint"] for g in groups],
            "cause_hints": cause_hints_view(hints),
            "no_application_source_changes": no_app_source_from_hints(hints),
        },
        "candidates": candidates,
        "label": {
            "culprit_sha": culprit,
            "label_source": label_source,
            "culprit_in_candidates": culprit == config.NO_CODE_CULPRIT or culprit in sha_order,
            "existing_ranker_culprit_rank": existing_rank,
            "existing_ranker_order": sha_order,
        },
    }


def order_candidates(candidates: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Newest first by authoredAt, as the backend loads them; ties keep input order."""
    indexed = list(enumerate(candidates))
    far_past = dt.datetime(1970, 1, 1, tzinfo=dt.timezone.utc)
    indexed.sort(key=lambda p: (-(parse_time(p[1].get("authoredAt")) or far_past).timestamp(), p[0]))
    return [c for _, c in indexed]


# --------------------------------------------------------------------------- #
# dataset files
# --------------------------------------------------------------------------- #

def dumps(obj: Any) -> str:
    return json.dumps(obj, sort_keys=True, ensure_ascii=True, separators=(",", ":"))


def check_no_leakage(examples: List[Dict[str, Any]]) -> None:
    """Raise if a repository appears in train and held-out, or a synthetic example is held out."""
    by_split: Dict[str, set] = {}
    for ex in examples:
        split = ex["meta"]["split"]
        if ex["synthetic"] and split == "held_out":
            raise ValueError(f"synthetic example {ex['example_id']} is in the held-out split")
        by_split.setdefault(split, set()).add(ex["meta"]["repository"])
    overlap = by_split.get("train", set()) & by_split.get("held_out", set())
    if overlap:
        raise ValueError(f"repositories in both train and held_out: {sorted(overlap)}")


def write_dataset(out_root: Path, real: List[Dict[str, Any]], synthetic: List[Dict[str, Any]],
                  skipped: List[Dict[str, Any]], synthetic_skipped: List[Dict[str, Any]],
                  manifest: Dict[str, Any]) -> Dict[str, Any]:
    check_no_leakage(real + synthetic)
    out_dir = out_root / f"v{config.DATASET_VERSION}"
    out_dir.mkdir(parents=True, exist_ok=True)
    files = {"real.jsonl": real, "synthetic.jsonl": synthetic}
    hashes = {}
    for name, rows in files.items():
        text = "".join(dumps(r) + "\n" for r in sorted(rows, key=lambda r: r["example_id"]))
        (out_dir / name).write_text(text, encoding="utf-8", newline="\n")
        hashes[name] = hashlib.sha256(text.encode("utf-8")).hexdigest()
    content_hash = hashlib.sha256("".join(hashes[k] for k in sorted(hashes)).encode()).hexdigest()

    def counts(rows: List[Dict[str, Any]], key: str) -> Dict[str, int]:
        out: Dict[str, int] = {}
        for r in rows:
            out[r["meta"][key]] = out.get(r["meta"][key], 0) + 1
        return dict(sorted(out.items()))

    n_real = len(real)
    meta = {
        "dataset": "opsintel-attribution",
        "dataset_version": config.DATASET_VERSION,
        "content_sha256": content_hash,
        "files": hashes,
        "bench_dataset_version": manifest.get("dataset_version"),
        "bench_manifest_sha256": hashlib.sha256(
            (config.BENCH_DIR / "manifest.json").read_bytes()).hexdigest(),
        "real_examples": n_real,
        "real_distinct_scenarios": len({r["meta"]["scenario_id"] for r in real}),
        "synthetic_examples": len(synthetic),
        "indicative_only": n_real < config.MIN_REAL_EXAMPLES_FOR_CLAIMS,
        "min_real_examples_for_claims": config.MIN_REAL_EXAMPLES_FOR_CLAIMS,
        "real_by_split": counts(real, "split"),
        "real_by_repository": counts(real, "repository"),
        "synthetic_by_repository": counts(synthetic, "repository"),
        "split_rule": "by repository from bench/manifest.json apps (train -> train, test -> held_out); "
                      "synthetic examples are in their own 'synthetic' split and never held out",
        "repository_splits": repository_splits(manifest),
        "excluded_bench_artifacts": sorted(config.BENCH_ARTIFACT_FILES),
        "skipped_runs": sorted(skipped, key=lambda s: s["example_id"]),
        "skipped_synthetic_scenarios": sorted(synthetic_skipped, key=lambda s: s["example_id"]),
    }
    (out_dir / "dataset_manifest.json").write_text(
        json.dumps(meta, indent=2, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
    return meta


def read_dataset(path: Path) -> Tuple[Dict[str, Any], List[Dict[str, Any]], List[Dict[str, Any]]]:
    """(dataset manifest, real examples, synthetic examples) from a version directory."""
    meta = load_json(path / "dataset_manifest.json")

    def rows(name: str) -> List[Dict[str, Any]]:
        p = path / name
        if not p.exists():
            return []
        return [json.loads(line) for line in p.read_text(encoding="utf-8").splitlines() if line.strip()]

    return meta, rows("real.jsonl"), rows("synthetic.jsonl")
