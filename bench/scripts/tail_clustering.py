#!/usr/bin/env python3
"""
Measure how clustered latency-tail counts are in saved benchmark telemetry.

The latency signal compares "requests slower than a threshold" between windows.
Its overdispersion estimate is capped at stats.dispersion.max. This script reads
clean traffic from saved runs and reports the observed clustering, so the cap
can be set from data. It changes nothing in the detector.

Clean traffic is:
  * every scenario under a decoy (expected_detection false, no fault), and
  * the pre-deploy part of every other scenario (before deploy_at).

For each clean window (default 15 minutes, rebinned to 30-second buckets, the
detector's step) it computes, per threshold:
  * tail share (slow requests / requests),
  * Pearson dispersion of per-bucket slow counts against the window's own rate,
    phi = sum((y - mu*e)^2 / (mu*e)) / (n - 1), with exposure e = requests in
    the bucket (the same estimator as estimateDispersion in rate-ratio.ts),
  * the variance-to-mean ratio of per-bucket slow counts.

It then reports the distribution of phi across windows and how often it would
reach each candidate cap. Windows with fewer than 6 buckets or no slow requests
are skipped, like the detector's minBuckets rule.

Usage:
  python bench/scripts/tail_clustering.py [--results bench/results]
      [--thresholds 0.05,0.1,0.25,0.5] [--window-minutes 15]
      [--bucket-seconds 30] [--caps 2,5,10,20] [--json-out FILE]
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import statistics
from pathlib import Path
from typing import Dict, List, Optional, Tuple

BENCH_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_RESULTS = BENCH_ROOT / "results"
MIN_BUCKETS = 6  # stats.dispersion.minBuckets


def _load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def _parse_time(value: Optional[str]) -> Optional[float]:
    if not value:
        return None
    t = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    if t.tzinfo is None:
        t = t.replace(tzinfo=dt.timezone.utc)
    return t.timestamp()


def latency_series(snapshot: dict) -> Optional[Tuple[Dict[str, List[Tuple[float, float]]]]]:
    """{le label: [(unix seconds, count)]} from the saved Prometheus snapshot."""
    result = (((snapshot.get("http_latency_buckets") or {}).get("data") or {}).get("result")) or []
    if not result:
        return None
    series: Dict[str, List[Tuple[float, float]]] = {}
    for s in result:
        le = (s.get("metric") or {}).get("le")
        if le is None:
            continue
        points = [(float(t), float(v)) for t, v in (s.get("values") or [])]
        series.setdefault(le, []).extend(points)
    return series or None


def _boundary(le: str) -> float:
    return math.inf if le in ("+Inf", "Inf") else float(le)


def bucketed(series: Dict[str, List[Tuple[float, float]]], bucket_s: int,
             t_from: float, t_to: float) -> Optional[Dict[str, List[float]]]:
    """Per-bucket counts at or below each le, between t_from and t_to (inclusive of t_from)."""
    total = series.get("+Inf")
    if not total:
        return None
    starts = []
    t = math.floor(t_from / bucket_s) * bucket_s
    while t < t_to:
        starts.append(t)
        t += bucket_s
    index = {s: i for i, s in enumerate(starts)}
    out: Dict[str, List[float]] = {le: [0.0] * len(starts) for le in series}
    for le, points in series.items():
        for ts, value in points:
            if t_from <= ts < t_to:
                b = math.floor(ts / bucket_s) * bucket_s
                if b in index:
                    out[le][index[b]] += value
    return out


def pearson_phi(counts: List[float], exposures: List[float]) -> Optional[float]:
    pairs = [(y, e) for y, e in zip(counts, exposures) if e > 0]
    if len(pairs) < MIN_BUCKETS:
        return None
    total_y = sum(y for y, _ in pairs)
    total_e = sum(e for _, e in pairs)
    if total_y <= 0 or total_e <= 0:
        return None
    mu = total_y / total_e
    chi2 = sum((y - mu * e) ** 2 / (mu * e) for y, e in pairs if mu * e > 0)
    return chi2 / (len(pairs) - 1)


def clean_sources(results: Path) -> List[Tuple[str, Path, Optional[float], Optional[float]]]:
    """(label, prometheus snapshot, clean-from unix s, clean-until unix s)."""
    out = []
    for result_path in sorted(results.glob("*/scenarios/*/result.json")):
        scenario_dir = result_path.parent
        snap = scenario_dir / "prometheus_snapshot.json"
        if not snap.exists():
            continue
        result = _load(result_path)
        label = f"{scenario_dir.parent.parent.name}/{result['scenario_id']}"
        if result.get("expected_detection") is False or result.get("fault_type") == "none":
            out.append((label + " [decoy, whole run]", snap, None, None))
        else:
            deploy = _parse_time(result.get("deploy_at"))
            if deploy is not None:
                out.append((label + " [pre-deploy]", snap, None, deploy))
    return out


def analyse(results: Path, thresholds: List[float], window_s: int, bucket_s: int) -> dict:
    windows: List[dict] = []
    sources_used = []
    skipped = []
    for label, snap_path, t_from, t_to in clean_sources(results):
        snapshot = _load(snap_path)
        series = latency_series(snapshot)
        if not series:
            skipped.append({"source": label, "reason": "snapshot has no http_latency_buckets histogram"})
            continue
        times = [t for points in series.values() for t, _ in points]
        if not times:
            skipped.append({"source": label, "reason": "histogram has no samples"})
            continue
        start = t_from if t_from is not None else min(times)
        end = t_to if t_to is not None else max(times) + 1
        grid = bucketed(series, bucket_s, start, end)
        if grid is None:
            skipped.append({"source": label, "reason": "no +Inf series"})
            continue
        covered = (end - start) / 60.0
        sources_used.append({"source": label, "minutes": round(covered, 2),
                             "buckets": len(grid["+Inf"])})
        n = len(grid["+Inf"])
        per_window = max(1, window_s // bucket_s)
        for w0 in range(0, n - per_window + 1, per_window):
            requests = grid["+Inf"][w0:w0 + per_window]
            for thr in thresholds:
                le_key = next((k for k in grid if k != "+Inf" and abs(_boundary(k) - thr) < 1e-9), None)
                if le_key is None:
                    continue
                at_or_below = grid[le_key][w0:w0 + per_window]
                tail = [max(0.0, r - a) for r, a in zip(requests, at_or_below)]
                phi = pearson_phi(tail, requests)
                total_req = sum(requests)
                total_tail = sum(tail)
                if phi is None or total_tail <= 0 or total_req <= 0:
                    continue
                mean = statistics.fmean(tail)
                var = statistics.pvariance(tail) if len(tail) > 1 else 0.0
                windows.append({
                    "source": label,
                    "threshold_s": thr,
                    "buckets": len(tail),
                    "requests": round(total_req, 1),
                    "tail_share": round(total_tail / total_req, 6),
                    "phi": round(phi, 4),
                    "variance_to_mean": round(var / mean, 4) if mean > 0 else None,
                })
    summary = {}
    for thr in thresholds:
        rows = [w for w in windows if abs(w["threshold_s"] - thr) < 1e-9]
        phis = sorted(w["phi"] for w in rows)
        if not phis:
            summary[str(thr)] = {"windows": 0}
            continue

        def pct(p: float) -> float:
            k = min(len(phis) - 1, max(0, math.ceil(p * len(phis)) - 1))
            return phis[k]

        summary[str(thr)] = {
            "windows": len(phis),
            "phi_median": round(statistics.median(phis), 3),
            "phi_p90": pct(0.90),
            "phi_p99": pct(0.99),
            "phi_max": phis[-1],
        }
    return {
        "results": str(results),
        "window_seconds": window_s,
        "bucket_seconds": bucket_s,
        "sources": sources_used,
        "skipped": skipped,
        "thresholds_s": thresholds,
        "summary": summary,
        "windows": windows,
    }


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--results", type=Path, default=DEFAULT_RESULTS)
    p.add_argument("--thresholds", default="0.05,0.1,0.25,0.5")
    p.add_argument("--window-minutes", type=float, default=15.0)
    p.add_argument("--bucket-seconds", type=int, default=30)
    p.add_argument("--caps", default="2,5,10,20")
    p.add_argument("--json-out", type=Path, default=None)
    args = p.parse_args()

    thresholds = [float(x) for x in args.thresholds.split(",") if x]
    caps = [float(x) for x in args.caps.split(",") if x]
    report = analyse(args.results, thresholds, int(args.window_minutes * 60), args.bucket_seconds)

    total_minutes = sum(s["minutes"] for s in report["sources"])
    print(f"clean sources with a latency histogram: {len(report['sources'])} ({total_minutes:.1f} minutes in total)")
    for s in report["sources"]:
        print(f"  {s['source']}: {s['minutes']} min, {s['buckets']} buckets")
    for s in report["skipped"]:
        print(f"  skipped {s['source']}: {s['reason']}")
    print(f"windows: {len(report['windows'])} ({args.window_minutes:g} min, {args.bucket_seconds} s buckets)")
    if not report["windows"]:
        print("no clean window with enough buckets; the saved telemetry cannot yet set the cap.")
    print()
    print(f"{'threshold':>10} {'windows':>8} {'phi median':>11} {'phi p90':>9} {'phi p99':>9} {'phi max':>9}   share of windows reaching each cap")
    for thr in thresholds:
        s = report["summary"].get(str(thr), {"windows": 0})
        rows = [w["phi"] for w in report["windows"] if abs(w["threshold_s"] - thr) < 1e-9]
        reach = "  ".join(f"{c:g}: {sum(1 for x in rows if x >= c) / len(rows):.3f}" for c in caps) if rows else "-"
        if s["windows"]:
            print(f"{thr:>9g}s {s['windows']:>8} {s['phi_median']:>11} {s['phi_p90']:>9} {s['phi_p99']:>9} {s['phi_max']:>9}   {reach}")
        else:
            print(f"{thr:>9g}s {0:>8}  no clean window with slow requests")
    if args.json_out:
        args.json_out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"\nwrote {args.json_out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
