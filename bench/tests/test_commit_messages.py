#!/usr/bin/env python3
"""Commit messages must carry no signal about which commit is the culprit."""

from __future__ import annotations

import json
import random
import re
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path
from typing import Dict, List, Tuple

BENCH_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BENCH_ROOT))
sys.path.insert(0, str(BENCH_ROOT / "injectors"))

import commit_messages as cm  # noqa: E402
from injectors.inject_fault import inject_fault, load_recipes  # noqa: E402
from scripts.generate_history import generate_app_history  # noqa: E402

MANIFEST = json.loads((BENCH_ROOT / "manifest.json").read_text(encoding="utf-8"))
RECIPES = load_recipes()
HISTORY_COMMITS = 35
BASE_COMMITS_SENT = 3  # run_bench sends history["commits"][-3:] with the baseline deploy
ALPHA = 0.01
PERMUTATIONS = 2000


def style_of(subject: str) -> str:
    return re.match(r"^([a-z]+)", subject).group(1)


def releases() -> List[List[Tuple[str, bool]]]:
    """Per code-culprit scenario: (style, is_culprit) for every candidate the backend ranks."""
    out = []
    for sc in MANIFEST["scenarios"]:
        if not sc.get("recipe_id"):
            continue
        rows = [(style_of(c["subject"]), c["is_culprit"]) for c in cm.planned_release(sc, RECIPES)]
        for idx in range(HISTORY_COMMITS - BASE_COMMITS_SENT, HISTORY_COMMITS):
            rows.append((cm.message_style(cm.history_key(sc["app"], idx)), False))
        out.append(rows)
    return out


def chi_square(groups: List[List[Tuple[str, bool]]]) -> float:
    """Pearson chi-square of the style x role table."""
    table: Dict[Tuple[str, bool], int] = Counter(r for g in groups for r in g)
    styles = sorted({s for s, _ in table})
    n = sum(table.values())
    stat = 0.0
    for s in styles:
        row = table[(s, True)] + table[(s, False)]
        for role in (True, False):
            col = sum(table[(x, role)] for x in styles)
            expected = row * col / n
            if expected:
                stat += (table[(s, role)] - expected) ** 2 / expected
    return stat


def best_style_rule_top1(groups: List[List[Tuple[str, bool]]]) -> float:
    """Top-1 accuracy of the best "prefer style X" rule, ties scored by expectation."""
    best = 0.0
    for style in cm.STYLES:
        hits = 0.0
        for g in groups:
            preferred = [r for r in g if r[0] == style] or g
            hits += sum(1 for r in preferred if r[1]) / len(preferred)
        best = max(best, hits / len(groups))
    return best


def permuted(groups, rng):
    """Same releases, culprit moved to a uniformly random candidate in each."""
    out = []
    for g in groups:
        k = rng.randrange(len(g))
        out.append([(s, i == k) for i, (s, _) in enumerate(g)])
    return out


