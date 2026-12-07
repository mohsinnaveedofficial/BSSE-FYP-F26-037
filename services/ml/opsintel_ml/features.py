"""Features for one (incident, commit) pair.

Every feature is documented in FEATURE_DOCS and in the README. Features that
need a stack frame are None (not 0) when the incident has no application
frames, so a ranker can tell "no evidence" from "evidence against".

Inputs are the ranker-visible parts of an example only: `incident` and
`candidates`. Labels are never read here.
"""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional, Set

from . import diffs, evidence
from .dataset import parse_time

FEATURE_DOCS: Dict[str, str] = {
    "frame_file_overlap":
        "0..1. Share of top application frames whose resolved repository file this commit changes. Each "
        "frame is weighted 1/(1+depth) * 1/(1+group_rank) (innermost frame of the top error group weighs most) "
        "and by the resolver's confidence (source map / exact 1.0, mapped build path 0.95, suffix 0.85, "
        "basename 0.6). Ambiguous frames count 0. None without frames.",
    "frame_files_matched": "Commit files that a top application frame resolved to (see evidence.resolve_frame_file).",
    "frame_files_ambiguous":
        "Candidate files of frames that resolve ambiguously, when this commit changes one of them. "
        "Ambiguous frames give no overlap credit; they are reported instead of guessed.",
    "touches_failing_function":
        "True if a changed line falls inside the span of the function containing the failing line "
        "(innermost application frame of the top error group). Without a known span, true if the hunk "
        "header or a changed line names the function. None without frames.",
    "failing_line_distance":
        "Lines from the failing line to the nearest changed line of this commit in the failing file "
        "(0 = the failing line itself changed). None if the commit does not touch that file or there is no frame.",
    "error_identifier_hits": "Number of distinct identifiers from the error messages found in added or removed lines.",
    "error_identifiers_matched": "Those identifiers.",
    "is_config_change": "Commit changes a configuration file (yaml/toml/ini, *.config.*, Dockerfile, compose, tsconfig).",
    "is_dependency_change": "Commit changes a dependency manifest or lockfile (package.json, requirements*.txt, lockfiles).",
    "is_migration": "Commit changes a database migration (same path rule as backend isMigrationPath).",
    "is_env_file": "Commit changes an environment file (.env, .env.*, *.env).",
    "is_tests_only": "Every changed file is a test file.",
    "is_docs_only": "Every changed file is documentation (markdown, rst, docs/, CHANGELOG, LICENSE).",
    "touches_application_source": "Commit changes application source (backend isApplicationSourceFile rule).",
    "lines_changed": "Added plus removed lines.",
    "files_changed": "Number of changed files.",
    "release_change_share": "lines_changed divided by all lines changed by the candidate commits.",
    "position_from_newest": "0 for the newest candidate, 1 for the next, and so on.",
    "relative_position": "position_from_newest / (candidates - 1); 0 newest, 1 oldest, 0 when only one.",
    "minutes_before_deploy": "Minutes from the commit's author time to the deploy. None if either is unknown.",
    "files_shared_with_other_commits": "How many of this commit's files are also changed by another candidate.",
    "shares_file_with_other_commit": "files_shared_with_other_commits > 0.",
    "msg_fix": "Commit message contains fix / fixes / fixed.",
    "msg_refactor": "Commit message contains refactor (and inflections).",
    "msg_bump": "Commit message contains bump / bumps / bumped.",
    "msg_housekeeping": "Commit message contains housekeeping.",
}

# --------------------------------------------------------------------------- #
# file classification
# --------------------------------------------------------------------------- #

