#!/usr/bin/env python3
"""Unit tests for the unattended batch runner. None of these start Docker."""

from __future__ import annotations

import datetime
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Any, Dict, Optional
from unittest.mock import patch

BENCH_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BENCH_ROOT))

from scripts import run_batch as rb  # noqa: E402
from scripts import run_bench as rbench  # noqa: E402

IDENTITY = {"commit": "c" * 40, "dirty": False, "tracked_diff_sha256": "d" * 64}
SCENARIO_ID = {"commit": "c" * 40, "dirty": False, "scenario_identity_sha256": "s" * 64}


def idents(sids):
    """Per-scenario identities, all unchanged from SCENARIO_ID."""
    return {sid: dict(SCENARIO_ID) for sid in sids}
DATASET = "0.1.0"


def scenario(sid: str, app: str = "nest-demo", tags=("smoke",), fault: str = "null_deref",
             detect: bool = True, action: str = "code_change") -> Dict[str, Any]:
    return {"id": sid, "app": app, "tags": list(tags), "fault_type": fault,
            "expected_detection": detect, "expected_action": action, "scenario_type": "plain_fault",
            "difficulty": "easy", "split": "train"}


def write_result(root: Path, run: str, sid: str, *, status: str = "completed",
                 completed: str = "2026-12-08T10:10:00+00:00", started: str = "2026-12-08T10:04:00+00:00",
                 with_metadata: bool = True, commit: Optional[str] = None, dirty: bool = False,
                 scenario_hash: Optional[str] = None, dataset: str = DATASET, detected: bool = True,
                 detect: bool = True, action: str = "code_change", app: str = "nest-demo",
                 fault: str = "null_deref", latency: float = 60.0, verdict: str = "LIKELY_CODE_CHANGE") -> Path:
    sdir = root / run / "scenarios" / sid
    sdir.mkdir(parents=True, exist_ok=True)
    result: Dict[str, Any] = {
        "scenario_id": sid, "app": app, "fault_type": fault,
        "expected_detection": detect, "expected_action": action,
        "detected": detected, "detection_latency_s": latency if detected else None,
        "cause_hints": {"verdict": verdict},
        "completed_at": completed,
        "timestamps": {"scenario_started_at": started, "completed_at": completed},
    }
    if with_metadata:
        result["metadata"] = {
            "code_version": {"commit": commit or SCENARIO_ID["commit"], "dirty": dirty,
                             "scenario_identity_sha256": scenario_hash or SCENARIO_ID["scenario_identity_sha256"]},
            "dataset_version": dataset,
        }
    (sdir / "result.json").write_text(json.dumps(result), encoding="utf-8")
    (sdir / "run_metadata.json").write_text(json.dumps({"status": status}), encoding="utf-8")
    return sdir


class Selection(unittest.TestCase):
    CATALOG = [
        scenario("a-one", app="nest-demo", tags=("smoke", "crash")),
        scenario("a-two", app="nest-demo", tags=("crash",)),
        scenario("b-one", app="fastapi-demo", tags=("smoke",)),
        scenario("b-two", app="fastapi-demo", tags=("latency",)),
    ]

    def test_filters_combine_and_keep_manifest_order(self):
        ids = [s["id"] for s in rb.select_scenarios(self.CATALOG, tag="smoke")]
        self.assertEqual(ids, ["a-one", "b-one"])
        ids = [s["id"] for s in rb.select_scenarios(self.CATALOG, app="nest-demo", tag="crash")]
        self.assertEqual(ids, ["a-one", "a-two"])

    def test_ids_and_limit(self):
        ids = [s["id"] for s in rb.select_scenarios(self.CATALOG, ids=["b-two", "a-one"])]
        self.assertEqual(ids, ["a-one", "b-two"])
        self.assertEqual(len(rb.select_scenarios(self.CATALOG, limit=3)), 3)
        self.assertEqual(rb.select_scenarios(self.CATALOG, app="fastapi-demo", limit=1)[0]["id"], "b-one")

    def test_unknown_id_is_an_error(self):
        with self.assertRaises(ValueError):
            rb.select_scenarios(self.CATALOG, ids=["nope"])

    def test_attempt_policy_is_one_retry(self):
        self.assertTrue(rb.may_retry(1))
        self.assertFalse(rb.may_retry(2))


