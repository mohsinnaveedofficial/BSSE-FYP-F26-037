#!/usr/bin/env python3
"""
Validator for OpsIntel-Bench manifest.json against manifest.schema.json
plus semantic checks (repo-level train/test split, recipe existence,
minimum scenario counts).
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List

from jsonschema import Draft202012Validator, FormatChecker

BENCH_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BENCH_ROOT / "injectors"))
from commit_messages import culprit_identifier  # noqa: E402
DEFAULT_MANIFEST = BENCH_ROOT / "manifest.json"
DEFAULT_SCHEMA = BENCH_ROOT / "manifest.schema.json"
DEFAULT_RECIPES = BENCH_ROOT / "injectors" / "recipes.json"

VALID_FAULT_TYPES = {
    "unhandled_exception",
    "null_deref",
    "config_env_error",
    "bad_dependency_bump",
    "latency_regression",
    "memory_leak",
    "migration_break",
    "silent_wrong_output",
    "none",
    "infrastructure",
}
VALID_SCENARIO_TYPES = {"plain_fault", "decoy", "multi_suspect", "infrastructure"}
VALID_ACTIONS = {"code_change", "not_code_change", "none"}
VALID_DIFFICULTIES = {"easy", "medium", "hard"}


def validate_manifest(
    manifest_path: Path = DEFAULT_MANIFEST,
    schema_path: Path = DEFAULT_SCHEMA,
    recipes_path: Path = DEFAULT_RECIPES,
) -> List[str]:
    errors: List[str] = []
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    recipes = json.loads(recipes_path.read_text(encoding="utf-8"))["recipes"]

    Draft202012Validator.check_schema(schema)
    schema_validator = Draft202012Validator(schema, format_checker=FormatChecker())
    for error in sorted(schema_validator.iter_errors(manifest), key=lambda item: list(item.absolute_path)):
        location = ".".join(str(part) for part in error.absolute_path) or "<root>"
        errors.append(f"Schema validation at {location}: {error.message}")

    for key in ("schema_version", "dataset_version", "apps", "scenarios"):
        if key not in manifest:
            errors.append(f"Missing top-level key: {key}")

    if manifest.get("schema_version") != "1.0":
        errors.append(f"Unsupported schema_version: {manifest.get('schema_version')}")

    apps: Dict[str, Any] = manifest.get("apps", {})
    if not apps:
        errors.append("No apps defined in manifest")

    for app_id, app in apps.items():
        for field in (
            "id",
            "name",
            "stack",
            "split",
            "repo_path",
            "github_repo_id",
            "github_repo_full_name",
            "port",
            "loki_labels",
            "prometheus_job",
            "base_commit_count",
        ):
            if field not in app:
                errors.append(f"App '{app_id}' missing field '{field}'")
        if app.get("split") not in {"train", "test"}:
            errors.append(f"App '{app_id}' has invalid split: {app.get('split')}")
        cnt = app.get("base_commit_count", 0)
        if not (30 <= cnt <= 50):
            errors.append(f"App '{app_id}' base_commit_count {cnt} must be between 30 and 50")

    scenarios: List[Dict[str, Any]] = manifest.get("scenarios", [])
    seen_ids = set()
    counts = {"fault": 0, "decoy": 0, "multi_suspect": 0, "infrastructure": 0}

    for idx, sc in enumerate(scenarios):
        sid = sc.get("id", f"<idx:{idx}>")
        if sid in seen_ids:
            errors.append(f"Duplicate scenario id: {sid}")
        seen_ids.add(sid)

        if not re.match(r"^[a-z0-9-]+$", sid):
            errors.append(f"Scenario '{sid}' id must match ^[a-z0-9-]+$")

        app_id = sc.get("app")
        if app_id not in apps:
            errors.append(f"Scenario '{sid}' references unknown app '{app_id}'")
        elif sc.get("split") != apps[app_id].get("split"):
            errors.append(
                f"Scenario '{sid}' split '{sc.get('split')}' does not match app '{app_id}' split '{apps[app_id].get('split')}'"
            )

        if sc.get("fault_type") not in VALID_FAULT_TYPES:
            errors.append(f"Scenario '{sid}' invalid fault_type: {sc.get('fault_type')}")
        if sc.get("scenario_type") not in VALID_SCENARIO_TYPES:
            errors.append(f"Scenario '{sid}' invalid scenario_type: {sc.get('scenario_type')}")
        if sc.get("expected_action") not in VALID_ACTIONS:
            errors.append(f"Scenario '{sid}' invalid expected_action: {sc.get('expected_action')}")
        if sc.get("difficulty") not in VALID_DIFFICULTIES:
            errors.append(f"Scenario '{sid}' invalid difficulty: {sc.get('difficulty')}")
        if not isinstance(sc.get("expected_detection"), bool):
            errors.append(f"Scenario '{sid}' expected_detection must be boolean")

        recipe_id = sc.get("recipe_id")
        if recipe_id is not None and recipe_id not in recipes:
            errors.append(f"Scenario '{sid}' references unknown recipe '{recipe_id}'")
        elif recipe_id is not None and recipes[recipe_id]["app"] != app_id:
            errors.append(f"Scenario '{sid}' recipe '{recipe_id}' is for app '{recipes[recipe_id]['app']}', not '{app_id}'")

        if recipe_id is None or recipe_id in recipes:
            expected_ident = culprit_identifier(sc, recipes)
            if sc.get("culprit_identifier") != expected_ident:
                errors.append(
                    f"Scenario '{sid}' culprit_identifier {sc.get('culprit_identifier')!r} does not match the "
                    f"injector's {expected_ident!r}; run python bench/injectors/commit_messages.py --update-manifest"
                )
            elif expected_ident and expected_ident["files"] != sorted(sc.get("files_changed") or []):
                errors.append(f"Scenario '{sid}' culprit_identifier files differ from files_changed")

        st = sc.get("scenario_type")
        if st in {"plain_fault", "multi_suspect"}:
            counts["fault"] += 1
        if st in counts:
            counts[st] += 1

    if counts["fault"] < 20:
        errors.append(f"Need at least 20 fault scenarios, found {counts['fault']}")
    if counts["decoy"] < 5:
        errors.append(f"Need at least 5 decoy scenarios, found {counts['decoy']}")
    if counts["multi_suspect"] < 3:
        errors.append(f"Need at least 3 multi_suspect scenarios, found {counts['multi_suspect']}")
    if counts["infrastructure"] < 3:
        errors.append(f"Need at least 3 infrastructure scenarios, found {counts['infrastructure']}")

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate OpsIntel-Bench manifest")
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--schema", type=Path, default=DEFAULT_SCHEMA)
    parser.add_argument("--recipes", type=Path, default=DEFAULT_RECIPES)
    args = parser.parse_args()

    errors = validate_manifest(args.manifest, args.schema, args.recipes)
    if errors:
        for err in errors:
            print(f"ERROR: {err}", file=sys.stderr)
        return 1

    data = json.loads(args.manifest.read_text(encoding="utf-8"))
    print(f"Manifest valid: {len(data['scenarios'])} scenarios across {len(data['apps'])} apps (dataset v{data['dataset_version']})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
