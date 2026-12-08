#!/usr/bin/env python3
"""
OpsIntel-Bench Baseline Gate Check.
Prints current detection numbers from a benchmark run against the Stage 1
starting targets, clearly marked PASS or FAIL.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

BENCH_ROOT = Path(__file__).resolve().parent.parent
RESULTS_DIR = BENCH_ROOT / "results"

TARGETS = {
    "crash_fault_recall": 0.90,
    "latency_or_rate_recall": 0.70,
    # Clean-traffic soak rate. 1 alarm per service per day = 1/24 per hour.
    "false_alarms_per_hour": 1.0 / 24.0,
    "median_latency_seconds": 120.0,
}


def _find_latest_summary() -> Path:
    if not RESULTS_DIR.exists():
        raise FileNotFoundError(f"No results directory found at {RESULTS_DIR}")
    runs = sorted([p for p in RESULTS_DIR.iterdir() if p.is_dir() and (p / "summary.json").exists()])
    if not runs:
        raise FileNotFoundError(f"No completed runs with summary.json found in {RESULTS_DIR}")
    return runs[-1] / "summary.json"


def evaluate_targets(summary: Dict[str, Any]) -> List[Tuple[str, str, str, str]]:
    """(metric, actual, target, status) rows; status is PASS, FAIL or NO_DATA."""
    det = summary["detection"]
    crash_r = det.get("crash_fault_recall")
    lat_r = det.get("latency_or_rate_recall")
    fa_hour = det.get("false_alarms_per_hour")
    med_lat = (det.get("latency_seconds") or {}).get("median")
    return [
        (
            "Crash fault recall",
            f"{crash_r * 100:.1f}%" if crash_r is not None else "N/A",
            ">= 90.0%",
            "PASS" if (crash_r is not None and crash_r >= TARGETS["crash_fault_recall"]) else ("NO_DATA" if crash_r is None else "FAIL"),
        ),
        (
            "Latency / error-rate recall",
            f"{lat_r * 100:.1f}%" if lat_r is not None else "N/A",
            ">= 70.0%",
            "PASS" if (lat_r is not None and lat_r >= TARGETS["latency_or_rate_recall"]) else ("NO_DATA" if lat_r is None else "FAIL"),
        ),
        (
            "False alarms / hour (clean soak)",
            f"{fa_hour:.4f}" if fa_hour is not None else "N/A",
            "<= 0.0417 (1/day)",
            "PASS" if (fa_hour is not None and fa_hour <= TARGETS["false_alarms_per_hour"]) else ("NO_DATA" if fa_hour is None else "FAIL"),
        ),
        (
            "Median detection latency",
            f"{med_lat:.1f}s" if med_lat is not None else "N/A",
            "<= 120.0s (2m)",
            "PASS" if (med_lat is not None and med_lat <= TARGETS["median_latency_seconds"]) else ("NO_DATA" if med_lat is None else "FAIL"),
        ),
    ]


def print_targets(summary: Dict[str, Any]) -> bool:
    rows = evaluate_targets(summary)
    print(f"OpsIntel-Bench Baseline Report (run={summary['run_id']}, code={summary['code_version']}, dataset=v{summary['dataset_version']})")
    print("-" * 76)
    print(f"{'Metric':<32} {'Actual':<14} {'Target':<18} {'Status'}")
    print("-" * 76)
    for name, actual, target, status in rows:
        print(f"{name:<32} {actual:<14} {target:<18} {status}")
    print("-" * 76)
    return all(r[3] == "PASS" for r in rows)


def check_baseline(summary_path: Path) -> bool:
    summary: Dict[str, Any] = json.loads(summary_path.read_text(encoding="utf-8"))
    return print_targets(summary)


def main() -> int:
    parser = argparse.ArgumentParser(description="Check benchmark results against baseline targets")
    parser.add_argument("--summary", type=Path, default=None, help="Path to summary.json (defaults to latest run)")
    args = parser.parse_args()
    summary_path = args.summary or _find_latest_summary()
    passed = check_baseline(summary_path)
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