class ValidityAndResume(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def latest(self, sids):
        return rb.find_latest_valid(self.root, sids, idents(sids), DATASET)

    def test_completed_result_at_current_code_is_valid(self):
        write_result(self.root, "run1", "s1")
        latest, rejected = self.latest(["s1"])
        self.assertEqual(latest["s1"]["run_id"], "run1")
        self.assertEqual(rejected, [])

    def test_each_invalid_kind_is_rejected_with_a_reason(self):
        write_result(self.root, "r-legacy", "s1", with_metadata=False)
        write_result(self.root, "r-failed", "s1", status="failed")
        write_result(self.root, "r-dirty", "s1", dirty=True)
        write_result(self.root, "r-other-inputs", "s1", scenario_hash="e" * 64)
        write_result(self.root, "r-other-dataset", "s1", dataset="0.0.9")
        latest, rejected = self.latest(["s1"])
        self.assertNotIn("s1", latest)
        reasons = {r["run"]: r["reason"] for r in rejected}
        self.assertEqual(reasons["r-legacy"], "legacy result without code or dataset metadata")
        self.assertEqual(reasons["r-failed"], "attempt status failed")
        self.assertEqual(reasons["r-dirty"], "saved from uncommitted code")
        self.assertEqual(reasons["r-other-inputs"],
                         "saved from different scenario inputs (app, recipe, manifest, detector or runner)")
        self.assertIn("dataset v0.0.9", reasons["r-other-dataset"])

    def test_commit_change_alone_does_not_invalidate(self):
        write_result(self.root, "run1", "s1", commit="a" * 40)
        latest, rejected = self.latest(["s1"])
        self.assertIn("s1", latest)
        self.assertEqual(rejected, [])

    def test_changed_inputs_invalidate_only_that_scenario(self):
        write_result(self.root, "run1", "s1")
        write_result(self.root, "run1", "s2")
        # s2's app, recipe, manifest entry, detector or runner changed; s1's did not.
        identities = idents(["s1", "s2"])
        identities["s2"]["scenario_identity_sha256"] = "x" * 64
        latest, rejected = rb.find_latest_valid(self.root, ["s1", "s2"], identities, DATASET)
        self.assertIn("s1", latest)
        self.assertNotIn("s2", latest)
        self.assertEqual([r["scenario"] for r in rejected], ["s2"])

    def test_latest_valid_result_wins(self):
        write_result(self.root, "older", "s1", completed="2026-12-08T10:00:00+00:00")
        write_result(self.root, "newer", "s1", completed="2026-12-08T11:00:00+00:00")
        write_result(self.root, "newest-but-invalid", "s1", completed="2026-12-08T12:00:00+00:00", dirty=True)
        latest, _ = self.latest(["s1"])
        self.assertEqual(latest["s1"]["run_id"], "newer")

    def test_plan_skips_valid_and_runs_the_rest(self):
        write_result(self.root, "run1", "s1")
        latest, _ = self.latest(["s1", "s2"])
        decisions = {d["id"]: d for d in rb.plan([scenario("s1"), scenario("s2")], latest)}
        self.assertEqual(decisions["s1"]["action"], "skip")
        self.assertEqual(decisions["s2"]["action"], "run")

    def test_resume_reruns_a_scenario_whose_last_attempt_failed(self):
        previous = {"scenarios": {"s2": {"status": "failed", "last_error": "traffic not flowing"}}}
        decisions = {d["id"]: d for d in rb.plan([scenario("s2")], {}, previous)}
        self.assertEqual(decisions["s2"]["action"], "run")
        self.assertIn("traffic not flowing", decisions["s2"]["reason"])

    def test_resume_state_round_trip(self):
        path = self.root / "batch_state.json"
        state = rb.new_state("b1", IDENTITY, DATASET, ["s1", "s2"])
        state["scenarios"]["s1"].update(status="completed", attempts=1)
        rb.save_state(path, state)
        loaded = rb.load_state(path)
        self.assertEqual(loaded["batch_id"], "b1")
        self.assertEqual(loaded["scenarios"]["s1"]["status"], "completed")
        self.assertEqual(loaded["queue"], ["s1", "s2"])
        self.assertFalse(path.with_suffix(".json.tmp").exists())

    def test_estimate_uses_past_completed_runs_or_the_default(self):
        write_result(self.root, "old1", "s1", started="2026-12-01T10:00:00+00:00", completed="2026-12-01T10:05:00+00:00")
        write_result(self.root, "old2", "s1", started="2026-12-02T10:00:00+00:00", completed="2026-12-02T10:07:00+00:00")
        write_result(self.root, "old3", "s1", status="failed", started="2026-12-03T10:00:00+00:00",
                     completed="2026-12-03T10:50:00+00:00")
        est = rb.estimate_seconds(["s1", "s2"], self.root)
        self.assertEqual(est["s1"], (360.0, "median of 2 past run(s)"))
        self.assertEqual(est["s2"][0], rb.DEFAULT_SCENARIO_SECONDS)
        self.assertIn("default", est["s2"][1])


class Report(unittest.TestCase):
    def test_gate_uses_only_the_latest_valid_result_per_scenario(self):
        root = Path(tempfile.mkdtemp())
        try:
            write_result(root, "old", "s1", detected=False, completed="2026-12-01T10:00:00+00:00")
            write_result(root, "good", "s1", detected=True, completed="2026-12-08T10:00:00+00:00")
            write_result(root, "legacy", "s2", with_metadata=False, detected=False)
            scenarios = [scenario("s1"), scenario("s2")]
            latest, _ = rb.find_latest_valid(root, ["s1", "s2"], idents(["s1", "s2"]), DATASET)
            report = rb.build_report(scenarios, latest, {"dataset_version": DATASET}, IDENTITY, "b1")
            self.assertEqual(report["gate"]["valid_scenarios"], 1)
            # folder is <root>/<run>/scenarios/<sid>, so the run name is the third part from the end
            self.assertEqual(Path(report["rows"][0]["folder"]).parts[-3], "good")
            self.assertFalse(report["rows"][1]["valid"])
        finally:
            import shutil
            shutil.rmtree(root, ignore_errors=True)

    def test_totals_are_marked_indicative_below_twenty_scenarios(self):
        scenarios = [scenario(f"s{i}", app="nest-demo" if i % 2 else "fastapi-demo") for i in range(6)]
        report = rb.build_report(scenarios, {}, {"dataset_version": DATASET}, IDENTITY, "b1")
        self.assertTrue(report["by_app"]["nest-demo"]["indicative_only"])
        self.assertTrue(report["by_fault_type"]["null_deref"]["indicative_only"])
        self.assertTrue(report["gate"]["indicative_only"])
        self.assertIn("[indicative only]", rb.format_report(report))

    def test_not_indicative_at_twenty_or_more(self):
        root = Path(tempfile.mkdtemp())
        try:
            sids = [f"s{i}" for i in range(20)]
            for sid in sids:
                write_result(root, "run1", sid)
            latest, _ = rb.find_latest_valid(root, sids, idents(sids), DATASET)
            scenarios = [scenario(sid) for sid in sids]
            report = rb.build_report(scenarios, latest, {"dataset_version": DATASET}, IDENTITY, "b1")
            self.assertEqual(report["gate"]["valid_scenarios"], 20)
            self.assertFalse(report["by_fault_type"]["null_deref"]["indicative_only"])
            self.assertFalse(report["gate"]["indicative_only"])
        finally:
            import shutil
            shutil.rmtree(root, ignore_errors=True)


class RunBenchGuards(unittest.TestCase):
    def test_stale_backend_is_refused(self):
        with patch.dict(os.environ, {"BENCH_EXPECT_BACKEND_IMAGE": "sha256:newnew"}), \
                patch.object(rbench, "_compose", return_value=subprocess.CompletedProcess([], 0, "cid123\n", "")), \
                patch.object(rbench.subprocess, "run",
                             return_value=subprocess.CompletedProcess([], 0, "sha256:oldold\n", "")):
            with self.assertRaises(rbench.StaleBackendError):
                rbench._verify_backend_image()

    def test_matching_backend_is_accepted(self):
        with patch.dict(os.environ, {"BENCH_EXPECT_BACKEND_IMAGE": "sha256:abc"}), \
                patch.object(rbench, "_compose", return_value=subprocess.CompletedProcess([], 0, "cid\n", "")), \
                patch.object(rbench.subprocess, "run",
                             return_value=subprocess.CompletedProcess([], 0, "sha256:abcdef\n", "")):
            self.assertEqual(rbench._verify_backend_image(), "sha256:abcdef")

    def test_traffic_that_never_answers_is_a_failed_run(self):
        with self.assertRaises(RuntimeError):
            rbench._require_traffic({"sent": 40, "ok": 0}, "baseline")
        rbench._require_traffic({"sent": 40, "ok": 3}, "baseline")
        rbench._require_traffic({"sent": 0, "ok": 0}, "baseline")


class StaleDetection(unittest.TestCase):
    def test_stale_error_found_in_run_root_failure_record(self):
        root = Path(tempfile.mkdtemp())
        try:
            run_dir = root / "run1"
            run_dir.mkdir()
            (run_dir / "failure.json").write_text(
                json.dumps({"error": {"type": rb.STALE_ERROR_TYPE, "message": "stale"}}), encoding="utf-8")
            self.assertTrue(rb.stale_error(run_dir, "s1"))
            self.assertFalse(rb.stale_error(root / "missing", "s1"))
        finally:
            import shutil
            shutil.rmtree(root, ignore_errors=True)


class PreDeployTraffic(unittest.TestCase):
    def _utc(self, seconds_ago: float) -> datetime.datetime:
        return datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(seconds=seconds_ago)

    def test_enough_baseline_traffic_in_the_window_passes_and_is_recorded(self):
        record = rbench._check_pre_deploy_traffic({"ok": 473}, self._utc(75), self._utc(15), 120.0)
        self.assertEqual(record["baseline_ok_requests"], 473)
        self.assertGreaterEqual(record["baseline_traffic_overlap_s"], 55)

    def test_too_few_successful_requests_refuses_to_deploy(self):
        with self.assertRaises(RuntimeError):
            rbench._check_pre_deploy_traffic({"ok": 6}, self._utc(75), self._utc(15), 120.0)

    def test_baseline_that_ended_before_the_window_refuses_to_deploy(self):
        # Traffic stopped 3 minutes ago: the 2-minute pre-deploy window is empty.
        with self.assertRaises(RuntimeError):
            rbench._check_pre_deploy_traffic({"ok": 473}, self._utc(240), self._utc(180), 120.0)


class FalseAlarmRate(unittest.TestCase):
    def _result(self, sid, expected, detected, fault="none"):
        return {"scenario_id": sid, "app": "nest-demo", "fault_type": fault, "scenario_type": "decoy" if not expected else "plain_fault",
                "expected_detection": expected, "expected_action": "none" if not expected else "code_change",
                "detected": detected, "detection_latency_s": 75.0 if detected else None, "cause_hints": None,
                "suspects": [], "incident_checks_count": 2, "post_traffic": {"sent": 500, "ok": 500}}

    def test_rate_comes_from_the_soak_run_not_from_request_counts(self):
        from scripts.eval_results import summarize_results
        results = [self._result("d1", False, True), self._result("d2", False, False),
                   self._result("p1", True, True, "null_deref")]
        soak = {"duration_seconds": 7200, "false_alarm_count": 3}
        s = summarize_results(results, {"dataset_version": DATASET}, "t", "c", soak=soak)
        self.assertEqual(s["detection"]["false_alarms_per_hour"], 1.5)
        self.assertEqual(s["detection"]["false_alarms_per_service_day"], 36.0)
        self.assertEqual(s["detection"]["decoy_pass"], 1)
        self.assertEqual(s["detection"]["decoy_total"], 2)

    def test_soak_line_gives_alarms_per_hour_with_exposure_and_counts(self):
        soak = {"exposure_seconds": 7200.0, "false_alarm_count": 2, "clean_deploys": ["a", "b", "c"],
                "traffic": {"sent": 100, "ok": 99}, "false_alarm_incidents": [{"id": "x1"}, {"id": "x2"}]}
        line = rb._soak_line(soak)
        self.assertEqual(line["alarms_per_hour"], 1.0)
        self.assertEqual(line["exposure_seconds"], 7200.0)
        self.assertEqual(line["clean_deploys"], 3)
        self.assertEqual(line["requests_ok"], 99)
        self.assertIsNone(rb._soak_line(None))

    def test_no_soak_means_no_rate(self):
        from scripts.eval_results import summarize_results
        s = summarize_results([self._result("d1", False, False)], {"dataset_version": DATASET}, "t", "c")
        self.assertIsNone(s["detection"]["false_alarms_per_service_day"])
        self.assertIsNone(s["detection"]["false_alarms_per_hour"])
        self.assertEqual(s["detection"]["decoy_pass"], 1)


class SoakStartGuard(unittest.TestCase):
    """The soak starts only after Prometheus reports the app target up on consecutive checks."""

    @staticmethod
    def _up(value: str):
        return (200, {"data": {"result": [{"value": [0, value]}]}})

    def test_returns_after_three_consecutive_up_checks(self):
        responses = [self._up("1")] * 3
        with patch.object(rbench, "_http_json", side_effect=responses) as http, \
                patch.object(rbench.time, "sleep"):
            rbench._wait_for_target_up("nest-demo", timeout_s=60.0)
        self.assertEqual(http.call_count, 3)

    def test_a_flap_restarts_the_count(self):
        responses = [self._up("1"), self._up("1"), self._up("0"), self._up("1"), self._up("1"), self._up("1")]
        with patch.object(rbench, "_http_json", side_effect=responses) as http, \
                patch.object(rbench.time, "sleep"):
            rbench._wait_for_target_up("nest-demo", timeout_s=60.0)
        self.assertEqual(http.call_count, 6)

    def test_raises_when_the_target_never_comes_up(self):
        with patch.object(rbench, "_http_json", return_value=self._up("0")), \
                patch.object(rbench.time, "sleep"):
            with self.assertRaises(RuntimeError):
                rbench._wait_for_target_up("nest-demo", timeout_s=0.0)


class DryRun(unittest.TestCase):
    def test_dry_run_starts_nothing(self):
        root = Path(tempfile.mkdtemp())
        boom = AssertionError("dry run must not start processes")
        try:
            with patch.object(rb, "_git_metadata", return_value=IDENTITY), \
                    patch.object(rb, "scenario_identity", side_effect=lambda sc: dict(SCENARIO_ID)), \
                    patch.object(rb.subprocess, "run", side_effect=boom), \
                    patch.object(rb.subprocess, "Popen", side_effect=boom):
                code = rb.main(["--dry-run", "--tag", "smoke"], results_root=root)
            self.assertEqual(code, 0)
            self.assertFalse((root / "batch_state.json").exists())
        finally:
            import shutil
            shutil.rmtree(root, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
