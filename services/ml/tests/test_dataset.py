"""Dataset built from the saved bench results: contents, split, leakage, determinism.

Reads bench/results and the git copies saved there; nothing is run.
"""
from __future__ import annotations

import copy
import json
import tempfile
import unittest
from pathlib import Path

from opsintel_ml import config, dataset, evaluate
from opsintel_ml.rankers import ExistingNaiveRanker, ranking_input

RESULTS = config.BENCH_DIR / "results"
MANIFEST = dataset.load_manifest()
_CACHE = {}


def real_examples():
    if "real" not in _CACHE:
        _CACHE["real"] = dataset.build_real_examples(RESULTS, MANIFEST)
    return copy.deepcopy(_CACHE["real"])


class SavedRuns(unittest.TestCase):
    def test_every_detected_run_is_an_example(self):
        examples, skipped = real_examples()
        self.assertEqual(len(examples), 9)
        self.assertEqual(len(skipped), 4)
        self.assertTrue(all("no incident" in s["reason"] for s in skipped))

    def test_required_meta(self):
        examples, _ = real_examples()
        for ex in examples:
            for key in ("scenario_id", "app", "repository", "fault_type", "difficulty", "split"):
                self.assertTrue(ex["meta"][key], (ex["example_id"], key))
            self.assertFalse(ex["synthetic"])

    def test_multi_suspect_case_present_with_saved_rank_four(self):
        examples, _ = real_examples()
        ms = [e for e in examples if e["meta"]["scenario_id"] == "nest-multi-suspect-null-deref"]
        self.assertEqual(len(ms), 3)
        latest = next(e for e in ms if e["meta"]["run_id"] == "20261203T082526866635Z")
        self.assertEqual(latest["label"]["culprit_sha"], "90c4163178577db4bf7c08915eb1336224a0b7ef")
        self.assertEqual(latest["label"]["existing_ranker_culprit_rank"], 4)
        self.assertEqual(len(latest["candidates"]), 7)

    def test_infrastructure_label_is_none(self):
        examples, _ = real_examples()
        infra = [e for e in examples if e["meta"]["fault_type"] == "infrastructure"]
        self.assertEqual(len(infra), 2)
        self.assertTrue(all(e["label"]["culprit_sha"] == config.NO_CODE_CULPRIT for e in infra))

    def test_bench_artifact_is_dropped(self):
        examples, _ = real_examples()
        files = {f["filename"] for e in examples for c in e["candidates"] for f in c["files"]}
        self.assertNotIn(".bench_history.json", files)

    def test_diffs_recovered(self):
        examples, _ = real_examples()
        for e in examples:
            for c in e["candidates"]:
                self.assertNotEqual(c["diff_source"], "unavailable", (e["example_id"], c["sha"]))
                self.assertTrue(all(f["patch"] for f in c["files"]), (e["example_id"], c["sha"]))

    def test_existing_ranker_port_reproduces_saved_order_without_frames(self):
        # Without frames no file matching happens, so the port of the current
        # backend ranker must give exactly the order the backend saved.
        examples, _ = real_examples()
        no_frames = [e for e in examples if not e["incident"]["top_app_frames"]]
        self.assertEqual(len(no_frames), 7)
        for e in no_frames:
            res = ExistingNaiveRanker().rank(ranking_input(e))
            self.assertEqual([c.sha for c in res.ranked], e["label"]["existing_ranker_order"], e["example_id"])

    def test_existing_ranker_with_new_matcher_on_runs_with_frames(self):
        # The saved order came from the old substring matcher, which could not
        # match dist/*.js frames to src/*.ts diffs. Replayed through the new
        # matcher, the culprit moves up; it ties with commits touching the same file.
        expected = {"20261203T105942761638Z": (1, 4), "20261203T110431960035Z": (2, 7)}
        examples, _ = real_examples()
        seen = {}
        for e in examples:
            if e["meta"]["run_id"] in expected:
                res = ExistingNaiveRanker().rank(ranking_input(e))
                seen[e["meta"]["run_id"]] = (res.rank_of(e["label"]["culprit_sha"]), len(res.ranked))
                self.assertNotEqual([c.sha for c in res.ranked], e["label"]["existing_ranker_order"])
        self.assertEqual(seen, expected)


