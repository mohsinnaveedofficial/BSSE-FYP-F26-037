"""Ranking and no-code-culprit metrics."""
from __future__ import annotations

import unittest

from opsintel_ml import evaluate
from opsintel_ml.rankers import RankingResult, ScoredCommit
from tests.helpers import commit, incident


class RankingMetrics(unittest.TestCase):
    def test_values(self):
        m = evaluate.ranking_metrics([1, 2, 4, None])
        self.assertEqual(m["n"], 4)
        self.assertEqual(m["top1"], 0.25)
        self.assertEqual(m["top3"], 0.5)
        self.assertEqual(m["mrr"], round((1 + 0.5 + 0.25 + 0) / 4, 4))

    def test_empty(self):
        self.assertEqual(evaluate.ranking_metrics([]), {"n": 0, "top1": None, "top3": None, "mrr": None})

    def test_perfect(self):
        self.assertEqual(evaluate.ranking_metrics([1, 1]), {"n": 2, "top1": 1.0, "top3": 1.0, "mrr": 1.0})


class NoCodeMetrics(unittest.TestCase):
    def test_accuracy(self):
        m = evaluate.no_code_metrics([(True, True), (False, False), (True, False), (False, True)])
        self.assertEqual(m["accuracy"], 0.5)
        self.assertEqual(m["true_no_code"], 2)
        self.assertEqual(m["predicted_no_code"], 2)
        self.assertEqual(m["correct_no_code"], 1)

    def test_empty(self):
        self.assertIsNone(evaluate.no_code_metrics([])["accuracy"])


def example(eid, culprit, cands, fault="null_deref", difficulty="easy", scenario_type="plain_fault",
            split="train", synthetic=False):
    return {"example_id": eid, "synthetic": synthetic,
            "meta": {"scenario_id": eid, "fault_type": fault, "difficulty": difficulty,
                     "scenario_type": scenario_type, "split": split, "repository": "r"},
            "incident": incident(), "candidates": cands,
            "label": {"culprit_sha": culprit, "existing_ranker_culprit_rank": None}}


class FixedRanker:
    implemented = True
    name = "fixed"

    def __init__(self, orders, no_code):
        self.orders, self.no_code = orders, no_code


class SliceMetrics(unittest.TestCase):
    def test_slices_and_no_code(self):
        exs = [
            example("e1", "a", [commit("a", {"x.ts": None}), commit("b", {"x.ts": None})], scenario_type="multi_suspect"),
            example("e2", "d", [commit("c", {"y.ts": None}), commit("d", {"z.ts": None})], difficulty="hard"),
            example("e3", "none", [commit("e", {})], fault="infrastructure"),
        ]

        def result(order, nc):
            return RankingResult("fixed", [ScoredCommit(s, 1.0 / (i + 1), [], [], i) for i, s in enumerate(order)], nc, [])

        results = {"fixed": {"e1": result(["a", "b"], 0.1), "e2": result(["c", "d"], 0.2), "e3": result(["e"], 0.9)}}
        ranker = type("R", (), {"name": "fixed", "implemented": True})()
        out = evaluate.evaluate(exs, results, [ranker])
        overall = out["overall"]["rankers"]["fixed"]
        self.assertEqual((overall["n"], overall["top1"], overall["mrr"]), (2, 0.5, 0.75))
        self.assertEqual(overall["no_code"]["accuracy"], 1.0)
        self.assertEqual(out["multi_suspect"]["examples"], 1)
        self.assertEqual(out["near_miss"]["examples"], 1)  # e1: b also changes x.ts
        self.assertEqual(out["difficulty=hard"]["rankers"]["fixed"]["top1"], 0.0)
        self.assertEqual(out["fault_type=infrastructure"]["rankers"]["fixed"]["n"], 0)

    def test_near_miss(self):
        self.assertTrue(evaluate.is_near_miss(example("e", "a", [commit("a", {"x": None}), commit("b", {"x": None})])))
        self.assertFalse(evaluate.is_near_miss(example("e", "a", [commit("a", {"x": None}), commit("b", {"y": None})])))
        self.assertFalse(evaluate.is_near_miss(example("e", "none", [commit("a", {"x": None})])))


if __name__ == "__main__":
    unittest.main()
