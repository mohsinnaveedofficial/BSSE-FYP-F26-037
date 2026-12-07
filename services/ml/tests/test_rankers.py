"""Ranker interface, baselines, heuristic and no-code-culprit score."""
from __future__ import annotations

import unittest

from opsintel_ml import rankers as R
from opsintel_ml.rankers import RankingInput, ranking_input
from tests.helpers import PATCH_COMMENT, PATCH_ORDERS, commit, frame, incident

BACKEND_RANKED_SUSPECT_FIELDS = {"sha", "message", "author", "score", "reason", "matchedFiles"}


def release():
    return [
        commit("docs", {"CHANGELOG.md": "@@ -1 +1,2 @@\n x\n+y"}, "chore: release housekeeping 3",
               "2026-02-01T12:15:00Z"),
        commit("near", {"src/orders.ts": PATCH_COMMENT}, "refactor: clarify comments", "2026-02-01T12:05:00Z"),
        commit("bad", {"src/orders.ts": PATCH_ORDERS}, "feat(orders): include notes", "2026-02-01T12:00:00Z"),
    ]


class Interface(unittest.TestCase):
    def test_backend_shape(self):
        inp = RankingInput(incident([frame("src/orders.ts", "Orders.findOne", 12, span=[10, 14])]), release())
        for r in R.all_rankers():
            if not r.implemented:
                continue
            res = r.rank(inp)
            suspects = res.to_ranked_suspects(inp.candidates)
            self.assertEqual(len(suspects), 3, r.name)
            for s in suspects:
                self.assertEqual(set(s), BACKEND_RANKED_SUSPECT_FIELDS, r.name)
                self.assertIsInstance(s["reason"], str)
            self.assertTrue(0.0 <= res.no_code_culprit_score <= 1.0)
            self.assertTrue(all(c.reasons for c in res.ranked), r.name)

    def test_ranking_input_has_no_labels(self):
        ex = {"example_id": "x", "meta": {"scenario_id": "s"}, "label": {"culprit_sha": "bad"},
              "incident": incident(), "candidates": release()}
        inp = ranking_input(ex)
        self.assertEqual(set(vars(inp)), {"incident", "candidates"})
        self.assertNotIn("culprit", repr(inp))
        inp.candidates[0]["message"] = "changed"
        self.assertEqual(ex["candidates"][0]["message"], "chore: release housekeeping 3")

    def test_llm_stub_is_marked_and_not_implemented(self):
        stub = R.LlmOnlyRankerStub()
        self.assertFalse(stub.implemented)
        self.assertIn("stub", stub.label.lower())
        with self.assertRaises(NotImplementedError):
            stub.rank(RankingInput(incident(), release()))


class Baselines(unittest.TestCase):
    def test_latest(self):
        res = R.LatestCommitRanker().rank(RankingInput(incident(), release()))
        self.assertEqual([c.sha for c in res.ranked], ["docs", "near", "bad"])
        self.assertEqual(res.no_code_culprit_score, 0.0)

    def test_file_overlap_ties_go_to_newer(self):
        inp = RankingInput(incident([frame("src/orders.ts", "Orders.findOne", 12)]), release())
        res = R.FileOverlapRanker().rank(inp)
        self.assertEqual([c.sha for c in res.ranked], ["near", "bad", "docs"])
        self.assertEqual(res.no_code_culprit_score, 0.0)

    def test_file_overlap_no_code_when_frames_match_nothing(self):
        inp = RankingInput(incident([frame("src/payments.ts", "Pay.run", 3)]), release())
        self.assertEqual(R.FileOverlapRanker().rank(inp).no_code_culprit_score, 1.0)

    def test_file_overlap_without_frames_is_latest_order(self):
        res = R.FileOverlapRanker().rank(RankingInput(incident(), release()))
        self.assertEqual([c.sha for c in res.ranked], ["docs", "near", "bad"])
        self.assertEqual(res.no_code_culprit_score, 0.0)