_DEPENDENCY_FILES = {
    "package.json", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml",
    "pipfile", "pipfile.lock", "poetry.lock", "pyproject.toml", "setup.py", "setup.cfg",
    "go.mod", "go.sum", "gemfile", "gemfile.lock", "cargo.toml", "cargo.lock", "composer.json", "composer.lock",
    "pom.xml", "build.gradle", "uv.lock",
}
_MIGRATION_PATH = re.compile(r"(^|/)(migrations?|alembic/versions|prisma/migrations|db/migrate)(/|$)", re.IGNORECASE)
_TEST_PATH = re.compile(r"(^|/)(__tests__|tests?|spec)(/|\.|$)|[._-](spec|test)\.[^/]+$|(^|/)test_[^/]+\.py$", re.IGNORECASE)
_DOC_EXT = re.compile(r"\.(md|markdown|rst|adoc|txt)$", re.IGNORECASE)
_DOC_NAMES = {"changelog", "license", "licence", "readme", "authors", "contributing", "notice"}
_CONFIG_EXT = re.compile(r"\.(ya?ml|toml|ini|cfg|conf|properties)$", re.IGNORECASE)
_CONFIG_NAMES = re.compile(
    r"^(dockerfile|docker-compose[^/]*|compose\.ya?ml|tsconfig[^/]*\.json|nest-cli\.json|\.eslintrc[^/]*|"
    r"\.prettierrc[^/]*|jest\.config\.[^/]+|babel\.config\.[^/]+|webpack\.config\.[^/]+|[^/]+\.config\.[^/]+|"
    r"procfile|makefile)$",
    re.IGNORECASE,
)


def is_env_file(path: str) -> bool:
    name = path.replace("\\", "/").split("/")[-1].lower()
    return name == ".env" or name.startswith(".env.") or name.endswith(".env")


def is_dependency_file(path: str) -> bool:
    name = path.replace("\\", "/").split("/")[-1].lower()
    return name in _DEPENDENCY_FILES or bool(re.match(r"^requirements[^/]*\.(txt|in)$", name))


def is_migration_file(path: str) -> bool:
    return bool(_MIGRATION_PATH.search(path.replace("\\", "/")))


def is_test_file(path: str) -> bool:
    return bool(_TEST_PATH.search(path.replace("\\", "/")))


def is_doc_file(path: str) -> bool:
    p = path.replace("\\", "/")
    name = p.split("/")[-1].lower()
    stem = name.split(".")[0]
    if is_dependency_file(p):
        return False
    return bool(_DOC_EXT.search(name)) or stem in _DOC_NAMES or p.lower().startswith("docs/")


def is_config_file(path: str) -> bool:
    p = path.replace("\\", "/")
    name = p.split("/")[-1]
    if is_dependency_file(p) or is_env_file(p) or is_migration_file(p):
        return False
    return bool(_CONFIG_EXT.search(name)) or bool(_CONFIG_NAMES.match(name)) or p.startswith(".github/")


# --------------------------------------------------------------------------- #
# error-message identifiers
# --------------------------------------------------------------------------- #

_QUOTED = re.compile(r"""['"`]([A-Za-z_$][\w$.]*)['"`]""")
_DOTTED = re.compile(r"\b([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+)\b")
_TOKEN = re.compile(r"[A-Za-z_$][\w$]*")
_STOP = {
    "the", "and", "for", "not", "null", "undefined", "none", "true", "false", "error", "exception",
    "unhandled", "cannot", "read", "reading", "properties", "property", "object", "function", "type",
    "value", "is", "of", "in", "to", "a", "an", "at", "on", "no", "found", "failed", "missing",
}


def _is_code_like(tok: str) -> bool:
    if tok.lower() in _STOP or len(tok) < 2:
        return False
    return ("_" in tok or bool(re.search(r"[a-z][A-Z]", tok)) or bool(re.search(r"\d", tok))
            or (tok.isupper() and len(tok) > 2))


