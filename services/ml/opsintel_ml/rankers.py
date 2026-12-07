"""Commit rankers behind one interface.

Contract with the backend
-------------------------
The backend's `SuspectRanker` (backend/src/incidents/analyzer/suspect-ranking.service.ts)
takes the release's `Commit[]` and the top stack frames and returns
`RankedSuspect[]` ({sha, message, author, score, reason, matchedFiles}).
Here a ranker takes the same commits (Commit-entity shaped dicts) plus the
incident evidence, and `RankingResult.to_ranked_suspects()` returns exactly the
backend shape, so a ranker can later be served behind that interface without
changing the backend contract. The "no code culprit" score is an extra field
the backend does not consume yet.

Rankers see `RankingInput` only (incident + candidates); scenario metadata and
labels are never passed in.
"""
from __future__ import annotations

import copy
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from . import config, evidence
from .features import example_features


@dataclass(frozen=True)
class RankingInput:
    incident: Dict[str, Any]
    candidates: List[Dict[str, Any]]  # newest first, backend Commit shape


def ranking_input(example: Dict[str, Any]) -> RankingInput:
    """The ranker-visible part of an example (deep copies, no labels or meta)."""
    return RankingInput(incident=copy.deepcopy(example["incident"]),
                        candidates=copy.deepcopy(example["candidates"]))


@dataclass
class ScoredCommit:
    sha: str
    score: float
    reasons: List[str]
    matched_files: List[str] = field(default_factory=list)
    position: int = 0