class MessageStyleCarriesNoSignal(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.groups = releases()

    def _p_value(self, statistic) -> float:
        observed = statistic(self.groups)
        rng = random.Random(20260201)
        at_least = sum(1 for _ in range(PERMUTATIONS) if statistic(permuted(self.groups, rng)) >= observed - 1e-12)
        return (at_least + 1) / (PERMUTATIONS + 1)

    def test_style_does_not_predict_the_culprit(self):
        # Permutation tests: is the observed association between message style
        # and culprit stronger than when the culprit is a random candidate?
        p_chi = self._p_value(chi_square)
        p_rule = self._p_value(best_style_rule_top1)
        self.assertGreater(p_chi, ALPHA, f"style x culprit association is above chance (chi-square p={p_chi:.4f})")
        self.assertGreater(p_rule, ALPHA, f"a 'prefer style X' rule beats chance (p={p_rule:.4f})")

    def test_the_check_detects_a_leaky_scheme(self):
        # Same releases, but every culprit says "feat" (the old recipes did
        # something similar): the permutation test must reject this.
        leaky = [[("feat" if c else s, c) for s, c in g] for g in self.groups]
        saved = self.groups
        try:
            self.groups = leaky
            self.assertLess(self._p_value(best_style_rule_top1), ALPHA)
            self.assertLess(self._p_value(chi_square), ALPHA)
        finally:
            self.groups = saved

    def test_every_style_is_possible_for_both_roles(self):
        culprit_styles = {s for g in self.groups for s, c in g if c}
        innocent_styles = {s for g in self.groups for s, c in g if not c}
        self.assertTrue(culprit_styles & {"refactor", "chore"}, culprit_styles)
        self.assertTrue({"feat", "fix"} <= innocent_styles, innocent_styles)

    def test_role_is_not_an_input(self):
        # Same key and files give the same subject whatever the commit's role.
        self.assertEqual(cm.commit_message("k", ["src/a.ts"]), cm.commit_message("k", ["src/a.ts"]))
        self.assertNotIn("is_culprit", cm.commit_message.__code__.co_varnames)

    def test_descriptions_hold_no_keyword_features(self):
        for d in cm.DESCRIPTIONS:
            self.assertIsNone(re.search(r"\b(fix|refactor|bump|housekeeping|comment|docs?|note)\w*", d), d)


class ManifestLabels(unittest.TestCase):
    def test_identifier_matches_injector_plan(self):
        for sc in MANIFEST["scenarios"]:
            self.assertEqual(sc["culprit_identifier"], cm.culprit_identifier(sc, RECIPES), sc["id"])

    def test_culprit_subject_is_unique_within_its_release(self):
        # The identifier must pick out one candidate: no other release commit
        # or baseline history commit the backend ranks may share its subject.
        for sc in MANIFEST["scenarios"]:
            if not sc.get("recipe_id"):
                continue
            keys = [cm.release_key(sc["id"], i) for i in range(len(cm.planned_release(sc, RECIPES)))]
            keys += [cm.history_key(sc["app"], i)
                     for i in range(HISTORY_COMMITS - BASE_COMMITS_SENT, HISTORY_COMMITS)]
            numbers = [cm.reference_number(k) for k in keys]
            self.assertEqual(len(numbers), len(set(numbers)), sc["id"])
            self.assertEqual(numbers[0], int(re.search(r"\(#(\d+)\)$", sc["culprit_identifier"]["subject"]).group(1)))


class InjectorOutput(unittest.TestCase):
    def test_culprit_matches_manifest_and_has_no_bench_artifact(self):
        scenario = next(s for s in MANIFEST["scenarios"] if s["id"] == "nest-multi-suspect-null-deref")
        with tempfile.TemporaryDirectory() as tmp:
            repo = Path(tmp) / "nest-demo"
            history = generate_app_history("nest-demo", repo)
            self.assertTrue((repo / ".bench_history.json").exists())
            for commit in history["commits"]:
                self.assertNotIn(".bench_history.json", commit["files"])
            res = inject_fault(
                repo_dir=repo, base_ref="main", recipe_id=scenario["recipe_id"],
                branch_name=f"bench/{scenario['id']}", params=scenario["params"],
                extra_commits=scenario["extra_commits"], near_miss_files=scenario["near_miss_files"],
                scenario_id=scenario["id"],
            )
            culprit = next(c for c in res["release_commits"] if c["is_culprit"])
            self.assertEqual({"subject": culprit["message"], "files": culprit["files"]},
                             scenario["culprit_identifier"])
            for c in res["release_commits"]:
                self.assertNotIn(".bench_history.json", c["files"])
            planned = cm.planned_release(scenario, RECIPES)
            self.assertEqual([(c["message"], c["files"]) for c in res["release_commits"]],
                             [(p["subject"], p["files"]) for p in planned])


if __name__ == "__main__":
    unittest.main()
