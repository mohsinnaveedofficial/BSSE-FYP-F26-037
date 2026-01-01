#!/usr/bin/env python3
"""
Deterministic seeded synthetic traffic generator for OpsIntel-Bench demo apps.
Uses Python stdlib only so it runs anywhere without extra dependencies.
"""

from __future__ import annotations

import argparse
import random
import sys
import time
import urllib.error
import urllib.request
from typing import Dict, List, Tuple

REQUEST_MIX: List[Tuple[str, int]] = [
    ("/health", 10),
    ("/users", 20),
    ("/users/u1", 15),
    ("/users/u2", 10),
    ("/users/u-missing", 5),
    ("/orders", 20),
    ("/orders/o1", 10),
    ("/orders/o2", 5),
    ("/orders/o4", 5),
    ("/orders/o3/items", 10),
    ("/orders/missing", 5),
]


def run_traffic(
    base_url: str,
    rps: float,
    duration_s: float,
    seed: int = 42,
    timeout_s: float = 4.0,
) -> Dict[str, int]:
    rng = random.Random(seed)
    paths = [p for p, _ in REQUEST_MIX]
    weights = [w for _, w in REQUEST_MIX]

    interval = 1.0 / max(0.5, rps)
    deadline = time.monotonic() + duration_s
    stats = {"sent": 0, "ok": 0, "status_4xx": 0, "status_5xx": 0, "conn_err": 0}

    while time.monotonic() < deadline:
        t0 = time.monotonic()
        path = rng.choices(paths, weights=weights, k=1)[0]
        url = f"{base_url.rstrip('/')}{path}"
        req = urllib.request.Request(url, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                code = resp.status
                stats["ok"] += 1
                if code >= 500:
                    stats["status_5xx"] += 1
        except urllib.error.HTTPError as exc:
            if 400 <= exc.code < 500:
                stats["status_4xx"] += 1
            elif exc.code >= 500:
                stats["status_5xx"] += 1
        except Exception:
            stats["conn_err"] += 1

        stats["sent"] += 1
        elapsed = time.monotonic() - t0
        sleep_for = interval - elapsed
        if sleep_for > 0:
            time.sleep(min(sleep_for, max(0.0, deadline - time.monotonic())))

    return stats


def main() -> int:
    parser = argparse.ArgumentParser(description="Seeded synthetic traffic generator")
    parser.add_argument("--url", required=True)
    parser.add_argument("--rps", type=float, default=10.0)
    parser.add_argument("--duration", type=float, default=30.0)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    stats = run_traffic(args.url, args.rps, args.duration, args.seed)
    print(f"Traffic done: {stats}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
