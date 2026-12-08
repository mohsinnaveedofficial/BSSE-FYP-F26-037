#!/usr/bin/env python3
"""
Commit messages that carry no signal about which commit is the culprit.

Every benchmark commit (history, fault, near-miss, filler) gets its subject
from the same function: a style drawn uniformly from STYLES and a neutral
description drawn uniformly from DESCRIPTIONS, both seeded only by a stable
key (app + history index, or scenario id + position in the release). The
role of the commit is never an input, so culprits can read "refactor: ..."
or "chore: ..." and innocent commits "feat: ..." or "fix: ...".

The scope in "style(scope): ..." comes from the first changed file, which is
content the ranker sees anyway, not the label.

Also builds the culprit's stable identifier (subject + changed files) that
manifest.json stores, so labels do not depend on a run's commit sha:

    python bench/injectors/commit_messages.py --update-manifest
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

BENCH_ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = BENCH_ROOT / "manifest.json"
RECIPES_PATH = Path(__file__).resolve().parent / "recipes.json"

STYLES = ("feat", "fix", "refactor", "chore", "perf")

# Neutral on purpose: no words that describe risk, intent or change type
# ("fix", "refactor", "bump", "housekeeping", "comment", "docs", ...).
DESCRIPTIONS = (
    "update {scope} module",
    "adjust {scope} handling",
    "revise {scope} behaviour",
    "rework {scope} internals",
    "touch up {scope}",
    "follow-up for {scope}",
    "align {scope} with release plan",
    "small change in {scope}",
)

# Files the bench tooling creates inside demo-app repositories. They are never
# committed (see generate_history.py and inject_fault.py).
BENCH_ARTIFACTS = (".bench_history.json",)


def scope_for(files: List[str]) -> str:
    if not files:
        return "repo"
    path = sorted(files)[0].replace("\\", "/")
    parts = path.split("/")
    stem = parts[-1].lstrip(".").split(".")[0].lower()
    if not stem or stem[0].isdigit() or len(stem) > 16:
        stem = parts[-2].lower() if len(parts) > 1 else "repo"
    return re.sub(r"[^a-z0-9-]+", "-", stem).strip("-") or "repo"


def _rng(key: str) -> random.Random:
    # Seed from a hash so the result does not depend on PYTHONHASHSEED.
    return random.Random(int(hashlib.sha256(key.encode("utf-8")).hexdigest()[:16], 16))


def message_style(key: str) -> str:
    return _rng(key).choice(STYLES)


def reference_number(key: str) -> int:
    """The "(#NNNN)" pull-request style number; keeps subjects unique within a release."""
    rng = _rng(key)
    rng.choice(STYLES)
    rng.choice(DESCRIPTIONS)
    return rng.randrange(1000, 10000)


def commit_message(key: str, files: List[str]) -> str:
    rng = _rng(key)
    style = rng.choice(STYLES)
    description = rng.choice(DESCRIPTIONS).format(scope=scope_for(files))
    number = rng.randrange(1000, 10000)
    return f"{style}({scope_for(files)}): {description} (#{number})"


def history_key(app: str, index: int) -> str:
    return f"history:{app}:{index}"


def release_key(seed: str, position: int) -> str:
    """position 0 is the first injected commit (the culprit when there is a recipe)."""
    return f"release:{seed}:{position}"


def recipe_files(recipe: Dict[str, Any]) -> List[str]:
    """Files the culprit commit changes. A patched package.json also changes package-lock.json."""
    files = {p["file"] for p in recipe["patches"]}
    if "package.json" in files:
        files.add("package-lock.json")
    return sorted(files)


def culprit_identifier(scenario: Dict[str, Any], recipes: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """{subject, files} of the scenario's culprit commit, or None without a recipe."""
    recipe_id = scenario.get("recipe_id")
    if not recipe_id:
        return None
    files = recipe_files(recipes[recipe_id])
    return {"subject": commit_message(release_key(scenario["id"], 0), files), "files": files}


def planned_release(scenario: Dict[str, Any], recipes: Dict[str, Any],
                    existing_files: Optional[set] = None) -> List[Dict[str, Any]]:
    """Subjects and files of the commits inject_fault creates for a scenario.

    existing_files: files in the base tree, used to decide whether a near-miss
    file exists (the injector falls back to CHANGELOG.md otherwise). None
    assumes every near-miss file exists.
    """
    commits: List[Dict[str, Any]] = []
    position = 0
    ident = culprit_identifier(scenario, recipes)
    if ident:
        commits.append({**ident, "is_culprit": True})
        position = 1
    near = scenario.get("near_miss_files") or []
    for i in range(scenario.get("extra_commits", 0)):
        if i < len(near) and (existing_files is None or near[i] in existing_files):
            files = [near[i]]
        else:
            files = ["CHANGELOG.md"]
        commits.append({"subject": commit_message(release_key(scenario["id"], position + i), files),
                        "files": files, "is_culprit": False})
    return commits


def update_manifest(manifest_path: Path = MANIFEST_PATH, recipes_path: Path = RECIPES_PATH) -> int:
    """Write culprit_identifier into every scenario, keeping the file's layout.

    Returns the number of scenarios whose identifier changed.
    """
    raw = manifest_path.read_bytes().decode("utf-8")
    newline = "\r\n" if "\r\n" in raw else "\n"
    text = raw.replace("\r\n", "\n")
    manifest = json.loads(text)
    recipes = json.loads(recipes_path.read_text(encoding="utf-8"))["recipes"]
    changed = 0
    for sc in manifest["scenarios"]:
        ident = culprit_identifier(sc, recipes)
        rendered = json.dumps(ident, separators=(", ", ": "))
        start = text.index(f'"id": "{sc["id"]}"')
        end = text.find('"id": "', start + 1)
        end = len(text) if end < 0 else end
        block = text[start:end]
        new_line = f'"culprit_identifier": {rendered},'
        if '"culprit_identifier":' in block:
            new_block = re.sub(r'"culprit_identifier": (?:null|\{.*?\}),', lambda _m: new_line, block, count=1)
        else:
            m = re.search(r'(\n(\s*)"culprit_commit_sha": [^\n]*\n)', block)
            if not m:
                raise ValueError(f"scenario {sc['id']}: no culprit_commit_sha line to anchor on")
            new_block = block.replace(m.group(1), f'{m.group(1)}{m.group(2)}{new_line}\n', 1)
        if new_block != block:
            changed += 1
            text = text[:start] + new_block + text[end:]
    json.loads(text)  # still valid JSON
    manifest_path.write_bytes(text.replace("\n", newline).encode("utf-8"))
    return changed


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--update-manifest", action="store_true", help="write culprit_identifier into manifest.json")
    args = parser.parse_args()
    if args.update_manifest:
        print(f"updated culprit_identifier in {update_manifest()} scenario(s)")
        return 0
    parser.print_help()
    return 1


if __name__ == "__main__":
    sys.exit(main())
