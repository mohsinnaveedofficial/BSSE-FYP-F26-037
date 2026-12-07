"""Paths, versions and constants shared by the pipeline."""
from __future__ import annotations

from pathlib import Path

PACKAGE_DIR = Path(__file__).resolve().parent
ML_DIR = PACKAGE_DIR.parent
REPO_ROOT = ML_DIR.parent.parent
BENCH_DIR = REPO_ROOT / "bench"
DEFAULT_DATA_DIR = ML_DIR / "data" / "attribution"
DEFAULT_REPORTS_DIR = ML_DIR / "reports"

# Bump when the example schema or the way examples are derived changes.
# 1.1.0: label_source; labels from manifest culprit_identifier.
# 1.2.0: incident.repository_files; frames resolved with evidence.resolve_frame_file.
DATASET_VERSION = "1.2.0"

# Fewer real examples than this and every metric is labelled "indicative only".
MIN_REAL_EXAMPLES_FOR_CLAIMS = 20
INDICATIVE_LABEL = "indicative only"

# Files the bench tooling writes into commits. `.bench_history.json` is added
# by the history generator and committed only by the first injected commit,
# that is, by the culprit. Keeping it would leak the label, so it is dropped
# from every candidate commit.
BENCH_ARTIFACT_FILES = frozenset({".bench_history.json"})

# Fault types that raise an exception and so produce an error frame. Latency,
# memory and silent faults do not; synthetic examples for them get no frames.
# Same grouping as bench/scripts/eval_results.py.
CRASH_FAULT_TYPES = frozenset({
    "unhandled_exception",
    "null_deref",
    "config_env_error",
    "bad_dependency_bump",
    "migration_break",
})

NO_CODE_CULPRIT = "none"

# A no-code-culprit score at or above this means "not a code change".
NO_CODE_THRESHOLD = 0.5

# Number of top error groups and application frames per group used as evidence.
TOP_ERROR_GROUPS = 3
TOP_APP_FRAMES_PER_GROUP = 5
