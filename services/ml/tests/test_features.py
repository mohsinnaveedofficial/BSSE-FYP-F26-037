"""Each feature on small hand-made diffs."""
from __future__ import annotations

import unittest

from opsintel_ml import features as F
from opsintel_ml.features import commit_features, error_identifiers
from tests.helpers import PATCH_COMMENT, PATCH_ORDERS, commit, frame, incident


def feats(inc, cands, i=0):
    return commit_features(inc, cands, i)


class FrameFileOverlap(unittest.TestCase):
    def test_none_without_frames(self):
        f = feats(incident(), [commit("a", {"src/orders.ts": PATCH_ORDERS})])
        self.assertIsNone(f["frame_file_overlap"])
        self.assertIsNone(f["touches_failing_function"])
        self.assertIsNone(f["failing_line_distance"])

    def test_full_overlap_on_exact_match(self):
        inc = incident([frame("src/orders.ts", "Orders.findOne", 12)])
        f = feats(inc, [commit("a", {"src/orders.ts": PATCH_ORDERS})])
        self.assertEqual(f["frame_file_overlap"], 1.0)
        self.assertEqual(f["frame_files_matched"], ["src/orders.ts"])

    def test_weighted_by_depth(self):
        # Frame at depth 0 weighs 1, depth 1 weighs 1/2: matching only the
        # deeper frame gives (1/2) / (1 + 1/2) = 1/3.
        inc = incident([frame("src/orders.ts", "Orders.findOne", 12, depth=0),
                        frame("src/users.ts", "Users.list", 5, depth=1)])
        only_deeper = feats(inc, [commit("a", {"src/users.ts": PATCH_COMMENT})])
        only_top = feats(inc, [commit("b", {"src/orders.ts": PATCH_ORDERS})])
        self.assertAlmostEqual(only_deeper["frame_file_overlap"], 1 / 3, places=5)
        self.assertAlmostEqual(only_top["frame_file_overlap"], 2 / 3, places=5)

    def test_basename_match_uses_backend_confidence(self):
        inc = incident([frame("elsewhere/deep/orders.ts", "Orders.findOne", 12)])
        f = feats(inc, [commit("a", {"src/orders.ts": PATCH_ORDERS})])
        self.assertAlmostEqual(f["frame_file_overlap"], 0.6)

    def test_no_overlap(self):
        inc = incident([frame("src/orders.ts", "Orders.findOne", 12)])
        f = feats(inc, [commit("a", {"src/users.ts": PATCH_COMMENT})])
        self.assertEqual(f["frame_file_overlap"], 0.0)
        self.assertFalse(f["touches_failing_function"])
        self.assertIsNone(f["failing_line_distance"])


class FailingFunctionAndDistance(unittest.TestCase):
    def test_inside_span(self):
        inc = incident([frame("src/orders.ts", "Orders.findOne", 12, span=[10, 14])])
        f = feats(inc, [commit("a", {"src/orders.ts": PATCH_ORDERS})])
        self.assertTrue(f["touches_failing_function"])
        self.assertEqual(f["failing_line_distance"], 1)  # changed line 11, failing line 12

    def test_outside_span(self):
        inc = incident([frame("src/orders.ts", "Orders.findOne", 12, span=[10, 14])])
        f = feats(inc, [commit("a", {"src/orders.ts": PATCH_COMMENT})])
        self.assertFalse(f["touches_failing_function"])
        self.assertEqual(f["failing_line_distance"], 30)  # nearest added line is 42

    def test_name_fallback_without_span(self):
        inc = incident([frame("src/orders.ts", "Orders.findOne", 12)])
        f = feats(inc, [commit("a", {"src/orders.ts": PATCH_ORDERS.replace("   findOne", "-  findOne")})])
        self.assertTrue(f["touches_failing_function"])

    def test_pure_deletion_counts_at_insertion_point(self):
        patch = "@@ -20,2 +20,1 @@\n keep\n-gone"
        inc = incident([frame("src/orders.ts", "Orders.findOne", 25, span=[18, 30])])
        f = feats(inc, [commit("a", {"src/orders.ts": patch})])
        self.assertTrue(f["touches_failing_function"])
        self.assertEqual(f["failing_line_distance"], 5)