class Heuristic(unittest.TestCase):
    def test_frame_evidence_beats_near_miss(self):
        inp = RankingInput(incident([frame("src/orders.ts", "Orders.findOne", 12, span=[10, 14])]), release())
        res = R.HeuristicRanker().rank(inp)
        self.assertEqual(res.ranked[0].sha, "bad")
        self.assertIn("changes the function that contains the failing line", res.ranked[0].reasons)
        self.assertLessEqual(len(res.ranked[0].reasons), 3)

    def test_reasons_are_top_contributions(self):
        h = R.HeuristicRanker()
        res = h.rank(RankingInput(incident(), release()))
        docs = next(c for c in res.ranked if c.sha == "docs")
        self.assertEqual(docs.reasons[0], "documentation-only change (lowers suspicion)")

    def test_zero_weights_give_zero_scores(self):
        h = R.HeuristicRanker(weights={k: 0.0 for k in R.HEURISTIC_WEIGHTS})
        res = h.rank(RankingInput(incident(), release()))
        self.assertEqual({c.score for c in res.ranked}, {0.0})
        self.assertEqual([c.sha for c in res.ranked], ["docs", "near", "bad"])  # tie-break: newest first


class MessageKeywords(unittest.TestCase):
    def test_keyword_weights_are_off_in_the_heuristic(self):
        for key in ("msg_fix", "msg_bump", "msg_refactor", "msg_housekeeping"):
            self.assertEqual(R.HEURISTIC_WEIGHTS[key], 0.0, key)

    def test_message_does_not_change_heuristic_scores(self):
        a = release()
        b = release()
        for c in b:
            c["message"] = "fix: refactor housekeeping bump"
        ra = R.HeuristicRanker().rank(RankingInput(incident(), a))
        rb = R.HeuristicRanker().rank(RankingInput(incident(), b))
        self.assertEqual([(c.sha, c.score) for c in ra.ranked], [(c.sha, c.score) for c in rb.ranked])

    def test_reference_variant_uses_the_old_weights(self):
        r = R.HeuristicWithMessageKeywords()
        self.assertEqual(r.w["msg_refactor"], -0.5)
        self.assertEqual(r.w["msg_housekeeping"], -0.7)
        self.assertIn(r.name, [x.name for x in R.all_rankers()])


class NoCodeScore(unittest.TestCase):
    def score(self, **kw):
        res = R.HeuristicRanker().rank(RankingInput(incident(**kw), release()))
        return res.no_code_culprit_score, res.predicts_no_code_culprit()

    def test_infrastructure_signals(self):
        self.assertEqual(self.score(verdict="LIKELY_NOT_CODE", no_app_src=True), (1.0, True))

    def test_code_signals(self):
        s, p = self.score(verdict="LIKELY_CODE_CHANGE", no_app_src=False)
        self.assertFalse(p)
        self.assertEqual(s, 0.0)

    def test_uncertain_or_missing(self):
        self.assertEqual(self.score(verdict="UNCERTAIN"), (0.2, False))
        self.assertEqual(self.score(), (0.2, False))

    def test_either_signal_alone_is_enough(self):
        self.assertEqual(self.score(verdict="LIKELY_NOT_CODE"), (0.65, True))
        self.assertEqual(self.score(no_app_src=True), (0.65, True))
        self.assertEqual(self.score(verdict="LIKELY_NOT_CODE", no_app_src=False), (0.55, True))
        self.assertEqual(self.score(verdict="LIKELY_CODE_CHANGE", no_app_src=True), (0.35, False))

    def test_frame_evidence_lowers_no_code(self):
        inc = incident([frame("src/orders.ts", "Orders.findOne", 12, span=[10, 14])],
                       verdict="LIKELY_NOT_CODE")
        res = R.HeuristicRanker().rank(RankingInput(inc, release()))
        self.assertAlmostEqual(res.no_code_culprit_score, 0.35)


class ExistingPort(unittest.TestCase):
    def test_fallback_scores(self):
        res = R.ExistingNaiveRanker().rank(RankingInput(incident(), release()))
        self.assertEqual([(c.sha, c.score) for c in res.ranked], [("docs", 30), ("near", 25), ("bad", 20)])

    def test_file_and_function_match(self):
        inc = incident()
        inc["error_groups"] = [{"frames": [{"file": "/app/src/orders.ts", "repo_path": "src/orders.ts",
                                            "function": "findOne", "is_app": True, "is_native": False}]}]
        res = R.ExistingNaiveRanker().rank(RankingInput(inc, release()))
        self.assertEqual(res.ranked[0].sha, "bad")      # 50 + 40: patch mentions findOne
        self.assertEqual(res.ranked[0].score, 90)
        self.assertEqual(res.ranked[1].sha, "near")     # 50: same file only


if __name__ == "__main__":
    unittest.main()
