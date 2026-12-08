#!/usr/bin/env python3
"""Unit tests for OpsIntel-Bench Stage 1 tooling."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

BENCH_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BENCH_ROOT))

from injectors.inject_fault import inject_fault, load_recipes  # noqa: E402
from scripts.eval_results import evaluate_run  # noqa: E402
from scripts.generate_history import generate_app_history  # noqa: E402
from scripts.run_bench import (  # noqa: E402
    _detector_compose_env,
    _incident_for_release,
    _fetch_incident_checks,
    _write_failure,
)
from scripts.validate_manifest import validate_manifest  # noqa: E402


class TestOpsIntelBench(unittest.TestCase):
    def test_manifest_is_valid(self):
        errors = validate_manifest()
        self.assertEqual(errors, [])

    def test_manifest_schema_rejects_invalid_scenario_field(self):
        manifest_path = BENCH_ROOT / "manifest.json"
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        data["scenarios"][0]["expected_detection"] = "yes"
        with tempfile.TemporaryDirectory() as tmp:
            invalid_path = Path(tmp) / "manifest.json"
            invalid_path.write_text(json.dumps(data), encoding="utf-8")
            errors = validate_manifest(manifest_path=invalid_path)
        self.assertTrue(any("Schema validation" in error and "expected_detection" in error for error in errors))

    def test_incident_polling_ignores_incidents_from_other_releases(self):
        baseline = {"id": "old", "release": {"sha": "baseline-sha"}}
        target = {"id": "new", "release": {"sha": "target-sha"}}
        self.assertEqual(_incident_for_release([baseline, target], "target-sha"), target)
        self.assertIsNone(_incident_for_release([baseline], "target-sha"))

    def test_benchmark_mode_uses_five_second_detector_step(self):
        env = _detector_compose_env(benchmark_mode=True, soak=False)
        self.assertEqual(json.loads(env["DETECTOR_CONFIG_JSON"]), {"windows": {"stepSeconds": 5}})
        self.assertNotIn("DETECTOR_CONFIG_JSON", _detector_compose_env(benchmark_mode=False, soak=False))

    def test_incident_check_export_is_scoped_to_deployment(self):
        rows = [{"id": "fast-check", "summary": {"detection": {"signals": []}}}]
        with patch("scripts.run_bench._http_json", return_value=(200, rows)) as request:
            self.assertEqual(_fetch_incident_checks("project-1", "token", 123), rows)
        url = request.call_args.args[1]
        self.assertIn("/projects/project-1/detection-checks?", url)
        self.assertIn("githubDeploymentId=123", url)

    def test_failure_record_contains_error_and_runner_logs(self):
        import scripts.run_bench as runner

        with tempfile.TemporaryDirectory() as tmp:
            log_path = Path(tmp) / "runner.log"
            log_path.write_text("compose failed\n", encoding="utf-8")
            failure_path = Path(tmp) / "failure.json"
            previous_log_path = runner.ACTIVE_LOG_PATH
            runner.ACTIVE_LOG_PATH = log_path
            try:
                _write_failure(failure_path, RuntimeError("compose unavailable"), "failed")
            finally:
                runner.ACTIVE_LOG_PATH = previous_log_path
            record = json.loads(failure_path.read_text(encoding="utf-8"))
        self.assertEqual(record["error"]["message"], "compose unavailable")
        self.assertIn("compose failed", record["log_tail"])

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
            # False alarm rates come only from a soak run; decoys alone give none.
            self.assertIsNone(summary["detection"]["false_alarms_per_service_day"])
            self.assertEqual(summary["attribution"]["status"], "STUB_STAGE_2")
            self.assertTrue((run_dir / "summary.md").exists())

    def test_eval_reports_no_false_alarm_rate_without_decoys(self):
        with tempfile.TemporaryDirectory() as tmp:
            run_dir = Path(tmp) / "run_no_decoys"
            run_dir.mkdir(parents=True)
            (run_dir / "raw_results.json").write_text(json.dumps([
                {
                    "scenario_id": "fault",
                    "app": "nest-demo",
                    "split": "train",
                    "fault_type": "null_deref",
                    "expected_detection": True,
                    "detected": True,
                    "detection_latency_s": 30.0,
                    "incident_id": "inc-1",
                },
            ]), encoding="utf-8")
            summary = evaluate_run(run_dir)
        self.assertIsNone(summary["detection"]["false_alarms_per_service_day"])

    def test_evaluator_derives_action_and_pass_without_mutating_raw_results(self):
        with tempfile.TemporaryDirectory() as tmp:
            run_dir = Path(tmp) / "run_actions"
            run_dir.mkdir(parents=True)
            raw_path = run_dir / "raw_results.json"
            raw_path.write_text(json.dumps([
                {
                    "scenario_id": "infra",
                    "app": "nest-demo",
                    "split": "train",
                    "fault_type": "infrastructure",
                    "expected_detection": True,
                    "expected_action": "not_code_change",
                    "detected": True,
                    "cause_hints": {"verdict": "LIKELY_NOT_CODE"},
                    "detection_latency_s": 30.0,
                    "incident_id": "inc-1",
                },
                {
                    "scenario_id": "wrong-label",
                    "app": "nest-demo",
                    "split": "train",
                    "fault_type": "null_deref",
                    "expected_detection": True,
                    "expected_action": "code_change",
                    "detected": True,
                    "cause_hints": {"verdict": "LIKELY_NOT_CODE"},
                    "detection_latency_s": 30.0,
                    "incident_id": "inc-2",
                },
            ]), encoding="utf-8")
            original_raw = raw_path.read_bytes()
            summary = evaluate_run(run_dir)
            self.assertEqual(raw_path.read_bytes(), original_raw)

        self.assertEqual(summary["scenarios"][0]["actual_action"], "not_code_change")
        self.assertTrue(summary["scenarios"][0]["passed"])
        self.assertEqual(summary["scenarios"][1]["actual_action"], "not_code_change")
        self.assertFalse(summary["scenarios"][1]["passed"])


if __name__ == "__main__":
    unittest.main()
