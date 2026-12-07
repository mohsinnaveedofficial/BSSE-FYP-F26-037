"""Metrics and the side-by-side ranker comparison.

Ranking metrics (top-1, top-3, MRR) are computed over examples that have a
code culprit. A culprit missing from the candidates counts as a miss
(reciprocal rank 0). The "no code culprit" decision is scored on every
example: predicted no-code when the score is >= NO_CODE_THRESHOLD, correct
when that matches culprit == "none".

Real and synthetic examples are never pooled. Held-out metrics use real
held-out examples only.
"""
from __future__ import annotations

from typing import Any, Dict, Iterable, List, Optional, Tuple

from . import config
from .rankers import Ranker, RankingResult, all_rankers, ranking_input


# --------------------------------------------------------------------------- #
# metrics
# --------------------------------------------------------------------------- #

def ranking_metrics(ranks: List[Optional[int]]) -> Dict[str, Any]:
    """ranks: 1-based culprit rank per code-culprit example, None = not ranked."""
    n = len(ranks)
    if n == 0:
        return {"n": 0, "top1": None, "top3": None, "mrr": None}
    return {
        "n": n,
        "top1": round(sum(1 for r in ranks if r == 1) / n, 4),
        "top3": round(sum(1 for r in ranks if r is not None and r <= 3) / n, 4),
        "mrr": round(sum(1.0 / r for r in ranks if r) / n, 4),
    }


def no_code_metrics(pairs: List[Tuple[bool, bool]]) -> Dict[str, Any]:
    """pairs: (predicted no-code, actually no-code)."""
    n = len(pairs)
    if n == 0:
        return {"n": 0, "accuracy": None, "true_no_code": 0, "predicted_no_code": 0}
    return {
        "n": n,
        "accuracy": round(sum(1 for p, a in pairs if p == a) / n, 4),
        "true_no_code": sum(1 for _, a in pairs if a),
        "predicted_no_code": sum(1 for p, _ in pairs if p),
        "correct_no_code": sum(1 for p, a in pairs if p and a),
    }


def is_near_miss(example: Dict[str, Any]) -> bool:
    """A non-culprit candidate changes a file the culprit also changes."""
    culprit = example["label"]["culprit_sha"]
    if culprit == config.NO_CODE_CULPRIT:
        return False
    by_sha = {c["sha"]: {f["filename"] for f in c["files"]} for c in example["candidates"]}
    files = by_sha.get(culprit, set())
    return any(sha != culprit and files & other for sha, other in by_sha.items())


# --------------------------------------------------------------------------- #
# running rankers
# --------------------------------------------------------------------------- #

def run_rankers(examples: List[Dict[str, Any]], rankers: Optional[List[Ranker]] = None) -> Dict[str, Dict[str, RankingResult]]:
    """{ranker name: {example id: result}}; unimplemented rankers map to {}."""
    rankers = rankers or all_rankers()
    out: Dict[str, Dict[str, RankingResult]] = {}
    for r in rankers:
        out[r.name] = {}
        if not r.implemented:
            continue
        for ex in examples:
            out[r.name][ex["example_id"]] = r.rank(ranking_input(ex))
    return out


def _slice_metrics(examples: List[Dict[str, Any]], results: Dict[str, RankingResult]) -> Dict[str, Any]:
    ranks: List[Optional[int]] = []
    pairs: List[Tuple[bool, bool]] = []
    for ex in examples:
        res = results[ex["example_id"]]
        culprit = ex["label"]["culprit_sha"]
        truth = culprit == config.NO_CODE_CULPRIT
        pairs.append((res.predicts_no_code_culprit(), truth))
        if not truth:
            ranks.append(res.rank_of(culprit))
    return {**ranking_metrics(ranks), "no_code": no_code_metrics(pairs)}