def error_identifiers(messages: List[str]) -> List[str]:
    """Property and variable names in error messages.

    Taken: quoted names ('notes', "ORDERS_SIGNING_KEY"), dotted paths
    (uuid.v7 and its parts), and bare tokens that look like code
    (snake_case, camelCase, ALL_CAPS, names with digits). Plain English
    words are not taken unless quoted.
    """
    found: Set[str] = set()
    for msg in messages:
        for m in _QUOTED.finditer(msg):
            found.add(m.group(1))
            found.update(p for p in m.group(1).split(".") if p)
        for m in _DOTTED.finditer(msg):
            found.add(m.group(1))
            found.update(p for p in m.group(1).split(".") if len(p) >= 2)
        for m in _TOKEN.finditer(msg):
            if _is_code_like(m.group(0)):
                found.add(m.group(0))
    return sorted(t for t in found if t.lower() not in _STOP and len(t) >= 2)


def _identifier_in(text: str, ident: str) -> bool:
    return re.search(r"(?<![\w$])" + re.escape(ident) + r"(?![\w$])", text) is not None


# --------------------------------------------------------------------------- #
# per-commit features
# --------------------------------------------------------------------------- #

def _commit_hunks(commit: Dict[str, Any]) -> Dict[str, List[Dict[str, Any]]]:
    return {f["filename"]: diffs.parse_patch(f.get("patch")) for f in commit.get("files") or []}


def _lines_changed(commit: Dict[str, Any]) -> int:
    total = 0
    for f in commit.get("files") or []:
        a, r = diffs.patch_line_counts(f.get("patch"))
        total += a + r
    return total


def _frame_weight(frame: Dict[str, Any]) -> float:
    return 1.0 / (1 + int(frame.get("depth") or 0)) / (1 + int(frame.get("group_rank") or 0))


def commit_features(incident: Dict[str, Any], candidates: List[Dict[str, Any]], index: int) -> Dict[str, Any]:
    commit = candidates[index]
    files = [f["filename"] for f in commit.get("files") or []]
    hunks = _commit_hunks(commit)
    frames = incident.get("top_app_frames") or []
    feats: Dict[str, Any] = {"sha": commit["sha"]}

    # stack frames ---------------------------------------------------------- #
    if frames:
        resolutions = resolve_frames(incident, candidates)
        file_set = set(files)
        total_w = sum(_frame_weight(f) for f in frames)
        hit_w = 0.0
        matched: Set[str] = set()
        ambiguous: Set[str] = set()
        for fr, res in zip(frames, resolutions):
            if res["status"] == "matched" and res["file"] in file_set:
                hit_w += _frame_weight(fr) * res["confidence"]
                matched.add(res["file"])
            elif res["status"] == "ambiguous" and file_set & set(res["candidates"]):
                ambiguous.update(res["candidates"])
        feats["frame_file_overlap"] = round(hit_w / total_w, 6) if total_w else 0.0
        feats["frame_files_matched"] = sorted(matched)
        feats["frame_files_ambiguous"] = sorted(ambiguous)
        feats["touches_failing_function"], feats["failing_line_distance"] = _failing_frame(
            frames[0], resolutions[0], file_set, hunks)
    else:
        feats["frame_file_overlap"] = None
        feats["frame_files_matched"] = []
        feats["frame_files_ambiguous"] = []
        feats["touches_failing_function"] = None
        feats["failing_line_distance"] = None

    # error identifiers ----------------------------------------------------- #
    messages = [g.get("message") or "" for g in incident.get("error_groups") or []][:3]
    idents = error_identifiers(messages)
    changed_text = [t for hs in hunks.values() for h in hs for _, t in h["added"] + h["removed"]]
    hits = sorted(i for i in idents if any(_identifier_in(t, i) for t in changed_text))
    feats["error_identifier_hits"] = len(hits)
    feats["error_identifiers_matched"] = hits

    # change type ------------------------------------------------------------ #
    feats["is_config_change"] = any(is_config_file(f) for f in files)
    feats["is_dependency_change"] = any(is_dependency_file(f) for f in files)
    feats["is_migration"] = any(is_migration_file(f) for f in files)
    feats["is_env_file"] = any(is_env_file(f) for f in files)
    feats["is_tests_only"] = bool(files) and all(is_test_file(f) for f in files)
    feats["is_docs_only"] = bool(files) and all(is_doc_file(f) for f in files)
    feats["touches_application_source"] = any(evidence.is_application_source_file(f) for f in files)

    # size --------------------------------------------------------------------- #
    lines = _lines_changed(commit)
    release_lines = sum(_lines_changed(c) for c in candidates)
    feats["lines_changed"] = lines
    feats["files_changed"] = len(files)
    feats["release_change_share"] = round(lines / release_lines, 6) if release_lines else 0.0

    # position and time --------------------------------------------------------- #
    n = len(candidates)
    feats["position_from_newest"] = index
    feats["relative_position"] = round(index / (n - 1), 6) if n > 1 else 0.0
    authored = parse_time(commit.get("authoredAt"))
    deploy = parse_time(incident.get("deploy_at"))
    feats["minutes_before_deploy"] = (
        round((deploy - authored).total_seconds() / 60.0, 2) if authored and deploy else None)

    # shared files -------------------------------------------------------------- #
    others: Set[str] = set()
    for j, c in enumerate(candidates):
        if j != index:
            others.update(f["filename"] for f in c.get("files") or [])
    shared = sum(1 for f in set(files) if f in others)
    feats["files_shared_with_other_commits"] = shared
    feats["shares_file_with_other_commit"] = shared > 0

    # message keywords ------------------------------------------------------------ #
    msg = (commit.get("message") or "").lower()
    feats["msg_fix"] = bool(re.search(r"\bfix(es|ed)?\b", msg))
    feats["msg_refactor"] = bool(re.search(r"\brefactor(s|ed|ing)?\b", msg))
    feats["msg_bump"] = bool(re.search(r"\bbump(s|ed)?\b", msg))
    feats["msg_housekeeping"] = bool(re.search(r"\bhousekeeping\b", msg))
    return feats


