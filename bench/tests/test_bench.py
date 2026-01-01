#!/usr/bin/env python3
"""Unit tests for OpsIntel-Bench Stage 1 tooling."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

BENCH_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BENCH_ROOT))

from injectors.inject_fault import inject_fault, load_recipes  # noqa: E402
from scripts.eval_results import evaluate_run  # noqa: E402
from scripts.generate_history import generate_app_history  # noqa: E402
from scripts.validate_manifest import validate_manifest  # noqa: E402


class TestOpsIntelBench(unittest.TestCase):
    def test_manifest_is_valid(self):
        errors = validate_manifest()
        self.assertEqual(errors, [])

    def test_history_is_deterministic_and_35_commits(self):
        with tempfile.TemporaryDirectory() as tmp1, tempfile.TemporaryDirectory() as tmp2:
            h1 = generate_app_history("nest-demo", Path(tmp1) / "nest-demo")
            h2 = generate_app_history("nest-demo", Path(tmp2) / "nest-demo")
            self.assertEqual(h1["commit_count"], 35)
            self.assertEqual(h1["head_sha"], h2["head_sha"])

            f1 = generate_app_history("fastapi-demo", Path(tmp1) / "fastapi-demo")
            self.assertEqual(f1["commit_count"], 35)

    def test_all_recipes_inject_cleanly(self):
        recipes = load_recipes()
        with tempfile.TemporaryDirectory() as tmp:
            nest_repo = Path(tmp) / "nest-demo"
            fast_repo = Path(tmp) / "fastapi-demo"
            generate_app_history("nest-demo", nest_repo)
            generate_app_history("fastapi-demo", fast_repo)

            for recipe_id, recipe in recipes.items():
                repo = nest_repo if recipe["app"] == "nest-demo" else fast_repo
                res = inject_fault(
                    repo_dir=repo,
                    base_ref="main",
                    recipe_id=recipe_id,
                    branch_name=f"test/{recipe_id}",
                )
                self.assertIsNotNone(res["culprit_commit_sha"], msg=recipe_id)
                self.assertGreater(len(res["files_changed"]), 0, msg=recipe_id)
                self.assertGreater(len(res["lines_changed"]), 0, msg=recipe_id)

    def test_eval_results_metrics_and_stubs(self):
        with tempfile.TemporaryDirectory() as tmp:
            run_dir = Path(tmp) / "run_test"
            run_dir.mkdir(parents=True)
            raw = [
                {
                    "scenario_id": "s1",
                    "app": "nest-demo",
                    "split": "train",
                    "fault_type": "null_deref",
                    "expected_detection": True,
                    "detected": True,
                    "detection_latency_s": 30.0,
                    "incident_id": "inc-1",
                },
                {
                    "scenario_id": "s2",
                    "app": "nest-demo",
                    "split": "train",
                    "fault_type": "none",
                    "expected_detection": False,
                    "detected": False,
                    "detection_latency_s": None,
                    "incident_id": None,
                    "post_traffic": {"sent": 300},
                },
            ]
            (run_dir / "raw_results.json").write_text(json.dumps(raw), encoding="utf-8")
            summary = evaluate_run(run_dir)
            self.assertEqual(summary["detection"]["crash_fault_recall"], 1.0)
            self.assertEqual(summary["detection"]["decoy_false_alarm_rate"], 0.0)
            self.assertEqual(summary["attribution"]["status"], "STUB_STAGE_2")
            self.assertTrue((run_dir / "summary.md").exists())


if __name__ == "__main__":
    unittest.main()
