#!/usr/bin/env python3
"""
OpsIntel-Bench Evaluation Harness.

Computes per-run and aggregate detection metrics (recall by fault type,
crash vs latency/error-rate recall, false alarms on decoys, detection latency)
and emits summary.json + summary.md tagged with code_version and dataset_version.
Attribution metrics (top-1, top-3, MRR) and baselines are clearly marked stubs
for Stage 2.
"""

from __future__ import annotations

import argparse
import json
import statistics
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List

BENCH_ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = BENCH_ROOT / "manifest.json"

CRASH_FAULT_TYPES = {
    "unhandled_exception",
    "null_deref",
    "config_env_error",
    "bad_dependency_bump",
    "migration_break",
}
LATENCY_OR_RATE_FAULT_TYPES = {
    "latency_regression",
    "memory_leak",
    "silent_wrong_output",
}


def _git_version() -> str:
    try:
        res = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=str(BENCH_ROOT.parent),
            capture_output=True,
            text=True,
            check=True,
        )
        return res.stdout.strip()
    except Exception:
        return "unknown"


def _load_results(run_dir: Path) -> List[Dict[str, Any]]:
    raw_path = run_dir / "raw_results.json"
    if raw_path.exists():
        return json.loads(raw_path.read_text(encoding="utf-8"))

    results: List[Dict[str, Any]] = []
    scenarios_dir = run_dir / "scenarios"
    if scenarios_dir.exists():
        for res_file in sorted(scenarios_dir.glob("*/result.json")):
            results.append(json.loads(res_file.read_text(encoding="utf-8")))
    return results


def _safe_rate(num: int, den: int) -> float | None:
    return round(num / den, 4) if den > 0 else None


def _actual_action(result: Dict[str, Any]) -> str | None:
    verdict = (result.get("cause_hints") or {}).get("verdict")
    if verdict == "LIKELY_CODE_CHANGE":
        return "code_change"
    if verdict == "LIKELY_NOT_CODE":
        return "not_code_change"
    return None


def _evaluated_result(result: Dict[str, Any]) -> Dict[str, Any]:
    evaluated = dict(result)
    actual_action = _actual_action(result) if result.get("detected") else None
    evaluated["actual_action"] = actual_action
    expected_action = result.get("expected_action", "none")
    evaluated["passed"] = (
        result.get("detected") == result.get("expected_detection")
        and (expected_action == "none" or actual_action == expected_action)
    )
    return evaluated


