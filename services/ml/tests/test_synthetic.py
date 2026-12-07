"""Synthetic expansion: labelled, kept out of held-out, deterministic.

The integration test generates one app history in a temp directory with the
bench's own git tooling (no Docker).
"""
from __future__ import annotations

import copy
import unittest

from opsintel_ml import dataset, evidence, synthetic


class ThrownError(unittest.TestCase):
    def test_js_and_python_literals(self):
        js = {"patches": [{"replacement": "    throw new Error('{error_message}');"}]}
        self.assertEqual(synthetic.thrown_error(js, {"error_message": "boom"}), ("Error", "boom"))
        py = {"patches": [{"replacement": '    raise RuntimeError("{msg}")'}]}
        self.assertEqual(synthetic.thrown_error(py, {"msg": "down"}), ("RuntimeError", "down"))
        self.assertIsNone(synthetic.thrown_error({"patches": [{"replacement": "    if (true) {"}]}, {}))


class StackText(unittest.TestCase):
    def test_parses_back_to_the_frame(self):
        for lang, path, fn in (("node", "src/orders/orders.controller.ts", "OrdersController.list"),
                               ("python", "app/routes/orders.py", "list_orders")):
            text = synthetic.stack_text(lang, "Error", "boom", path, fn, 19)
            frames = [f for f in evidence.parse_stack_trace(text)["frames"] if f["is_app"]]
            self.assertEqual((frames[0]["repo_path"], frames[0]["function"], frames[0]["line"]), (path, fn, 19))


class Integration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        manifest = dataset.load_manifest()
        one = copy.deepcopy(manifest)
        one["scenarios"] = [s for s in manifest["scenarios"]
                            if s["id"] in ("fastapi-unhandled-exc-users", "fastapi-decoy-docs")]
        cls.manifest = one
        cls.a = synthetic.build_synthetic_examples(one, [])
        cls.b = synthetic.build_synthetic_examples(one, [])

    def test_labelled_and_never_held_out(self):
        examples, skipped = self.a
        self.assertEqual(len(examples), 1)
        ex = examples[0]
        self.assertTrue(ex["synthetic"])
        self.assertEqual(ex["meta"]["split"], synthetic.SYNTHETIC_SPLIT)
        self.assertIn("synthetic", ex["meta"]["quality_flags"])
        self.assertIn("frame_derived_from_recipe", ex["meta"]["quality_flags"])
        self.assertEqual(ex["meta"]["repository"], "opsintel-bench/fastapi-demo")
        dataset.check_no_leakage(examples)
        self.assertEqual([s["example_id"] for s in skipped], ["synthetic/fastapi-decoy-docs"])

    def test_frame_comes_from_recipe(self):
        ex = self.a[0][0]
        fr = ex["incident"]["top_app_frames"][0]
        self.assertEqual((fr["repo_path"], fr["function"]), ("app/routes/users.py", "list_users"))
        self.assertIsNotNone(fr["function_span"])
        self.assertEqual(ex["incident"]["error_groups"][0]["message"], "Directory sync client failed")
        culprit = next(c for c in ex["candidates"] if c["sha"] == ex["label"]["culprit_sha"])
        self.assertEqual([f["filename"] for f in culprit["files"]], ["app/routes/users.py"])
        self.assertEqual(len(ex["candidates"]), 4)  # 3 baseline history commits + the fault commit

    def test_scenarios_with_real_runs_are_not_synthesised(self):
        real = [{"meta": {"scenario_id": "fastapi-unhandled-exc-users"}}]
        examples, _ = synthetic.build_synthetic_examples(self.manifest, real)
        self.assertEqual(examples, [])

    def test_deterministic(self):
        self.assertEqual([dataset.dumps(x) for x in self.a[0]], [dataset.dumps(x) for x in self.b[0]])


if __name__ == "__main__":
    unittest.main()