class ErrorIdentifiers(unittest.TestCase):
    def test_extraction(self):
        ids = error_identifiers([
            "Cannot read properties of null (reading 'notes')",
            "uuid.v7 is not a function",
            "Missing required env ORDERS_SIGNING_KEY",
            "Order missing not found",
        ])
        for expected in ("notes", "uuid.v7", "uuid", "v7", "ORDERS_SIGNING_KEY"):
            self.assertIn(expected, ids)
        for plain in ("Order", "missing", "Cannot", "properties", "null"):
            self.assertNotIn(plain, ids)

    def test_hits_only_in_added_or_removed_lines(self):
        inc = incident(messages=["Cannot read properties of null (reading 'notes')"])
        # 'notes' is only in a context line of PATCH_ORDERS: not a hit.
        self.assertEqual(feats(inc, [commit("a", {"src/orders.ts": PATCH_ORDERS})])["error_identifier_hits"], 0)
        patch = "@@ -1,1 +1,1 @@\n-const x = 1;\n+const notes = order.metadata.notes;"
        f = feats(inc, [commit("b", {"src/orders.ts": patch})])
        self.assertEqual(f["error_identifier_hits"], 1)
        self.assertEqual(f["error_identifiers_matched"], ["notes"])

    def test_whole_token_match(self):
        inc = incident(messages=["reading 'note'"])
        patch = "@@ -1,0 +1,1 @@\n+// notes about it"
        self.assertEqual(feats(inc, [commit("a", {"x.ts": patch})])["error_identifier_hits"], 0)


class ChangeType(unittest.TestCase):
    def kinds(self, *files):
        return feats(incident(), [commit("a", {f: None for f in files})])

    def test_config(self):
        for f in ("docker-compose.yml", "tsconfig.json", "app/settings.toml", "jest.config.js", "Dockerfile"):
            self.assertTrue(self.kinds(f)["is_config_change"], f)
        self.assertFalse(self.kinds("package.json")["is_config_change"])

    def test_dependency(self):
        for f in ("package.json", "package-lock.json", "requirements.txt", "requirements-dev.txt",
                  "poetry.lock", "go.sum", "yarn.lock"):
            self.assertTrue(self.kinds(f)["is_dependency_change"], f)
        self.assertFalse(self.kinds("src/package.ts")["is_dependency_change"])

    def test_migration_uses_backend_rule(self):
        self.assertTrue(self.kinds("db/migrations/004_drop.sql")["is_migration"])
        self.assertTrue(self.kinds("alembic/versions/abc.py")["is_migration"])
        self.assertFalse(self.kinds("src/migrate.ts")["is_migration"])

    def test_env(self):
        for f in (".env", ".env.production", "deploy/prod.env", "backend/.env.example"):
            self.assertTrue(self.kinds(f)["is_env_file"], f)

    def test_tests_only(self):
        self.assertTrue(self.kinds("src/orders.controller.spec.ts", "tests/test_app.py")["is_tests_only"])
        self.assertFalse(self.kinds("src/orders.controller.spec.ts", "src/orders.ts")["is_tests_only"])

    def test_docs_only(self):
        self.assertTrue(self.kinds("CHANGELOG.md", "docs/guide.rst", "LICENSE")["is_docs_only"])
        self.assertFalse(self.kinds("CHANGELOG.md", "src/a.ts")["is_docs_only"])
        self.assertFalse(self.kinds("requirements.txt")["is_docs_only"])

    def test_application_source(self):
        self.assertTrue(self.kinds("src/a.ts")["touches_application_source"])
        self.assertFalse(self.kinds("tests/test_a.py", "spec/a.ts", "jest.config.ts",
                                    "CHANGELOG.md")["touches_application_source"])
        # Same rule as the backend's isApplicationSourceFile: only a tests/spec
        # path segment excludes a file, so a *.spec.ts file counts as source.
        self.assertTrue(self.kinds("src/a.spec.ts")["touches_application_source"])

    def test_empty_commit_is_not_docs_or_tests_only(self):
        f = feats(incident(), [commit("a", {})])
        self.assertFalse(f["is_docs_only"])
        self.assertFalse(f["is_tests_only"])