def summarize_results(
    results: List[Dict[str, Any]],
    manifest: Dict[str, Any],
    run_id: str,
    code_version: str | None = None,
    soak: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    """Stage 1 metrics for a list of scenario results. Writes nothing.

    `soak` is the clean-traffic run's soak_result.json content, when there is one.
    Used per run by evaluate_run, and by the batch runner over the latest valid
    result of each scenario.
    """
    code_version = code_version or _git_version()
    evaluated_results = [_evaluated_result(result) for result in results]

    positives = [r for r in results if r["expected_detection"]]
    decoys = [r for r in results if not r["expected_detection"]]

    tp = sum(1 for r in positives if r["detected"])
    fn = sum(1 for r in positives if not r["detected"])
    fp = sum(1 for r in decoys if r["detected"])
    tn = sum(1 for r in decoys if not r["detected"])

    by_fault_type: Dict[str, Dict[str, Any]] = {}
    for r in positives:
        ft = r["fault_type"]
        bucket = by_fault_type.setdefault(ft, {"total": 0, "detected": 0, "recall": None})
        bucket["total"] += 1
        if r["detected"]:
            bucket["detected"] += 1
    for bucket in by_fault_type.values():
        bucket["recall"] = _safe_rate(bucket["detected"], bucket["total"])

    crash_pos = [r for r in positives if r["fault_type"] in CRASH_FAULT_TYPES]
    crash_tp = sum(1 for r in crash_pos if r["detected"])

    lat_pos = [r for r in positives if r["fault_type"] in LATENCY_OR_RATE_FAULT_TYPES]
    lat_tp = sum(1 for r in lat_pos if r["detected"])

    latencies = [
        float(r["detection_latency_s"])
        for r in positives
        if r["detected"] and r.get("detection_latency_s") is not None
    ]

    # False alarms are measured on clean traffic only (the soak run): alarms per
    # hour of clean traffic. Decoy windows are minutes long and say nothing
    # about an alarm rate, so they are reported as pass or fail instead.
    soak_seconds = float((soak or {}).get("duration_seconds") or 0)
    if soak_seconds > 0:
        false_alarms_per_hour = round(float((soak or {}).get("false_alarm_count", 0)) / (soak_seconds / 3600.0), 4)
        false_alarms_per_service_day = round(false_alarms_per_hour * 24.0, 2)
    else:
        false_alarms_per_hour = None
        false_alarms_per_service_day = None

    summary = {
        "run_id": run_id,
        "code_version": code_version,
        "dataset_version": manifest.get("dataset_version", "unknown"),
        "total_scenarios": len(results),
        "detection": {
            "true_positives": tp,
            "false_negatives": fn,
            "false_positives": fp,
            "true_negatives": tn,
            "overall_recall": _safe_rate(tp, len(positives)),
            "overall_precision": _safe_rate(tp, tp + fp),
            "crash_fault_recall": _safe_rate(crash_tp, len(crash_pos)),
            "latency_or_rate_recall": _safe_rate(lat_tp, len(lat_pos)),
            "decoy_false_alarm_rate": _safe_rate(fp, len(decoys)),
            "false_alarms_per_hour": false_alarms_per_hour,
    "false_alarms_per_service_day": false_alarms_per_service_day,
    "decoy_pass": tn,
    "decoy_total": len(decoys),
    "soak": soak,
            "by_fault_type": by_fault_type,
            "latency_seconds": {
                "count": len(latencies),
                "median": round(statistics.median(latencies), 2) if latencies else None,
                "min": round(min(latencies), 2) if latencies else None,
                "max": round(max(latencies), 2) if latencies else None,
            },
        },
        "attribution": {
            "status": "STUB_STAGE_2",
            "note": "Attribution metrics and baselines are out of scope for Stage 1 and will be populated in Stage 2.",
            "top_1": None,
            "top_3": None,
            "mrr": None,
            "baselines": {
                "latest_commit": {"status": "STUB_STAGE_2", "top_1": None, "top_3": None, "mrr": None},
                "file_overlap_only": {"status": "STUB_STAGE_2", "top_1": None, "top_3": None, "mrr": None},
                "llm_only": {"status": "STUB_STAGE_2", "top_1": None, "top_3": None, "mrr": None},
            },
        },
        "scenarios": evaluated_results,
    }

    return summary


def evaluate_run(run_dir: Path, manifest_path: Path = MANIFEST_PATH) -> Dict[str, Any]:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    soak_path = run_dir / "soak_result.json"
    soak = json.loads(soak_path.read_text(encoding="utf-8")) if soak_path.exists() else None
    summary = summarize_results(_load_results(run_dir), manifest, run_dir.name, soak=soak)
    (run_dir / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    (run_dir / "summary.md").write_text(_render_markdown(summary), encoding="utf-8")
    return summary


def _fmt_pct(val: float | None) -> str:
    return f"{val * 100:.1f}%" if val is not None else "N/A"


def _render_markdown(summary: Dict[str, Any]) -> str:
    det = summary["detection"]
    lat = det["latency_seconds"]
    lines = [
        f"# OpsIntel-Bench Run Summary (`{summary['run_id']}`)",
        "",
        f"- **Code Version**: `{summary['code_version']}`",
        f"- **Dataset Version**: `{summary['dataset_version']}`",
        f"- **Scenarios Executed**: `{summary['total_scenarios']}`",
        "",
        "## Detection Metrics",
        "",
        "| Metric | Value |",
        "| --- | --- |",
        f"| Overall Recall | {_fmt_pct(det['overall_recall'])} ({det['true_positives']}/{det['true_positives'] + det['false_negatives']}) |",
        f"| Crash Fault Recall | {_fmt_pct(det['crash_fault_recall'])} |",
        f"| Latency / Error-Rate Recall | {_fmt_pct(det['latency_or_rate_recall'])} |",
        f"| Decoy False Alarms | {det['false_positives']}/{det['false_positives'] + det['true_negatives']} ({_fmt_pct(det['decoy_false_alarm_rate'])}) |",
        f"| Median Detection Latency | {lat['median']}s |" if lat["median"] is not None else "| Median Detection Latency | N/A |",
        "",
        "## Per-Scenario Results",
        "",
        "| Scenario | App | Type | Expected | Detected | Actual cause | Latency (s) | Top suspect | Incident ID |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for r in summary["scenarios"]:
        lat_s = f"{r['detection_latency_s']:.1f}" if r.get("detection_latency_s") is not None else "-"
        inc = r.get("incident_id") or "-"
        suspects = r.get("suspects") or []
        top_suspect = f"{suspects[0].get('sha', '-')[:7]} ({suspects[0].get('score', '-')})" if suspects else "-"
        lines.append(
            f"| `{r['scenario_id']}` | `{r['app']}` | `{r['fault_type']}` | "
            f"`{r['expected_detection']}` | `{r['detected']}` | `{r.get('actual_action') or 'N/A'}` | "
            f"{lat_s} | `{top_suspect}` | `{inc}` |"
        )

    lines.extend([
        "",
        "## Attribution Metrics (Stage 2 Stub)",
        "",
        "> **Stub**: Top-1, Top-3, MRR, and baselines (`latest_commit`, `file_overlap_only`, `llm_only`) are prepared as stubs for Stage 2.",
        "",
    ])
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate an OpsIntel-Bench run directory")
    parser.add_argument("run_dir", type=Path)
    args = parser.parse_args()

    summary = evaluate_run(args.run_dir)
    print((args.run_dir / "summary.md").read_text(encoding="utf-8"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
