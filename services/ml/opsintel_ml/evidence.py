"""Python port of the backend's incident evidence code.

Ported from backend/src/incidents:
  - fingerprint/message-normalizer.ts   normalize_message, first_message_line
  - fingerprint/fingerprint.ts          normalize_function_name, compute_fingerprint
  - stack-trace/*.ts                    parse_stack_trace (Node and Python, primary error only)
  - stack-trace/path-mapper.ts          normalize_repo_path, file_key, match_frame_to_files
  - analyzer/error-grouping.service.ts  parse_log_entry
  - detection/cause-hints.ts            is_application_source_file

The port keeps the backend's names and behaviour so fingerprints and file
matches computed offline are the ones the backend would compute. Parity is
checked against tests/fixtures/backend_golden.json, which is generated from the
TypeScript code. Simplifications: error chains (`[cause]`, "During handling")
are not followed and source maps are not applied; only the primary error is
parsed.
"""
from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Dict, List, Optional

FINGERPRINT_VERSION = 1
DEFAULT_FINGERPRINT_FRAMES = 3

_A = re.ASCII
_AI = re.ASCII | re.IGNORECASE

# --------------------------------------------------------------------------- #
# message normalizer
# --------------------------------------------------------------------------- #

_URL = re.compile(r"\b(https?://[^/\s'\")\]]+)(?:/[^\s'\")\]]*)?", _A)