class SizeShare(unittest.TestCase):
    def test_lines_and_share(self):
        cands = [commit("a", {"src/orders.ts": PATCH_ORDERS}),   # 1 added + 1 removed
                 commit("b", {"src/orders.ts": PATCH_COMMENT})]  # 2 added
        a, b = feats(incident(), cands, 0), feats(incident(), cands, 1)
        self.assertEqual((a["lines_changed"], b["lines_changed"]), (2, 2))
        self.assertEqual((a["release_change_share"], b["release_change_share"]), (0.5, 0.5))
        self.assertEqual(a["files_changed"], 1)

    def test_zero_release_lines(self):
        f = feats(incident(), [commit("a", {"x.bin": None})])
        self.assertEqual(f["release_change_share"], 0.0)


class PositionAndTime(unittest.TestCase):
    def test_position_and_minutes(self):
        cands = [commit("new", {}, authored="2026-02-01T12:50:00Z"),
                 commit("mid", {}, authored="2026-02-01T12:30:00Z"),
                 commit("old", {}, authored="2026-02-01T12:00:00Z")]
        inc = incident(deploy_at="2026-02-01T13:00:00Z")
        rows = [feats(inc, cands, i) for i in range(3)]
        self.assertEqual([r["position_from_newest"] for r in rows], [0, 1, 2])
        self.assertEqual([r["relative_position"] for r in rows], [0.0, 0.5, 1.0])
        self.assertEqual([r["minutes_before_deploy"] for r in rows], [10.0, 30.0, 60.0])

    def test_unknown_time(self):
        c = commit("a", {})
        c["authoredAt"] = None
        f = feats(incident(), [c])
        self.assertIsNone(f["minutes_before_deploy"])
        self.assertEqual(f["relative_position"], 0.0)


class SharedFiles(unittest.TestCase):
    def test_shared(self):
        cands = [commit("a", {"src/orders.ts": None, "src/x.ts": None}),
                 commit("b", {"src/orders.ts": None}),
                 commit("c", {"README.md": None})]
        self.assertEqual(feats(incident(), cands, 0)["files_shared_with_other_commits"], 1)
        self.assertTrue(feats(incident(), cands, 1)["shares_file_with_other_commit"])
        self.assertFalse(feats(incident(), cands, 2)["shares_file_with_other_commit"])


class MessageKeywords(unittest.TestCase):
    def test_keywords(self):
        def kw(msg):
            f = feats(incident(), [commit("a", {}, message=msg)])
            return [k for k in ("msg_fix", "msg_refactor", "msg_bump", "msg_housekeeping") if f[k]]
        self.assertEqual(kw("fix(orders): handle null"), ["msg_fix"])
        self.assertEqual(kw("Fixed a bug"), ["msg_fix"])
        self.assertEqual(kw("refactor: clarify comments"), ["msg_refactor"])
        self.assertEqual(kw("chore(deps): bump uuid"), ["msg_bump"])
        self.assertEqual(kw("chore: release housekeeping 3"), ["msg_housekeeping"])
        self.assertEqual(kw("feat: prefix fixture"), [])  # "prefix"/"fixture" are not "fix"


class Documentation(unittest.TestCase):
    def test_every_feature_is_documented(self):
        f = feats(incident([frame("src/orders.ts", "Orders.findOne", 12)], ["x"]),
                  [commit("a", {"src/orders.ts": PATCH_ORDERS})])
        undocumented = set(f) - {"sha"} - set(F.FEATURE_DOCS)
        self.assertEqual(undocumented, set())
        self.assertEqual(set(F.FEATURE_DOCS) - set(f), set())


if __name__ == "__main__":
    unittest.main()