def repository_files(incident: Dict[str, Any], candidates: List[Dict[str, Any]]) -> List[str]:
    """Files frames are resolved against: the repository tree at the deployed
    sha when the dataset has it, else every file the candidates change (what
    the backend ranker has)."""
    tree = incident.get("repository_files")
    if tree:
        return list(tree)
    return sorted({f["filename"] for c in candidates for f in c.get("files") or []})


def resolve_frames(incident: Dict[str, Any], candidates: List[Dict[str, Any]],
                   repo_files: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    """evidence.resolve_frame_file for each top application frame (printed path, source map first)."""
    files = repo_files if repo_files is not None else repository_files(incident, candidates)
    cfg = evidence.merge_path_mapping(incident.get("path_mapping"))
    return [evidence.resolve_frame_file({"file": f.get("file") or f.get("repo_path") or "",
                                         "is_native": f.get("is_native"),
                                         "source_file": f.get("source_file")}, files, cfg)
            for f in incident.get("top_app_frames") or []]


def _failing_frame(frame: Dict[str, Any], resolution: Dict[str, Any], files: Set[str],
                   hunks: Dict[str, List[Dict[str, Any]]]):
    if resolution["status"] != "matched" or resolution["file"] not in files:
        return False, None
    target = resolution["file"]
    file_hunks = hunks.get(target) or []
    changed = [n for h in file_hunks for n in h["changed_new_lines"]]
    line = frame.get("line")
    distance = min(abs(n - int(line)) for n in changed) if (changed and line) else None
    span = frame.get("function_span")
    if span and changed:
        touches = any(span[0] <= n <= span[1] for n in changed)
    else:
        bare = re.split(r"[.#]", frame.get("function") or "")[-1]
        touches = bool(bare) and bare not in ("<anonymous>", "<module>") and any(
            _identifier_in(h["header"], bare) or any(_identifier_in(t, bare) for _, t in h["added"] + h["removed"])
            for h in file_hunks)
    return touches, distance


def example_features(incident: Dict[str, Any], candidates: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return [commit_features(incident, candidates, i) for i in range(len(candidates))]