def _groups(examples: List[Dict[str, Any]]) -> Dict[str, List[Dict[str, Any]]]:
    g: Dict[str, List[Dict[str, Any]]] = {"overall": list(examples)}
    for ex in examples:
        g.setdefault(f"fault_type={ex['meta']['fault_type']}", []).append(ex)
    for ex in examples:
        g.setdefault(f"difficulty={ex['meta']['difficulty']}", []).append(ex)
    g["multi_suspect"] = [e for e in examples if e["meta"]["scenario_type"] == "multi_suspect"]
    g["near_miss"] = [e for e in examples if is_near_miss(e)]
    return g


def evaluate(examples: List[Dict[str, Any]], results: Dict[str, Dict[str, RankingResult]],
             rankers: List[Ranker]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for group, exs in _groups(examples).items():
        out[group] = {"examples": len(exs), "rankers": {}}
        for r in rankers:
            if not r.implemented:
                out[group]["rankers"][r.name] = {"status": "not implemented"}
                continue
            out[group]["rankers"][r.name] = _slice_metrics(exs, results[r.name]) if exs else None
    return out


def per_example(examples: List[Dict[str, Any]], results: Dict[str, Dict[str, RankingResult]],
                rankers: List[Ranker]) -> List[Dict[str, Any]]:
    rows = []
    for ex in sorted(examples, key=lambda e: e["example_id"]):
        culprit = ex["label"]["culprit_sha"]
        row = {
            "example_id": ex["example_id"], "scenario_id": ex["meta"]["scenario_id"],
            "fault_type": ex["meta"]["fault_type"], "difficulty": ex["meta"]["difficulty"],
            "scenario_type": ex["meta"]["scenario_type"], "split": ex["meta"]["split"],
            "candidates": len(ex["candidates"]), "culprit": culprit,
            "near_miss": is_near_miss(ex),
            "saved_existing_ranker_rank": ex["label"]["existing_ranker_culprit_rank"],
            "rankers": {},
        }
        for r in rankers:
            if not r.implemented:
                row["rankers"][r.name] = None
                continue
            res = results[r.name][ex["example_id"]]
            row["rankers"][r.name] = {
                "culprit_rank": None if culprit == config.NO_CODE_CULPRIT else res.rank_of(culprit),
                "no_code_score": res.no_code_culprit_score,
                "predicts_no_code": res.predicts_no_code_culprit(),
            }
        rows.append(row)
    return rows


def spotlight(examples: List[Dict[str, Any]], results: Dict[str, Dict[str, RankingResult]],
              rankers: List[Ranker], scenario_id: str) -> List[Dict[str, Any]]:
    """Full ordering with reasons for each ranker on one scenario's examples."""
    out = []
    for ex in sorted(examples, key=lambda e: e["example_id"]):
        if ex["meta"]["scenario_id"] != scenario_id:
            continue
        by_sha = {c["sha"]: c for c in ex["candidates"]}
        entry = {"example_id": ex["example_id"], "culprit": ex["label"]["culprit_sha"],
                 "saved_existing_ranker_rank": ex["label"]["existing_ranker_culprit_rank"], "rankers": {}}
        for r in rankers:
            if not r.implemented:
                entry["rankers"][r.name] = None
                continue
            res = results[r.name][ex["example_id"]]
            entry["rankers"][r.name] = {
                "culprit_rank": res.rank_of(ex["label"]["culprit_sha"]),
                "order": [{"sha": c.sha, "score": c.score, "message": by_sha[c.sha]["message"].split("\n")[0],
                           "reasons": c.reasons, "is_culprit": c.sha == ex["label"]["culprit_sha"]}
                          for c in res.ranked],
            }
        out.append(entry)
    return out


def compare(meta: Dict[str, Any], real: List[Dict[str, Any]], synthetic: List[Dict[str, Any]],
            spotlight_scenario: str = "nest-multi-suspect-null-deref") -> Dict[str, Any]:
    rankers = all_rankers()
    n_real = len(real)
    indicative = n_real < config.MIN_REAL_EXAMPLES_FOR_CLAIMS
    status = config.INDICATIVE_LABEL if indicative else "reportable"
    real_results = run_rankers(real, rankers)
    syn_results = run_rankers(synthetic, rankers)
    held_out = [e for e in real if e["meta"]["split"] == "held_out"]
    train = [e for e in real if e["meta"]["split"] == "train"]
    return {
        "dataset_version": meta.get("dataset_version"),
        "dataset_content_sha256": meta.get("content_sha256"),
        "real_examples": n_real,
        "real_distinct_scenarios": len({e["meta"]["scenario_id"] for e in real}),
        "synthetic_examples": len(synthetic),
        "indicative_only": indicative,
        "metrics_status": status,
        "rankers": [{"name": r.name, "label": r.label, "implemented": r.implemented} for r in rankers],
        "no_code_threshold": config.NO_CODE_THRESHOLD,
        "real": {
            "status": status,
            "all_real": evaluate(real, real_results, rankers),
            "train_split": {"examples": len(train), "status": status},
            "held_out_split": {
                "status": status,
                "examples": len(held_out),
                "metrics": evaluate(held_out, real_results, rankers)["overall"] if held_out else None,
                "note": None if held_out else "no real held-out example exists; no held-out evaluation is possible",
            },
            "per_example": per_example(real, real_results, rankers),
            "spotlight": spotlight(real, real_results, rankers, spotlight_scenario),
        },
        "synthetic": {
            "status": "synthetic: derived from fault recipes, not evidence of real-world performance; "
                      + config.INDICATIVE_LABEL,
            "all_synthetic": evaluate(synthetic, syn_results, rankers),
            "per_example": per_example(synthetic, syn_results, rankers),
        },
    }


# --------------------------------------------------------------------------- #
# text report
# --------------------------------------------------------------------------- #

def _fmt(v: Any) -> str:
    if v is None:
        return "-"
    if isinstance(v, float):
        return f"{v:.2f}"
    return str(v)


def _table(headers: List[str], rows: Iterable[List[Any]]) -> List[str]:
    rows = [[_fmt(c) for c in r] for r in rows]
    widths = [max(len(h), *(len(r[i]) for r in rows)) if rows else len(h) for i, h in enumerate(headers)]
    line = lambda cells: "| " + " | ".join(c.ljust(w) for c, w in zip(cells, widths)) + " |"  # noqa: E731
    return [line(headers), "|" + "|".join("-" * (w + 2) for w in widths) + "|", *(line(r) for r in rows)]


SHORT = {
    "baseline_a_latest": "A latest",
    "baseline_b_file_overlap": "B file-overlap",
    "baseline_c_llm_only": "C LLM (stub)",
    "heuristic": "Heuristic",
    "heuristic_msg_keywords": "Heur.+msg kw",
    "existing_naive": "Existing (port)",
}


def _metric_block(title: str, block: Dict[str, Any], names: List[str], status: str) -> List[str]:
    lines = [f"### {title}  [{status}]", ""]
    rows = []
    for group, data in block.items():
        if not data["examples"]:
            rows.append([group, 0] + ["-"] * len(names))
            continue
        cells = []
        for n in names:
            m = data["rankers"][n]
            if m is None or m.get("status") == "not implemented":
                cells.append("n/i")
                continue
            nc = m["no_code"]
            cells.append(f"{_fmt(m['top1'])}/{_fmt(m['top3'])}/{_fmt(m['mrr'])} (n={m['n']}) "
                         f"nc={_fmt(nc['accuracy'])}")
        rows.append([group, data["examples"]] + cells)
    lines += _table(["slice", "ex"] + [SHORT[n] for n in names], rows)
    lines += ["", "cells: top-1 / top-3 / MRR (n = examples with a code culprit), nc = no-code-culprit accuracy "
                  "over all examples in the slice; n/i = not implemented", ""]
    return lines


def render(report: Dict[str, Any]) -> str:
    names = [r["name"] for r in report["rankers"]]
    status = report["metrics_status"]
    out = [
        "# Attribution ranker comparison",
        "",
        f"dataset v{report['dataset_version']} (content {str(report['dataset_content_sha256'])[:12]})",
        f"real examples: {report['real_examples']} from {report['real_distinct_scenarios']} distinct scenarios; "
        f"synthetic examples: {report['synthetic_examples']} (kept separate)",
    ]
    if report["indicative_only"]:
        out.append(f"ALL METRICS ARE INDICATIVE ONLY: fewer than {config.MIN_REAL_EXAMPLES_FOR_CLAIMS} real examples.")
    out += ["", "Rankers: " + "; ".join(f"{SHORT[r['name']]} = {r['label']}" for r in report["rankers"]), ""]

    real = report["real"]
    out += _metric_block("Real examples, all splits", real["all_real"], names, status)
    ho = real["held_out_split"]
    out += [f"### Real held-out split  [{status}]", ""]
    if ho["metrics"] is None:
        out += [f"held-out examples: 0. {ho['note']}", ""]
    else:
        out += _metric_block("Real held-out", {"overall": ho["metrics"]}, names, status)

    out += [f"### Where each ranker puts the culprit, real examples  [{status}]", ""]
    rows = []
    for row in real["per_example"]:
        cells = []
        for n in names:
            r = row["rankers"][n]
            if r is None:
                cells.append("n/i")
            elif row["culprit"] == config.NO_CODE_CULPRIT:
                cells.append(f"nc={r['no_code_score']:.2f}{'*' if r['predicts_no_code'] else ''}")
            else:
                cells.append(f"{_fmt(r['culprit_rank'])}/{row['candidates']}")
        rows.append([row["example_id"], row["fault_type"], row["difficulty"],
                     "yes" if row["near_miss"] else "no", _fmt(row["saved_existing_ranker_rank"])] + cells)
    out += _table(["example", "fault", "diff", "near-miss", "saved existing"] + [SHORT[n] for n in names], rows)
    out += ["", "rank/candidates for code culprits; for infrastructure examples nc = no-code score "
                "(* = predicts no code culprit). 'saved existing' = rank in the backend's saved suspects.", ""]

    for spot in real["spotlight"]:
        out += [f"### Spotlight: {spot['example_id']}  [{status}]", "",
                f"culprit {spot['culprit'][:7]}; saved backend ranker placed it "
                f"{_fmt(spot['saved_existing_ranker_rank'])}", ""]
        for n in names:
            data = spot["rankers"][n]
            if data is None:
                out.append(f"- {SHORT[n]}: not implemented")
                continue
            out.append(f"- {SHORT[n]}: culprit at rank {data['culprit_rank']}")
            for i, c in enumerate(data["order"], start=1):
                mark = " <- culprit" if c["is_culprit"] else ""
                out.append(f"    {i}. {c['sha'][:7]} {c['score']:.3f}  {c['message'][:60]}{mark}")
                if n == "heuristic":
                    out.append(f"       reasons: {'; '.join(c['reasons'])}")
        out.append("")

    syn = report["synthetic"]
    out += [f"## Synthetic examples ({report['synthetic_examples']})", "", syn["status"], ""]
    if report["synthetic_examples"]:
        out += _metric_block("Synthetic, all", syn["all_synthetic"], names, "synthetic, " + config.INDICATIVE_LABEL)
        rows = []
        for row in syn["per_example"]:
            cells = []
            for n in names:
                r = row["rankers"][n]
                cells.append("n/i" if r is None else f"{_fmt(r['culprit_rank'])}/{row['candidates']}")
            rows.append([row["scenario_id"], row["fault_type"], row["difficulty"],
                         "yes" if row["near_miss"] else "no"] + cells)
        out += _table(["synthetic scenario", "fault", "diff", "near-miss"] + [SHORT[n] for n in names], rows)
        out.append("")
    return "\n".join(out)