@dataclass
class RankingResult:
    ranker: str
    ranked: List[ScoredCommit]
    no_code_culprit_score: float
    no_code_reasons: List[str]

    def rank_of(self, sha: str) -> Optional[int]:
        for i, c in enumerate(self.ranked, start=1):
            if c.sha == sha:
                return i
        return None

    def predicts_no_code_culprit(self) -> bool:
        return self.no_code_culprit_score >= config.NO_CODE_THRESHOLD

    def to_ranked_suspects(self, candidates: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """Backend `RankedSuspect[]` shape."""
        by_sha = {c["sha"]: c for c in candidates}
        out = []
        for c in self.ranked:
            commit = by_sha[c.sha]
            out.append({
                "sha": c.sha,
                "message": commit.get("message") or "",
                "author": commit.get("authorName") or commit.get("authorEmail"),
                "score": c.score,
                "reason": "; ".join(c.reasons),
                "matchedFiles": list(c.matched_files),
            })
        return out


def _sorted(scored: List[ScoredCommit]) -> List[ScoredCommit]:
    """Score descending; ties go to the newer commit, then by sha, so output is deterministic."""
    return sorted(scored, key=lambda c: (-c.score, c.position, c.sha))


class Ranker(ABC):
    name: str = ""
    label: str = ""
    implemented: bool = True

    @abstractmethod
    def rank(self, data: RankingInput) -> RankingResult:
        ...


# --------------------------------------------------------------------------- #
# Baseline A: latest commit
# --------------------------------------------------------------------------- #

class LatestCommitRanker(Ranker):
    name = "baseline_a_latest"
    label = "Baseline A: latest commit"

    def rank(self, data: RankingInput) -> RankingResult:
        scored = []
        for i, c in enumerate(data.candidates):
            reason = "newest commit in the release" if i == 0 else f"{_ordinal(i + 1)} newest commit in the release"
            scored.append(ScoredCommit(c["sha"], round(1.0 / (1 + i), 6), [reason], [], i))
        return RankingResult(self.name, _sorted(scored), 0.0,
                             ["this baseline always blames a commit"])


# --------------------------------------------------------------------------- #
# Baseline B: file overlap only
# --------------------------------------------------------------------------- #

class FileOverlapRanker(Ranker):
    name = "baseline_b_file_overlap"
    label = "Baseline B: file overlap only"

    def rank(self, data: RankingInput) -> RankingResult:
        feats = example_features(data.incident, data.candidates)
        has_frames = bool(data.incident.get("top_app_frames"))
        scored = []
        for i, (c, f) in enumerate(zip(data.candidates, feats)):
            overlap = f["frame_file_overlap"] or 0.0
            if not has_frames:
                reasons = ["no stack frames in the incident, so no file evidence"]
            elif overlap > 0:
                reasons = [f"changes {', '.join(f['frame_files_matched'])}, named in the stack frames"]
            else:
                reasons = ["changes no file named in the stack frames"]
            scored.append(ScoredCommit(c["sha"], round(overlap, 6), reasons, f["frame_files_matched"], i))
        any_overlap = any((f["frame_file_overlap"] or 0) > 0 for f in feats)
        if has_frames and not any_overlap:
            return RankingResult(self.name, _sorted(scored), 1.0,
                                 ["no commit changes a file named in the stack frames"])
        return RankingResult(self.name, _sorted(scored), 0.0,
                             ["a commit changes a file in the stack frames" if any_overlap
                              else "no stack frames; this baseline cannot tell"])


# --------------------------------------------------------------------------- #
# Baseline C: LLM only (stub)
# --------------------------------------------------------------------------- #

class LlmOnlyRankerStub(Ranker):
    """NOT IMPLEMENTED. Placeholder so the LLM-only baseline has a slot in every report."""

    name = "baseline_c_llm_only"
    label = "Baseline C: LLM only (stub, not implemented)"
    implemented = False

    def rank(self, data: RankingInput) -> RankingResult:
        raise NotImplementedError("Baseline C (LLM-only) is a stub; LLM calls are out of scope for this part")


# --------------------------------------------------------------------------- #
# Heuristic ranker
# --------------------------------------------------------------------------- #

# Hand-set weights. Positive raises suspicion. They were chosen by reasoning
# about each signal, not fitted; they were set after looking at the saved
# runs, so results on those runs are optimistic.
HEURISTIC_WEIGHTS: Dict[str, float] = {
    "frame_file_overlap": 3.0,          # x overlap (0..1)
    "touches_failing_function": 2.0,
    "failing_line_proximity": 1.5,      # x 1 / (1 + distance / 5)
    "error_identifier_hit": 1.0,        # per identifier, at most 2
    "touches_application_source": 1.0,
    "is_dependency_change": 0.5,
    "is_migration": 0.5,
    "is_config_change": 0.3,
    "is_env_file": 0.3,
    "is_docs_only": -2.0,
    "is_tests_only": -1.5,
    "release_change_share": 0.5,        # x share (0..1)
    "recency": 0.3,                     # x (1 - relative_position)
    # Commit-message keywords are switched off. Bench messages used to encode
    # the culprit's role ("refactor"/"housekeeping" only on innocent commits),
    # so these weights scored the benchmark, not the incident. They stay at 0
    # until there are enough runs with the de-leaked messages to judge them.
    "msg_fix": 0.0,
    "msg_bump": 0.0,
    "msg_refactor": 0.0,
    "msg_housekeeping": 0.0,
    # files_shared_with_other_commits is reported but not scored: it says the
    # evidence is ambiguous, not that this commit is more or less guilty.
}

# The earlier keyword weights, kept only for the with/without comparison.
MESSAGE_KEYWORD_WEIGHTS: Dict[str, float] = {
    "msg_fix": 0.2,
    "msg_bump": 0.3,
    "msg_refactor": -0.5,
    "msg_housekeeping": -0.7,
}

NO_CODE_WEIGHTS: Dict[str, float] = {
    "base": 0.2,
    "verdict_not_code": 0.45,
    "verdict_code": -0.3,
    "no_application_source_changes": 0.45,
    "application_source_changed": -0.1,
    "frame_evidence_for_a_commit": -0.3,
}


class HeuristicRanker(Ranker):
    name = "heuristic"
    label = "Heuristic (hand-set weights)"

    def __init__(self, weights: Optional[Dict[str, float]] = None, max_reasons: int = 3):
        self.w = dict(HEURISTIC_WEIGHTS if weights is None else weights)
        self.max_reasons = max_reasons

    def contributions(self, f: Dict[str, Any]) -> List[Tuple[str, float, str]]:
        w = self.w
        out: List[Tuple[str, float, str]] = []

        def add(key: str, value: float, phrase: str) -> None:
            if value:
                out.append((key, round(value, 6), phrase))

        if f["frame_file_overlap"]:
            add("frame_file_overlap", w["frame_file_overlap"] * f["frame_file_overlap"],
                f"changes {', '.join(f['frame_files_matched'])}, named in the stack frames")
        if f["touches_failing_function"]:
            add("touches_failing_function", w["touches_failing_function"],
                "changes the function that contains the failing line")
        if f["failing_line_distance"] is not None:
            d = f["failing_line_distance"]
            add("failing_line_proximity", w["failing_line_proximity"] / (1 + d / 5.0),
                "changes the failing line" if d == 0 else f"changes code {d} line(s) from the failing line")
        hits = f["error_identifier_hits"]
        if hits:
            add("error_identifier_hit", w["error_identifier_hit"] * min(hits, 2),
                f"adds or removes {', '.join(repr(i) for i in f['error_identifiers_matched'])} "
                f"from the error message")
        if f["touches_application_source"]:
            add("touches_application_source", w["touches_application_source"], "changes application source code")
        for key, phrase in (("is_dependency_change", "changes a dependency manifest or lockfile"),
                            ("is_migration", "changes a database migration"),
                            ("is_config_change", "changes configuration"),
                            ("is_env_file", "changes an environment file"),
                            ("is_docs_only", "documentation-only change"),
                            ("is_tests_only", "tests-only change")):
            if f[key]:
                add(key, w[key], phrase)
        add("release_change_share", w["release_change_share"] * f["release_change_share"],
            f"{round(100 * f['release_change_share'])}% of the lines changed in the release")
        add("recency", w["recency"] * (1 - f["relative_position"]),
            "newest commit in the release" if f["position_from_newest"] == 0
            else f"{_ordinal(f['position_from_newest'] + 1)} newest commit")
        for key, word in (("msg_fix", "fix"), ("msg_bump", "bump"), ("msg_refactor", "refactor"),
                          ("msg_housekeeping", "housekeeping")):
            if f[key]:
                add(key, w[key], f"message says '{word}'")
        return out

    def rank(self, data: RankingInput) -> RankingResult:
        feats = example_features(data.incident, data.candidates)
        scored = []
        for i, (c, f) in enumerate(zip(data.candidates, feats)):
            contrib = self.contributions(f)
            score = round(sum(v for _, v, _ in contrib), 6)
            top = sorted(contrib, key=lambda x: (-abs(x[1]), x[0]))[: self.max_reasons]
            reasons = [p + (" (lowers suspicion)" if v < 0 else "") for _, v, p in top] or ["no evidence either way"]
            scored.append(ScoredCommit(c["sha"], score, reasons, f["frame_files_matched"], i))
        score, reasons = no_code_culprit_score(data.incident, feats)
        return RankingResult(self.name, _sorted(scored), score, reasons)


class HeuristicWithMessageKeywords(HeuristicRanker):
    """Reference only: the heuristic with the earlier message-keyword weights."""

    name = "heuristic_msg_keywords"
    label = "Heuristic + message keywords (reference, leaky on old runs)"

    def __init__(self) -> None:
        super().__init__(weights={**HEURISTIC_WEIGHTS, **MESSAGE_KEYWORD_WEIGHTS})


def no_code_culprit_score(incident: Dict[str, Any], feats: List[Dict[str, Any]]) -> Tuple[float, List[str]]:
    """0..1; >= 0.5 means "this looks like infrastructure, not a code change".

    Uses the backend cause-hint verdict, its "no application source changes"
    feature, and whether any commit has direct stack-frame evidence.
    """
    w = NO_CODE_WEIGHTS
    s = w["base"]
    reasons: List[str] = []
    verdict = (incident.get("cause_hints") or {}).get("verdict")
    if verdict == "LIKELY_NOT_CODE":
        s += w["verdict_not_code"]
        reasons.append("cause hints say likely not a code change")
    elif verdict == "LIKELY_CODE_CHANGE":
        s += w["verdict_code"]
        reasons.append("cause hints say likely a code change")
    elif verdict is None:
        reasons.append("no cause-hint verdict available")
    else:
        reasons.append("cause hints are uncertain")
    no_src = incident.get("no_application_source_changes")
    if no_src is True:
        s += w["no_application_source_changes"]
        reasons.append("the release changed no application source files")
    elif no_src is False:
        s += w["application_source_changed"]
        reasons.append("the release changed application source files")
    if any(f["touches_failing_function"] or (f["frame_file_overlap"] or 0) >= 0.5 for f in feats):
        s += w["frame_evidence_for_a_commit"]
        reasons.append("a commit changes the code in the stack frames")
    return round(min(1.0, max(0.0, s)), 6), reasons


# --------------------------------------------------------------------------- #
# Existing backend ranker (port, for reference)
# --------------------------------------------------------------------------- #

class ExistingNaiveRanker(Ranker):
    """Port of NaiveSuspectRankingService, so its placement can be compared on
    every example, synthetic included. On real examples it must reproduce the
    saved `suspects` order (checked in tests)."""

    name = "existing_naive"
    label = "Existing backend ranker (port, reference)"

    def rank(self, data: RankingInput) -> RankingResult:
        # incidents.service passes each group's top frame with the path as printed.
        frames = []
        for g in data.incident.get("error_groups") or []:
            fl = g["frames"]
            app = next((f for f in fl if f["is_app"] and not f["is_native"]), fl[0] if fl else None)
            if app:
                frames.append({"file": app["file"] or app.get("repo_path") or "", "function": app["function"],
                               "source_file": app.get("source_file")})
        # The backend only knows the files the candidate commits change.
        repo_files = sorted({f["filename"] for c in data.candidates for f in c.get("files") or []})
        cfg = evidence.merge_path_mapping(data.incident.get("path_mapping"))
        resolved = [(fr, evidence.resolve_frame_file(fr, repo_files, cfg)) for fr in frames]
        scored = []
        for i, commit in enumerate(data.candidates):
            score = 0.0
            matched: List[str] = []
            reasons: List[str] = []
            by_name = {f["filename"]: f for f in commit.get("files") or []}
            for fr, res in resolved:
                frame_func = fr["function"].lower()
                if res["status"] == "ambiguous":
                    if any(c in by_name for c in res["candidates"]):
                        reasons.append(f"Frame {fr['file']} is ambiguous between "
                                       f"{', '.join(res['candidates'])}; not scored")
                    continue
                f = by_name.get(res["file"]) if res["status"] == "matched" else None
                if f is None:
                    continue
                matched.append(f["filename"])
                score += 50
                reasons.append(f"Modified file {f['filename']} matching error frame")
                patch = f.get("patch")
                if frame_func and frame_func != "anonymous" and patch and frame_func in patch.lower():
                    score += 40
                    reasons.append(f"Diff includes function {fr['function']}")
            if score == 0:
                score = float(max(10, 30 - i * 5))
                reasons.append("Latest commit in release (fallback candidate)" if i == 0
                               else "Commit in release without direct stack-trace match")
            scored.append(ScoredCommit(commit["sha"], score, reasons, sorted(set(matched)), i))
        # Array.prototype.sort is stable: equal scores keep input order.
        ranked = sorted(scored, key=lambda c: (-c.score, c.position))
        return RankingResult(self.name, ranked, 0.0, ["the existing ranker has no no-code-culprit output"])


def _ordinal(n: int) -> str:
    suffix = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


def all_rankers() -> List[Ranker]:
    """Every ranker in report order. Baseline C is included as a stub."""
    return [LatestCommitRanker(), FileOverlapRanker(), LlmOnlyRankerStub(), HeuristicRanker(),
            HeuristicWithMessageKeywords(), ExistingNaiveRanker()]