class Split(unittest.TestCase):
    def test_split_follows_repository(self):
        splits = dataset.repository_splits(MANIFEST)
        self.assertEqual(splits, {"opsintel-bench/nest-demo": "train", "opsintel-bench/fastapi-demo": "held_out"})
        examples, _ = real_examples()
        for e in examples:
            self.assertEqual(e["meta"]["split"], splits[e["meta"]["repository"]])

    def test_no_repository_in_train_and_held_out(self):
        examples, _ = real_examples()
        train = {e["meta"]["repository"] for e in examples if e["meta"]["split"] == "train"}
        held = {e["meta"]["repository"] for e in examples if e["meta"]["split"] == "held_out"}
        self.assertEqual(train & held, set())
        dataset.check_no_leakage(examples)

    def test_leakage_check_rejects_overlap(self):
        examples, _ = real_examples()
        bad = copy.deepcopy(examples[:2])
        bad[1]["meta"]["split"] = "held_out"  # same repository as bad[0], now in both splits
        with self.assertRaises(ValueError):
            dataset.check_no_leakage(bad)

    def test_leakage_check_rejects_held_out_synthetic(self):
        examples, _ = real_examples()
        syn = copy.deepcopy(examples[0])
        syn.update(synthetic=True, example_id="synthetic/x")
        syn["meta"].update(split="held_out", repository="opsintel-bench/fastapi-demo")
        with self.assertRaises(ValueError):
            dataset.check_no_leakage([syn])

    def test_two_splits_for_one_repository_is_rejected(self):
        m = copy.deepcopy(MANIFEST)
        m["apps"]["fastapi-demo"]["github_repo_full_name"] = m["apps"]["nest-demo"]["github_repo_full_name"]
        with self.assertRaises(ValueError):
            dataset.repository_splits(m)


class Determinism(unittest.TestCase):
    def test_build_and_write_twice_identical(self):
        a, skipped_a = dataset.build_real_examples(RESULTS, MANIFEST)
        b, skipped_b = dataset.build_real_examples(RESULTS, MANIFEST)
        self.assertEqual([dataset.dumps(x) for x in a], [dataset.dumps(x) for x in b])
        with tempfile.TemporaryDirectory() as t1, tempfile.TemporaryDirectory() as t2:
            m1 = dataset.write_dataset(Path(t1), a, [], skipped_a, [], MANIFEST)
            m2 = dataset.write_dataset(Path(t2), b, [], skipped_b, [], MANIFEST)
            self.assertEqual(m1["content_sha256"], m2["content_sha256"])
            v = f"v{config.DATASET_VERSION}"
            for name in ("real.jsonl", "synthetic.jsonl", "dataset_manifest.json"):
                self.assertEqual((Path(t1) / v / name).read_bytes(), (Path(t2) / v / name).read_bytes(), name)

    def test_comparison_is_deterministic_and_marked_indicative(self):
        examples, skipped = real_examples()
        with tempfile.TemporaryDirectory() as t:
            meta = dataset.write_dataset(Path(t), examples, [], skipped, [], MANIFEST)
            self.assertTrue(meta["indicative_only"])
            _, real, syn = dataset.read_dataset(Path(t) / f"v{config.DATASET_VERSION}")
        r1 = evaluate.compare(meta, real, syn)
        r2 = evaluate.compare(meta, copy.deepcopy(real), copy.deepcopy(syn))
        self.assertEqual(json.dumps(r1, sort_keys=True), json.dumps(r2, sort_keys=True))
        self.assertTrue(r1["indicative_only"])
        self.assertEqual(r1["metrics_status"], config.INDICATIVE_LABEL)
        self.assertEqual(r1["real"]["status"], config.INDICATIVE_LABEL)
        self.assertIn(config.INDICATIVE_LABEL, r1["synthetic"]["status"])
        text = evaluate.render(r1)
        self.assertIn("INDICATIVE ONLY", text)
        self.assertEqual(r1["real"]["held_out_split"]["examples"], 0)
        spot = r1["real"]["spotlight"]
        self.assertEqual(len(spot), 3)
        self.assertTrue(all(s["saved_existing_ranker_rank"] == 4 for s in spot))


class RunsWithFrames(unittest.TestCase):
    """Runs made after the Promtail fix and the commit-message change."""

    RUNS = {"20261203T105942761638Z": "nest-null-deref-orders",
            "20261203T110431960035Z": "nest-multi-suspect-null-deref"}

    def examples(self):
        return [e for e in real_examples()[0] if e["meta"]["run_id"] in self.RUNS]

    def test_frames_reach_the_dataset(self):
        exs = self.examples()
        self.assertEqual(len(exs), 2)
        for e in exs:
            self.assertNotIn("no_stack_frames", e["meta"]["quality_flags"])
            top = e["incident"]["top_app_frames"][0]
            self.assertEqual((top["repo_path"], top["function"]),
                             ("src/orders/orders.controller.js", "OrdersController.findOne"))
            self.assertIsNotNone(top["function_span"])

    def test_labels_come_from_manifest_identifier(self):
        for e in self.examples():
            self.assertEqual(e["label"]["label_source"], "manifest_identifier", e["example_id"])
            ident = next(s for s in MANIFEST["scenarios"] if s["id"] == e["meta"]["scenario_id"])["culprit_identifier"]
            culprit = next(c for c in e["candidates"] if c["sha"] == e["label"]["culprit_sha"])
            self.assertEqual(culprit["message"].split("\n")[0], ident["subject"])

    def test_older_runs_fall_back_to_run_result(self):
        old = [e for e in real_examples()[0]
               if e["meta"]["run_id"] not in self.RUNS and e["label"]["culprit_sha"] != config.NO_CODE_CULPRIT]
        self.assertTrue(old)
        for e in old:
            self.assertEqual(e["label"]["label_source"], "run_result", e["example_id"])
            self.assertIn("label_from_run_result", e["meta"]["quality_flags"])


if __name__ == "__main__":
    unittest.main()