def normalize_message(message: str, max_length: int = 240) -> str:
    """Replace ids, numbers, hashes, paths and timestamps with placeholders."""
    s = message.lower()
    s = re.sub(r"\b\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:z|[+-]\d{2}:?\d{2})?", ":ts", s, flags=_A)
    s = re.sub(r"\b\d{4}-\d{2}-\d{2}\b", ":ts", s, flags=_A)
    s = re.sub(r"\b\d{1,2}:\d{2}:\d{2}(?:[.,]\d+)?\b", ":ts", s, flags=_A)
    s = re.sub(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", ":uuid", s, flags=_A)
    s = _URL.sub(lambda m: re.sub(r":\d+$", "", m.group(1)) + "/:path", s)
    s = re.sub(r"\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b", ":email", s, flags=_A)
    s = re.sub(r"\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b", ":ip", s, flags=_A)
    s = re.sub(r"\b0x[0-9a-f]+\b", ":hex", s, flags=_A)
    s = re.sub(r"\b[0-9a-f]{16,}\b", ":hash", s, flags=_A)
    s = re.sub(r"\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,15}\b", ":hash", s, flags=_A)
    s = re.sub(r"(?:[a-z]:)?(?:[\\/][\w.@~+-]+){2,}[\\/]?", ":path", s, flags=_A)
    s = re.sub(
        r"\b\d+(?:[.,]\d+)*(?:\s?(?:ms|s|sec|secs|seconds|min|minutes|kb|mb|gb|b|%))?(?![a-z0-9_-])",
        ":num", s, flags=_A,
    )
    s = re.sub(r"\b(?=[a-z0-9_-]*\d)[a-z0-9]+(?:[_-][a-z0-9]+)*\b", ":id", s, flags=_A)
    s = re.sub(r"\s+", " ", s).strip()
    return s[:max_length]


def first_message_line(message: str) -> str:
    for line in message.split("\n"):
        if line.strip():
            return line.strip()
    return ""


# --------------------------------------------------------------------------- #
# frame utilities
# --------------------------------------------------------------------------- #

_LIBRARY_PATTERNS = [re.compile(p, re.IGNORECASE) for p in (
    r"(^|[\\/])node_modules[\\/]",
    r"^node:",
    r"^internal[\\/]",
    r"(^|[\\/])\.pnpm[\\/]",
    r"(^|[\\/])(site|dist)-packages[\\/]",
    r"[\\/]lib[\\/]python\d(\.\d+)?[\\/]",
    r"[\\/]python\d(\.\d+)?[\\/](lib|site-packages)[\\/]",
    r"^<frozen ",
    r"^webpack[\\/](bootstrap|runtime)",
    r"^webpack-internal:///\./node_modules",
    r"^webpack://[^/]*/(\./)?node_modules",
)]
_NATIVE_FILES = re.compile(r"^(<anonymous>|native|<native>|<string>|<stdin>|<unknown>|\?)$", re.IGNORECASE)


def is_native_file(file: str) -> bool:
    return not file or bool(_NATIVE_FILES.match(file)) or file.startswith("<frozen ")


def is_library_path(file: str, language: str) -> bool:
    if not file or is_native_file(file):
        return True
    if any(p.search(file) for p in _LIBRARY_PATTERNS):
        return True
    return language == "python" and bool(re.search(r"[\\/]lib[\\/]python", file, re.IGNORECASE))


def _clean_trace_text(text: str) -> str:
    t = re.sub(r"\r\n?", "\n", text)
    t = re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", t)
    if "\n" not in t and re.search(r"\\n\s*(at |File \")", t):
        t = t.replace("\\n", "\n").replace("\\t", "\t")
    t = re.sub(r"^\s*\n+", "", t)
    return t.rstrip()


# --------------------------------------------------------------------------- #
# path mapping
# --------------------------------------------------------------------------- #

DEFAULT_BUILD_ROOTS = [
    "/usr/src/app/", "/home/node/app/", "/home/app/", "/opt/app/", "/srv/app/",
    "/var/task/", "/var/www/", "/workspace/", "/workspaces/", "/github/workspace/",
    "/app/", "/code/",
]
_BUILD_DIRS = {"dist", "build", "out", "lib", "compiled", ".next"}
_SOURCE_DIRS = {"src", "source"}
_SOURCE_ANCHORS = _BUILD_DIRS | _SOURCE_DIRS
_EXTENSION = re.compile(r"\.(?:d\.ts|tsx|jsx|mts|cts|mjs|cjs|ts|js|pyc|pyi|py|map)$", re.IGNORECASE)


def _collapse_dots(path: str) -> str:
    absolute = path.startswith("/")
    out: List[str] = []
    for seg in path.split("/"):
        if not seg or seg == ".":
            continue
        if seg == "..":
            if out:
                out.pop()
            continue
        out.append(seg)
    return ("/" if absolute else "") + "/".join(out)


def normalize_repo_path(file: str, build_prefixes: Optional[List[str]] = None) -> str:
    """Repository-relative path for a stack-trace path (dist/ mapped to src/)."""
    p = strip_runtime_prefixes(file, build_prefixes)
    segs = p.split("/")
    if len(segs) > 1 and segs[0] in _BUILD_DIRS:
        segs[0] = "src"
        p = "/".join(segs)
    return p


def strip_runtime_prefixes(file: str, build_prefixes: Optional[List[str]] = None) -> str:
    """normalize_repo_path without the build-dir mapping (stripRuntimePrefixes in TS)."""
    p = file.strip().replace("\\", "/")
    if not p:
        return ""
    p = re.sub(r"^file:///?", "/", p, count=1, flags=re.IGNORECASE)
    p = re.sub(r"^webpack-internal:///", "", p, count=1, flags=re.IGNORECASE)
    p = re.sub(r"^webpack://[^/]*/", "", p, count=1, flags=re.IGNORECASE)
    p = re.sub(r"^\((?:[\w-]+)\)/", "", p, count=1)
    p = re.sub(r"^[a-z][a-z0-9+.-]*://[^/]+", "", p, count=1, flags=re.IGNORECASE)
    p = re.sub(r"[?#].*$", "", p, count=1)
    p = re.sub(r"^[A-Za-z]:(?=/)", "", p, count=1)
    p = re.sub(r"^(\./)+", "", p, count=1)
    roots = [r.replace("\\", "/") for r in [*(build_prefixes or []), *DEFAULT_BUILD_ROOTS]]
    lower = p.lower()
    for root in roots:
        if lower.startswith(root.lower()):
            p = p[len(root):]
            break
    p = _collapse_dots(p)
    if p.startswith("/"):
        segments = [s for s in p.split("/") if s]
        anchor = next((i for i, s in enumerate(segments) if s in _SOURCE_ANCHORS), -1)
        p = "/".join(segments[anchor:]) if anchor >= 0 else "/".join(segments[-3:])
    return re.sub(r"^(\./)+", "", p, count=1)


# --------------------------------------------------------------------------- #
# frame -> repository file (stack-trace/frame-resolver.ts)
# --------------------------------------------------------------------------- #

DEFAULT_PATH_MAPPING: Dict[str, Any] = {
    "outputDirs": {
        ".next/server": ["", "src"],
        "dist": ["src", ""],
        "build": ["src", ""],
        "out": ["src", ""],
        "lib": ["src", ""],
    },
    "extensions": {
        ".js": [".ts", ".tsx", ".js", ".jsx"],
        ".mjs": [".mts", ".ts", ".tsx", ".mjs", ".js"],
        ".cjs": [".cts", ".ts", ".tsx", ".cjs", ".js"],
        ".pyc": [".py"],
    },
    "pythonPackageDirs": ["site-packages", "dist-packages"],
    "pythonSourceRoots": ["", "src"],
    "buildPrefixes": [],
}

_RESOLVE_CONFIDENCE = {"source-map": 1.0, "exact": 1.0, "mapped": 0.95, "python-package": 0.95,
                       "suffix": 0.85, "basename": 0.6}


def merge_path_mapping(partial: Optional[Dict[str, Any]] = None,
                       build_prefixes: Optional[List[str]] = None) -> Dict[str, Any]:
    p = partial or {}
    d = DEFAULT_PATH_MAPPING
    return {
        "outputDirs": {**d["outputDirs"], **(p.get("outputDirs") or {})},
        "extensions": {**d["extensions"], **(p.get("extensions") or {})},
        "pythonPackageDirs": p.get("pythonPackageDirs", d["pythonPackageDirs"]),
        "pythonSourceRoots": p.get("pythonSourceRoots", d["pythonSourceRoots"]),
        "buildPrefixes": [*(p.get("buildPrefixes") or []), *(build_prefixes or [])],
    }


def _clean(path: str) -> str:
    p = path.replace("\\", "/")
    p = re.sub(r"^(\./)+", "", p, count=1)
    return re.sub(r"^/+", "", p, count=1)


def _join(directory: str, rest: str) -> str:
    d = re.sub(r"/+$", "", _clean(directory))
    return f"{d}/{rest}" if d else rest


def _ext_of(path: str) -> str:
    m = re.search(r"\.[^./]+$", path)
    return m.group(0).lower() if m else ""


def _undo_pycache(path: str) -> str:
    return re.sub(r"(^|/)__pycache__/([^/]+?)\.[a-z]+-\d+(\.opt-\d)?\.pyc$", r"\1\2.pyc", path, count=1,
                  flags=re.IGNORECASE)


def _with_extensions(path: str, cfg: Dict[str, Any]) -> List[str]:
    ext = _ext_of(path)
    stem = path[: -len(ext)] if ext else path
    out: List[str] = []
    for p in [stem + e for e in cfg["extensions"].get(ext, [])] + [path]:
        if p not in out:
            out.append(p)
    return out


def _dedupe(items: List[str]) -> List[str]:
    out: List[str] = []
    for i in items:
        if i not in out:
            out.append(i)
    return out


def candidate_paths(file: str, cfg: Optional[Dict[str, Any]] = None) -> List[Dict[str, Any]]:
    cfg = cfg or DEFAULT_PATH_MAPPING
    raw = file.replace("\\", "/")
    segs = raw.split("/")
    pkg_idx = -1
    for i, s in enumerate(segs):
        if s in cfg["pythonPackageDirs"]:
            pkg_idx = i
    if 0 <= pkg_idx < len(segs) - 1:
        rel = _undo_pycache("/".join(segs[pkg_idx + 1:]))
        paths = [x for r in cfg["pythonSourceRoots"] for x in _with_extensions(_join(r, rel), cfg)]
        return [{"method": "python-package", "paths": _dedupe(paths)}]
    p = _undo_pycache(_clean(strip_runtime_prefixes(raw, cfg["buildPrefixes"])))
    if not p:
        return []
    out = [{"method": "exact", "paths": [p]}]
    mapped: List[str] = []
    for d in sorted(cfg["outputDirs"], key=len, reverse=True):
        prefix = re.sub(r"/+$", "", _clean(d)) + "/"
        if p.startswith(prefix):
            rest = p[len(prefix):]
            for to in cfg["outputDirs"][d]:
                mapped.extend(_with_extensions(_join(to, rest), cfg))
            break
    mapped.extend(x for x in _with_extensions(p, cfg) if x != p)
    mapped = [x for x in _dedupe(mapped) if x != p]
    if mapped:
        out.append({"method": "mapped", "paths": mapped})
    return out


def _resolution(status: str, file: Optional[str] = None, method: Optional[str] = None,
                candidates: Optional[List[str]] = None) -> Dict[str, Any]:
    return {"status": status, "file": file, "method": method,
            "confidence": _RESOLVE_CONFIDENCE[method] if (status == "matched" and method) else 0,
            "candidates": sorted(candidates or [])}


def _trailing_common(a: List[str], b: List[str]) -> int:
    k = 0
    while k < len(a) and k < len(b) and a[len(a) - 1 - k] == b[len(b) - 1 - k]:
        k += 1
    return k


def _resolve_path(file: str, repo_files: List[str], cfg: Dict[str, Any]) -> Dict[str, Any]:
    repo = sorted({_clean(f) for f in repo_files})
    repo_set = set(repo)
    groups = candidate_paths(file, cfg)
    if not groups:
        return _resolution("unmatched")
    hits: Dict[str, str] = {}
    for g in groups:
        for path in g["paths"]:
            if path in repo_set and path not in hits:
                hits[path] = g["method"]
    if len(hits) == 1:
        (f, method), = hits.items()
        return _resolution("matched", f, method, [f])
    if len(hits) > 1:
        return _resolution("ambiguous", candidates=list(hits))
    variants = [v.split("/") for g in groups for v in g["paths"]]
    best, best_files = 0, []
    for f in repo:
        fs = f.split("/")
        k = max([0] + [_trailing_common(v, fs) for v in variants])
        if k < 2:
            continue
        if k > best:
            best, best_files = k, [f]
        elif k == best:
            best_files.append(f)
    if len(best_files) == 1:
        return _resolution("matched", best_files[0], "suffix", best_files)
    if len(best_files) > 1:
        return _resolution("ambiguous", candidates=best_files)
    names = {v[-1] for v in variants}
    by_name = [f for f in repo if f.split("/")[-1] in names]
    if len(by_name) == 1:
        return _resolution("matched", by_name[0], "basename", by_name)
    if len(by_name) > 1:
        return _resolution("ambiguous", candidates=by_name)
    return _resolution("unmatched")


def resolve_frame_file(frame: Dict[str, Any], repo_files: List[str],
                       cfg: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Port of resolveFrameFile: one repository file, or 'ambiguous' with all candidates.

    frame: {"file", "is_native"?, "source_file"?}. source_file is the path a
    source map resolved; it is tried first.
    """
    cfg = cfg or DEFAULT_PATH_MAPPING
    if frame.get("is_native") or not frame.get("file"):
        return _resolution("unmatched")
    if frame.get("source_file"):
        via = _resolve_path(frame["source_file"], repo_files, cfg)
        if via["status"] == "matched" and via["method"] in ("exact", "mapped"):
            return {**via, "method": "source-map", "confidence": _RESOLVE_CONFIDENCE["source-map"]}
        if via["status"] != "unmatched":
            return via
    return _resolve_path(frame["file"], repo_files, cfg)


def file_key(path: str) -> str:
    """Comparison key: lowercase, no extension, no leading src/dist/... segment."""
    p = re.sub(r"^\.?/", "", path.replace("\\", "/").lower(), count=1)
    p = _EXTENSION.sub("", p, count=1)
    p = re.sub(r"\.(?:d)$", "", p, count=1)
    segs = [s for s in p.split("/") if s]
    if len(segs) > 1 and segs[0] in _SOURCE_ANCHORS:
        segs.pop(0)
    return "/".join(segs)


def match_frame_to_files(frame: Dict[str, Any], repo_files: List[str]) -> List[Dict[str, Any]]:
    """exact 1.0, suffix (>= 2 segments) 0.85, basename 0.6 if unique else 0.35."""
    if frame.get("is_native"):
        return []
    path = frame.get("repo_path") or normalize_repo_path(frame.get("file") or "")
    if not path:
        return []
    key = file_key(path)
    if not key:
        return []
    key_segs = key.split("/")
    matches: List[Dict[str, Any]] = []
    basename_hits: List[str] = []
    for candidate in repo_files:
        ck = file_key(candidate)
        if not ck:
            continue
        if ck == key:
            matches.append({"file": candidate, "confidence": 1.0, "method": "exact"})
            continue
        c_segs = ck.split("/")
        shorter = min(len(c_segs), len(key_segs))
        if shorter >= 2 and (ck.endswith("/" + key) or key.endswith("/" + ck)):
            matches.append({"file": candidate, "confidence": 0.85, "method": "suffix"})
            continue
        if c_segs[-1] == key_segs[-1]:
            basename_hits.append(candidate)
    if not matches:
        confidence = 0.6 if len(basename_hits) == 1 else 0.35
        matches = [{"file": f, "confidence": confidence, "method": "basename"} for f in basename_hits]
    return sorted(matches, key=lambda m: -m["confidence"])


# --------------------------------------------------------------------------- #
# stack trace parsing (primary error only)
# --------------------------------------------------------------------------- #

_NODE_FRAME_LINE = re.compile(r"^\s*at\s+\S")
_NODE_CAUSE_MARKER = re.compile(r"^\s*(?:\[cause\]|\[errors\]|Caused by|Cause|Original error):\s*(.*)$", re.IGNORECASE)
_NODE_HEADER = re.compile(r"^(?P<type>[A-Za-z_$][\w$.]*)(?:\s*\[(?P<code>[\w$.-]+)\])?:\s?(?P<msg>.*)$", re.ASCII | re.DOTALL)
_NODE_EMBEDDED = re.compile(
    r"(?:^|[\s(])(?P<type>[A-Za-z_$][\w$.]*(?:Error|Exception|Rejection))(?:\s*\[(?P<code>[\w$.-]+)\])?:\s?(?P<msg>.*)$",
    re.ASCII | re.DOTALL,
)
_LOG_LEVEL = re.compile(r"^(?:ERROR|WARN|WARNING|INFO|DEBUG|FATAL|TRACE|CRITICAL)$")

_PY_FRAME = re.compile(r'^\s*File "(?P<file>[^"]*)", line (?P<line>\d+)(?:, in (?P<fn>.+?))?\s*$')
_PY_TRACEBACK = re.compile(r"^\s*(?:Exception Group )?Traceback \(most recent call last\):\s*$")
_PY_SECTION = re.compile(
    r"^\s*(?:The above exception was the direct cause of the following exception:"
    r"|During handling of the above exception, another exception occurred:)\s*$"
)
_PY_CARET = re.compile(r"^[\s~^]+$")
_PY_EXCEPTION = re.compile(r"^(?P<type>[A-Za-z_][\w.]*)(?::[ \t]?(?P<msg>[\s\S]*))?$", re.ASCII)


def _empty_trace(language: str, message: str, warnings: List[str]) -> Dict[str, Any]:
    return {"language": language, "error_type": "Unknown", "message": message,
            "frames": [], "malformed": True, "warnings": warnings}


def detect_trace_language(text: str) -> str:
    if "Traceback (most recent call last)" in text or re.search(r'^\s*File "[^"]*", line \d+', text, re.M):
        return "python"
    if re.search(r"^\s*at\s+\S", text, re.M):
        return "node"
    if re.search(r"^\s*[A-Za-z_$][\w$.]*(?:Error|Exception)\b", text, re.M | re.ASCII):
        return "node"
    return "unknown"


def _with_repo_path(frame: Dict[str, Any]) -> Dict[str, Any]:
    if frame["is_native"] or not frame["file"]:
        frame["repo_path"] = None
    else:
        frame["repo_path"] = normalize_repo_path(frame["file"])
    return frame


def parse_node_frame_line(line: str) -> Optional[Dict[str, Any]]:
    raw = re.sub(r"\s*\{\s*$", "", line.strip())
    body = re.sub(r"^at\s+", "", raw)
    if not body:
        return None
    if not body.endswith(")") and re.search(r"\s\(", body):
        return None
    if not body.endswith(")"):
        fn, loc = "", body
    else:
        depth, split = 0, None
        for i in range(len(body) - 1, -1, -1):
            ch = body[i]
            if ch == ")":
                depth += 1
            elif ch == "(":
                depth -= 1
                if depth == 0:
                    split = (body[:i].strip(), body[i + 1:-1].strip())
                    break
        if split is None:
            return None
        fn, loc = split
    is_async = False
    if re.match(r"^async\s+", fn):
        is_async, fn = True, re.sub(r"^async\s+", "", fn)
    m = re.match(r"^eval at .*?\((.+?):(\d+):(\d+)\)", loc)
    if m:
        loc = f"{m.group(1)}:{m.group(2)}:{m.group(3)}"
    file, line_no, column = loc, None, None
    full = re.match(r"^(.*?):(\d+):(\d+)$", loc)
    line_only = re.match(r"^(.*):(\d+)$", loc)
    if full:
        file, line_no, column = full.group(1), int(full.group(2)), int(full.group(3))
    elif line_only and not re.match(r"^(node|file|https?|webpack[\w-]*):/*$", line_only.group(1), re.IGNORECASE):
        file, line_no = line_only.group(1), int(line_only.group(2))
    if re.match(r"^index \d+$", loc) or re.match(r"^native$", loc, re.IGNORECASE):
        file = ""
    native = is_native_file(file) or file.startswith("node:")
    if not fn and not file:
        return None
    if not fn and not re.search(r"[\\/:.]", file) and not native:
        return None
    return _with_repo_path({
        "file": file, "function": fn or "<anonymous>", "line": line_no, "column": column,
        "is_app": not is_library_path(file, "node"), "is_native": native, "is_async": is_async,
    })


def _parse_node(text: str) -> Dict[str, Any]:
    header: List[str] = []
    frame_lines: List[str] = []
    for line in text.split("\n"):
        if _NODE_CAUSE_MARKER.match(line) and not _NODE_FRAME_LINE.match(line):
            break
        if _NODE_FRAME_LINE.match(line):
            frame_lines.append(line)
            continue
        if frame_lines:
            trimmed = re.sub(r"^\[\s*", "", line.strip())
            h = _NODE_HEADER.match(trimmed)
            if h and re.match(r"^[A-Za-z_$][\w$.]*(?:Error|Exception)$", h.group("type")) \
                    and not _LOG_LEVEL.match(h.group("type")):
                break  # a chained error starts; only the primary is parsed
            continue
        if line.strip() or header:
            header.append(line)
    cleaned = [ln.rstrip() for ln in header]
    while cleaned and not cleaned[0].strip():
        cleaned.pop(0)
    recognised = False
    error_type, message = "Error", ""
    if cleaned:
        first, rest = cleaned[0].strip(), cleaned[1:]
        m = _NODE_HEADER.match(first)
        if m and _LOG_LEVEL.match(m.group("type")):
            m = None
        if not m:
            m = _NODE_EMBEDDED.search(first)
        if m:
            error_type, recognised = m.group("type"), True
            message = "\n".join([m.group("msg"), *[r.strip() for r in rest]]).strip()
        else:
            message = "\n".join([first, *[r.strip() for r in rest]]).strip()
    frames = [f for f in (parse_node_frame_line(ln) for ln in frame_lines) if f]
    if not frame_lines and not recognised:
        return _empty_trace("node", message, ["no-error-header", "no-frames"])
    return {"language": "node", "error_type": error_type, "message": message,
            "frames": frames, "malformed": False, "warnings": []}


def _looks_like_exception_name(name: str) -> bool:
    last = name.split(".")[-1]
    return bool(re.match(r"^[A-Z]", last)) or bool(re.search(r"Error|Exception|Exit|Interrupt|Warning", last))


def _parse_python(text: str) -> Dict[str, Any]:
    sections: List[List[str]] = [[]]
    for line in text.split("\n"):
        if _PY_SECTION.match(line):
            sections.append([])
        else:
            sections[-1].append(line)
    lines = sections[-1]  # the last printed exception is the primary one
    tb_index = next((i for i, ln in enumerate(lines) if _PY_TRACEBACK.match(ln)), -1)
    frames: List[Dict[str, Any]] = []
    last_frame_end = -1
    i = max(0, tb_index + 1)
    while i < len(lines):
        m = _PY_FRAME.match(lines[i])
        if m:
            file = m.group("file")
            frames.append(_with_repo_path({
                "file": file, "function": m.group("fn") or "<module>", "line": int(m.group("line")),
                "column": None, "is_app": not is_library_path(file, "python"),
                "is_native": is_native_file(file), "is_async": False,
            }))
            j = i + 1
            while j < len(lines) and re.match(r"^\s", lines[j]) and not _PY_FRAME.match(lines[j]):
                j += 1
            last_frame_end = j - 1
            i = j
            continue
        i += 1
    exc_idx = next((k for k in range(last_frame_end + 1, len(lines))
                    if lines[k].strip() and not re.match(r"^\s", lines[k]) and not _PY_CARET.match(lines[k])), -1)
    error_type, message = "Unknown", ""
    if exc_idx >= 0:
        body = "\n".join(lines[exc_idx:]).rstrip()
        m = _PY_EXCEPTION.match(body.lstrip())
        if m and _looks_like_exception_name(m.group("type")):
            error_type, message = m.group("type"), (m.group("msg") or "").strip()
        else:
            message = body.strip()
    if not frames and error_type == "Unknown" and not message:
        return _empty_trace("python", "", ["no-traceback-found"])
    frames.reverse()  # innermost first, like Node
    return {"language": "python", "error_type": error_type, "message": message, "frames": frames,
            "malformed": not frames and error_type == "Unknown", "warnings": []}


def parse_stack_trace(text: str) -> Dict[str, Any]:
    """Parse a Node or Python trace into {language, error_type, message, frames, malformed}."""
    if not isinstance(text, str) or not text.strip():
        return _empty_trace("unknown", "", ["empty-input"])
    cleaned = _clean_trace_text(text)
    language = detect_trace_language(cleaned)
    if language == "python":
        return _parse_python(cleaned)
    if language == "node":
        return _parse_node(cleaned)
    return _empty_trace("unknown", cleaned.split("\n")[0][:300], ["unrecognised-format"])


# --------------------------------------------------------------------------- #
# fingerprint
# --------------------------------------------------------------------------- #

_GENERIC_PREFIX = re.compile(r"^(?:Object|Function|Module|exports|module\.exports|Proxy|Reflect)\.")
_ANONYMOUS = re.compile(r"^(?:<anonymous>|anonymous|\?|<lambda>|<listcomp>|<dictcomp>|<setcomp>|<genexpr>|<computed>|)$", re.IGNORECASE)


def normalize_function_name(name: str, minified: bool = False) -> str:
    fn = name.strip()
    fn = re.sub(r"^async\s+", "", fn)
    fn = re.sub(r"^new\s+", "", fn)
    fn = re.sub(r"\s*\[as [^\]]+\]\s*$", "", fn)
    fn = re.sub(r"\.<anonymous>$", "", fn)
    fn = re.sub(r"\.<computed>$", "", fn)
    while _GENERIC_PREFIX.match(fn):
        fn = _GENERIC_PREFIX.sub("", fn, count=1)
    if re.match(r"^(?:Object|Function|Module|exports)$", fn):
        return "<anon>"
    fn = re.sub(r"^__WEBPACK_[\w$]+__\.", "", fn)
    if _ANONYMOUS.match(fn):
        return "<anon>"
    if minified and len(fn) <= 2:
        return "<min>"
    parts = fn.split(".")
    return ".".join(parts[-2:]) if len(parts) > 2 else fn


def normalize_error_type(error_type: str) -> str:
    last = (error_type or "Error").split(".")[-1] or "Error"
    return last.strip() or "Error"


def frame_signature(frame: Dict[str, Any]) -> str:
    path = frame.get("repo_path") or normalize_repo_path(frame.get("file") or "")
    return f"{file_key(path) or '<unknown>'}#{normalize_function_name(frame.get('function') or '')}"


def compute_fingerprint(error_type: str, message: str, frames: List[Dict[str, Any]],
                        frame_count: int = DEFAULT_FINGERPRINT_FRAMES) -> str:
    app = [f for f in frames if f.get("is_app") and not f.get("is_native")]
    if app:
        selected = app[:frame_count]
    else:
        selected = [f for f in frames if not f.get("is_native")][:2]
    sig = ";".join(frame_signature(f) for f in selected) or "no-frame"
    payload = "|".join([f"v{FINGERPRINT_VERSION}", normalize_error_type(error_type),
                        normalize_message(first_message_line(message)), sig])
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]


# --------------------------------------------------------------------------- #
# log entries
# --------------------------------------------------------------------------- #

def _first_string(*values: Any) -> Optional[str]:
    for v in values:
        if isinstance(v, str) and v:
            return v
    return None


def _coalesce(*values: Any) -> Any:
    for v in values:
        if v is not None:
            return v
    return None


def parse_log_entry(raw_line: str) -> Optional[Dict[str, Any]]:
    """Same decisions as ErrorGroupingService.parseLogEntry (without noise rules)."""
    data: Optional[Dict[str, Any]] = None
    try:
        candidate = json.loads(raw_line)
        if isinstance(candidate, dict):
            data = candidate
    except (ValueError, TypeError):
        data = None
    explicit_type: Optional[str] = None
    stack: Optional[str]
    if data is not None:
        level = _coalesce(data.get("level"), data.get("levelname"), data.get("severity"))
        level_text = level.lower() if isinstance(level, str) else level
        status = data.get("statusCode")
        is_error = level_text in ("error", "critical", "fatal", 50, 60) or (
            isinstance(status, (int, float)) and not isinstance(status, bool) and status >= 500)
        if not is_error and not data.get("err") and not data.get("error") and not data.get("exception"):
            return None
        err_obj = _coalesce(data.get("err"), data.get("error"), data.get("exception"))
        record = err_obj if isinstance(err_obj, dict) else None
        message = _coalesce(
            (record or {}).get("message"),
            data["message"] if isinstance(data.get("message"), str) else None,
            data["msg"] if isinstance(data.get("msg"), str) else None,
            err_obj if isinstance(err_obj, str) else None,
            "Internal server error",
        )
        stack = _coalesce(
            (record or {}).get("stack"), (record or {}).get("stacktrace"),
            _first_string(data.get("stack"), data.get("stack_trace"), data.get("traceback"), data.get("exc_info")),
            err_obj if isinstance(err_obj, str) and re.search(r"\n\s+(at |File \")", err_obj) else None,
        )
        explicit_type = _coalesce((record or {}).get("type"), (record or {}).get("name"))
    else:
        if not re.search(r"error|exception|fail|cannot read|traceback|\b5\d\d\b", raw_line, re.IGNORECASE):
            return None
        message = raw_line[:300]
        stack = raw_line
    if not message and not stack:
        return None
    trace = parse_stack_trace(stack) if stack else None
    if trace is None or trace["malformed"]:
        header = re.match(r"^([A-Za-z_$][\w$.]*(?:Error|Exception))\s*:\s*([\s\S]*)$", message.strip(), re.ASCII)
        trace = {
            "language": "unknown",
            "error_type": normalize_error_type(explicit_type or (header.group(1) if header else "Error")),
            "message": header.group(2) if header else message,
            "frames": [], "malformed": False, "warnings": ["no-stack"],
        }
    elif not trace["message"] and message:
        trace["message"] = message
    display = message if data is not None else (trace["message"] or message)
    top_app = next((f for f in trace["frames"] if f["is_app"] and not f["is_native"]), None)
    if top_app is None and trace["frames"]:
        top_app = trace["frames"][0]
    return {
        "message": display,
        "stack_trace": stack,
        "error_type": trace["error_type"],
        "frames": trace["frames"],
        "top_frame": None if top_app is None else {
            "file": top_app.get("repo_path") or top_app["file"],
            "function": top_app["function"],
            "line": top_app.get("line"),
        },
        "fingerprint": compute_fingerprint(trace["error_type"], trace["message"] or display, trace["frames"]),
    }


# --------------------------------------------------------------------------- #
# file classification (cause-hints.ts)
# --------------------------------------------------------------------------- #

def is_application_source_file(file: str) -> bool:
    n = file.replace("\\", "/")
    if re.search(r"(^|/)(__tests__|tests?|spec)(/|\.|$)", n, re.IGNORECASE):
        return False
    if re.search(r"(^|/)[^/]+\.(config|conf)\.[^/]+$", n, re.IGNORECASE):
        return False
    return bool(re.search(r"\.(c|cc|cpp|cs|go|java|js|jsx|mjs|php|py|rb|rs|ts|tsx)$", n, re.IGNORECASE))
