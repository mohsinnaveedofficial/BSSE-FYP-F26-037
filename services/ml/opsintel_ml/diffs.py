"""Unified-diff parsing, reading commits from saved git copies, and locating the
function that encloses a source line.

Patches use the GitHub / backend `CommitFileChange.patch` form: hunks starting
at the first `@@` line, without `diff --git`, `---` and `+++` headers.
"""
from __future__ import annotations

import re
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

_HUNK = re.compile(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$")


def parse_patch(patch: Optional[str]) -> List[Dict[str, Any]]:
    """Hunks with line numbers.

    Each hunk: old_start, old_count, new_start, new_count, header (text after
    the second @@), added [(new_line, text)], removed [(old_line, text)],
    context [(new_line, text)], and changed_new_lines: the new-side lines the
    hunk changes (added lines, or the insertion point for a pure deletion).
    """
    hunks: List[Dict[str, Any]] = []
    if not patch:
        return hunks
    cur: Optional[Dict[str, Any]] = None
    old_no = new_no = 0
    for line in patch.split("\n"):
        m = _HUNK.match(line)
        if m:
            cur = {
                "old_start": int(m.group(1)),
                "old_count": int(m.group(2)) if m.group(2) is not None else 1,
                "new_start": int(m.group(3)),
                "new_count": int(m.group(4)) if m.group(4) is not None else 1,
                "header": m.group(5).strip(),
                "added": [], "removed": [], "context": [],
            }
            hunks.append(cur)
            old_no, new_no = cur["old_start"], cur["new_start"]
            continue
        if cur is None or line.startswith("\\"):
            continue  # preamble or "\ No newline at end of file"
        if line.startswith("+"):
            cur["added"].append((new_no, line[1:]))
            new_no += 1
        elif line.startswith("-"):
            cur["removed"].append((old_no, line[1:]))
            old_no += 1
        else:
            cur["context"].append((new_no, line[1:] if line.startswith(" ") else line))
            old_no += 1
            new_no += 1
    for h in hunks:
        changed = [n for n, _ in h["added"]]
        if not changed and h["removed"]:
            # Pure deletion: the change sits between new_start and new_start + 1.
            changed = [max(1, h["new_start"])]
        h["changed_new_lines"] = changed
    return hunks


def patch_line_counts(patch: Optional[str]) -> Tuple[int, int]:
    added = removed = 0
    for h in parse_patch(patch):
        added += len(h["added"])
        removed += len(h["removed"])
    return added, removed


# --------------------------------------------------------------------------- #
# git
# --------------------------------------------------------------------------- #

def git(repo: Path, args: List[str]) -> str:
    res = subprocess.run(
        ["git", "-c", "core.quotepath=off", *args],
        cwd=str(repo), capture_output=True, text=True, encoding="utf-8", errors="replace", check=True,
    )
    return res.stdout


def has_commit(repo: Path, sha: str) -> bool:
    res = subprocess.run(
        ["git", "cat-file", "-e", f"{sha}^{{commit}}"], cwd=str(repo), capture_output=True,
    )
    return res.returncode == 0


def split_git_show(output: str) -> List[Dict[str, Any]]:
    """Split `git show -p` output into backend-shaped file changes."""
    files: List[Dict[str, Any]] = []
    blocks = re.split(r"^diff --git ", output, flags=re.M)
    for block in blocks[1:]:
        lines = block.split("\n")
        m = re.match(r"^a/(.+?) b/(.+)$", lines[0])
        if not m:
            continue
        old_name, new_name = m.group(1), m.group(2)
        status = "modified"
        patch_start = None
        binary = False
        for i, ln in enumerate(lines[1:], start=1):
            if ln.startswith("new file mode"):
                status = "added"
            elif ln.startswith("deleted file mode"):
                status = "removed"
            elif ln.startswith("rename from"):
                status = "renamed"
            elif ln.startswith("Binary files"):
                binary = True
            elif ln.startswith("@@"):
                patch_start = i
                break
        patch = None
        if patch_start is not None and not binary:
            patch = "\n".join(lines[patch_start:]).rstrip("\n")
        files.append({
            "filename": old_name if status == "removed" else new_name,
            "status": status,
            "patch": patch,
            "truncated": False,
        })
    return files


def read_commit(repo: Path, sha: str) -> Dict[str, Any]:
    """Commit in the shape of the backend `Commit` entity."""
    meta = git(repo, ["show", "-s", "--format=%H%x00%an%x00%ae%x00%aI%x00%B", sha])
    full_sha, author, email, authored, message = meta.split("\x00", 4)
    show = git(repo, ["show", "--format=", "-p", "--no-color", "--no-ext-diff", "-M", sha])
    return {
        "sha": full_sha.strip(),
        "message": message.strip(),
        "authorName": author or None,
        "authorEmail": email or None,
        "authoredAt": authored.strip() or None,
        "htmlUrl": None,
        "files": split_git_show(show),
    }


def list_commits(repo: Path) -> List[Tuple[str, str]]:
    """(sha, subject) for every commit reachable from any ref."""
    out = git(repo, ["log", "--all", "--format=%H%x00%s"])
    rows = []
    for line in out.splitlines():
        if "\x00" in line:
            sha, subject = line.split("\x00", 1)
            rows.append((sha, subject))
    return rows


def list_tree(repo: Path, sha: str) -> List[str]:
    """Every file path in the repository at `sha`, sorted."""
    return sorted(p for p in git(repo, ["ls-tree", "-r", "--name-only", sha]).splitlines() if p)


def read_file_at(repo: Path, sha: str, path: str) -> Optional[str]:
    res = subprocess.run(
        ["git", "show", f"{sha}:{path}"], cwd=str(repo), capture_output=True, text=True,
        encoding="utf-8", errors="replace",
    )
    return res.stdout if res.returncode == 0 else None


# --------------------------------------------------------------------------- #
# enclosing function
# --------------------------------------------------------------------------- #

_TS_CLASS = re.compile(r"^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)")
_TS_METHOD = re.compile(
    r"^\s*(?:(?:public|private|protected|static|readonly|async|override)\s+)*"
    r"(?:function\s+)?([A-Za-z_$][\w$]*)\s*\([^;]*$"
)
_TS_FUNCTION = re.compile(
    r"^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\("
)
_TS_ARROW = re.compile(
    r"^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>"
)
_KEYWORDS = {"if", "for", "while", "switch", "catch", "return", "function", "constructor_", "else", "do", "try", "with"}
_PY_DEF = re.compile(r"^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(")
_PY_CLASS = re.compile(r"^(\s*)class\s+([A-Za-z_]\w*)")


def _ts_functions(lines: List[str]) -> List[Dict[str, Any]]:
    """Function and method spans in TS/JS by brace counting (1-based, inclusive)."""
    found: List[Dict[str, Any]] = []
    class_stack: List[Tuple[str, int]] = []  # (name, depth at which the class body opened)
    depth = 0
    open_fns: List[Dict[str, Any]] = []
    for idx, line in enumerate(lines, start=1):
        code = re.sub(r"//.*$", "", line)
        cm = _TS_CLASS.match(code)
        name = None
        if not cm:
            fm = _TS_FUNCTION.match(code) or _TS_ARROW.match(code)
            mm = None if fm else _TS_METHOD.match(code)
            if fm:
                name = fm.group(1)
            elif mm and mm.group(1) not in _KEYWORDS and class_stack and depth == class_stack[-1][1]:
                name = mm.group(1)
        if cm:
            class_stack.append((cm.group(1), depth + 1))
        elif name:
            qual = f"{class_stack[-1][0]}.{name}" if class_stack and depth == class_stack[-1][1] else name
            open_fns.append({"name": qual, "bare": name, "start": idx, "end": None,
                             "depth": depth, "body_opened": False})
        opens, closes = code.count("{"), code.count("}")
        depth += opens - closes
        for fn in open_fns:
            if fn["end"] is not None:
                continue
            if opens:
                fn["body_opened"] = True
            if fn["body_opened"] and depth <= fn["depth"]:
                fn["end"] = idx
        while class_stack and depth < class_stack[-1][1]:
            class_stack.pop()
    for fn in open_fns:
        if fn["end"] is None:
            fn["end"] = len(lines)
        found.append({"name": fn["name"], "bare": fn["bare"], "start": fn["start"], "end": fn["end"]})
    return found


def _py_functions(lines: List[str]) -> List[Dict[str, Any]]:
    found: List[Dict[str, Any]] = []
    classes: List[Tuple[str, int]] = []
    for idx, line in enumerate(lines, start=1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        indent = len(line) - len(line.lstrip())
        while classes and indent <= classes[-1][1]:
            classes.pop()
        cm = _PY_CLASS.match(line)
        if cm:
            classes.append((cm.group(2), indent))
            continue
        dm = _PY_DEF.match(line)
        if dm:
            name = dm.group(2)
            qual = f"{classes[-1][0]}.{name}" if classes else name
            end = idx
            for j in range(idx + 1, len(lines) + 1):
                text = lines[j - 1]
                if not text.strip() or text.lstrip().startswith("#"):
                    continue
                if len(text) - len(text.lstrip()) <= indent:
                    break
                end = j
            found.append({"name": qual, "bare": name, "start": idx, "end": end})
    return found


def function_spans(source: str, path: str) -> List[Dict[str, Any]]:
    lines = source.split("\n")
    if path.endswith(".py"):
        return _py_functions(lines)
    return _ts_functions(lines)


def enclosing_function(source: str, path: str, line: int) -> Optional[Dict[str, Any]]:
    """Innermost function whose span contains `line`: {name, bare, start, end}."""
    best = None
    for fn in function_spans(source, path):
        if fn["start"] <= line <= fn["end"]:
            if best is None or fn["start"] >= best["start"]:
                best = fn
    return best
