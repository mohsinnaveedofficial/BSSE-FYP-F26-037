"""Command line: build the dataset, then compare rankers.

  python -m opsintel_ml build-dataset [--results DIR] [--out DIR] [--no-synthetic]
  python -m opsintel_ml compare [--dataset DIR] [--out DIR]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import List, Optional

from . import config, dataset, evaluate


def cmd_build(args: argparse.Namespace) -> int:
    manifest = dataset.load_manifest()
    real, skipped = dataset.build_real_examples(args.results, manifest)
    synthetic, syn_skipped = [], []
    if not args.no_synthetic:
        from .synthetic import build_synthetic_examples
        synthetic, syn_skipped = build_synthetic_examples(manifest, real)
    meta = dataset.write_dataset(args.out, real, synthetic, skipped, syn_skipped, manifest)
    out_dir = args.out / f"v{config.DATASET_VERSION}"
    print(f"dataset v{meta['dataset_version']} written to {out_dir}")
    print(f"content sha256: {meta['content_sha256']}")
    print(f"real examples: {meta['real_examples']} "
          f"({meta['real_distinct_scenarios']} distinct scenarios) by split {meta['real_by_split']}")
    print(f"synthetic examples: {meta['synthetic_examples']} (split 'synthetic', never held out)")
    print(f"skipped runs: {len(meta['skipped_runs'])}; skipped synthetic scenarios: "
          f"{len(meta['skipped_synthetic_scenarios'])}")
    if meta["indicative_only"]:
        print(f"{config.INDICATIVE_LABEL.upper()}: {meta['real_examples']} real examples "
              f"(< {config.MIN_REAL_EXAMPLES_FOR_CLAIMS}); every metric is indicative only")
    return 0


def cmd_compare(args: argparse.Namespace) -> int:
    meta, real, synthetic = dataset.read_dataset(args.dataset)
    report = evaluate.compare(meta, real, synthetic)
    text = evaluate.render(report)
    print(text)
    if args.out:
        args.out.mkdir(parents=True, exist_ok=True)
        (args.out / "comparison.json").write_text(
            json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8", newline="\n")
        (args.out / "comparison.md").write_text(text + "\n", encoding="utf-8", newline="\n")
        print(f"\nwrote {args.out / 'comparison.json'} and comparison.md")
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    p = argparse.ArgumentParser(prog="opsintel_ml", description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="command", required=True)
    b = sub.add_parser("build-dataset", help="turn saved bench runs into a versioned dataset")
    b.add_argument("--results", type=Path, default=config.BENCH_DIR / "results")
    b.add_argument("--out", type=Path, default=config.DEFAULT_DATA_DIR)
    b.add_argument("--no-synthetic", action="store_true", help="skip the synthetic expansion")
    b.set_defaults(func=cmd_build)
    c = sub.add_parser("compare", help="evaluate every ranker on the dataset, side by side")
    c.add_argument("--dataset", type=Path, default=config.DEFAULT_DATA_DIR / f"v{config.DATASET_VERSION}")
    c.add_argument("--out", type=Path, default=config.DEFAULT_REPORTS_DIR)
    c.set_defaults(func=cmd_compare)
    args = p.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
