"""Frame -> repository file resolution for compiled and installed code."""
from __future__ import annotations

import unittest

from opsintel_ml import evidence
from opsintel_ml.features import commit_features
from tests.helpers import PATCH_ORDERS, commit, incident

NEST = ["package.json", "src/main.ts", "src/orders/orders.controller.ts", "src/users/users.controller.ts"]


def resolve(file, repo, source_file=None, mapping=None, prefixes=None):
    cfg = evidence.merge_path_mapping(mapping, prefixes)
    return evidence.resolve_frame_file({"file": file, "source_file": source_file}, repo, cfg)


class CompiledNode(unittest.TestCase):
    def test_dist_js_matches_src_ts(self):
        for f in ("/app/dist/orders/orders.controller.js", "dist/orders/orders.controller.js",
                  "src/orders/orders.controller.js"):
            with self.subTest(f):
                r = resolve(f, NEST)
                self.assertEqual((r["status"], r["file"], r["method"]),
                                 ("matched", "src/orders/orders.controller.ts", "mapped"))

    def test_source_map_first(self):
        r = resolve("/app/dist/bundle.js", NEST, source_file="webpack://app/./src/orders/orders.controller.ts")
        self.assertEqual((r["status"], r["method"]), ("matched", "source-map"))

    def test_runtime_source_mapped_path_is_exact(self):
        r = resolve("/app/src/orders/orders.controller.ts", NEST)
        self.assertEqual((r["file"], r["method"], r["confidence"]), ("src/orders/orders.controller.ts", "exact", 1.0))

    def test_next_server_output(self):
        self.assertEqual(resolve("/app/.next/server/app/page.js", ["app/page.tsx"])["file"], "app/page.tsx")

    def test_project_mapping(self):
        r = resolve("/srv/x/compiled/a.js", ["source/a.ts", "other/a.ts"],
                    mapping={"outputDirs": {"compiled": ["source"]}}, prefixes=["/srv/x/"])
        self.assertEqual((r["status"], r["file"]), ("matched", "source/a.ts"))


class Ambiguity(unittest.TestCase):
    def test_reported_not_guessed(self):
        r = resolve("/app/dist/orders/orders.controller.js",
                    ["src/orders/orders.controller.ts", "orders/orders.controller.ts"])
        self.assertEqual(r, {"status": "ambiguous", "file": None, "method": None, "confidence": 0,
                             "candidates": ["orders/orders.controller.ts", "src/orders/orders.controller.ts"]})

    def test_ambiguous_frame_gives_no_overlap_and_is_listed(self):
        frame = {"file": "/app/dist/orders/orders.controller.js", "repo_path": "src/orders/orders.controller.js",
                 "function": "OrdersController.findOne", "line": 12, "is_app": True, "is_native": False,
                 "depth": 0, "group_rank": 0, "function_span": None}
        inc = incident([frame])
        inc["repository_files"] = ["src/orders/orders.controller.ts", "orders/orders.controller.ts"]
        f = commit_features(inc, [commit("a", {"src/orders/orders.controller.ts": PATCH_ORDERS})], 0)
        self.assertEqual(f["frame_file_overlap"], 0.0)
        self.assertEqual(f["frame_files_matched"], [])
        self.assertEqual(f["frame_files_ambiguous"], ["orders/orders.controller.ts", "src/orders/orders.controller.ts"])
        self.assertFalse(f["touches_failing_function"])

    def test_same_frame_matches_with_a_clean_tree(self):
        frame = {"file": "/app/dist/orders/orders.controller.js", "repo_path": "src/orders/orders.controller.js",
                 "function": "OrdersController.findOne", "line": 12, "is_app": True, "is_native": False,
                 "depth": 0, "group_rank": 0, "function_span": [10, 14]}
        inc = incident([frame])
        inc["repository_files"] = NEST
        f = commit_features(inc, [commit("a", {"src/orders/orders.controller.ts": PATCH_ORDERS})], 0)
        self.assertAlmostEqual(f["frame_file_overlap"], 0.95)
        self.assertTrue(f["touches_failing_function"])


class Python(unittest.TestCase):
    def test_container_path(self):
        r = resolve("/app/app/routes/orders.py", ["app/routes/orders.py", "app/routes/users.py"])
        self.assertEqual((r["file"], r["method"]), ("app/routes/orders.py", "exact"))

    def test_site_packages_and_virtualenv(self):
        for f in ("/usr/local/lib/python3.12/site-packages/myapp/routes/orders.py",
                  "/app/.venv/lib/python3.11/site-packages/myapp/routes/orders.py",
                  "/opt/venv/lib/python3.12/site-packages/myapp/routes/__pycache__/orders.cpython-312.pyc"):
            with self.subTest(f):
                r = resolve(f, ["src/myapp/routes/orders.py", "src/myapp/routes/users.py"])
                self.assertEqual((r["status"], r["file"], r["method"]),
                                 ("matched", "src/myapp/routes/orders.py", "python-package"))

    def test_python_ambiguity(self):
        r = resolve("/usr/lib/python3/dist-packages/myapp/x.py", ["myapp/x.py", "src/myapp/x.py"])
        self.assertEqual(r["status"], "ambiguous")


if __name__ == "__main__":
    unittest.main()
