"""The Python evidence port must agree with the backend TypeScript code.

Golden values come from tests/fixtures/gen_backend_golden.ts, run against the
backend sources.
"""
from __future__ import annotations

import json
import unittest
from pathlib import Path

from opsintel_ml import evidence

GOLDEN = json.loads((Path(__file__).parent / "fixtures" / "backend_golden.json").read_text(encoding="utf-8"))


class NormalizeMessageParity(unittest.TestCase):
    def test_matches_backend(self):
        for case in GOLDEN["normalizeMessage"]:
            with self.subTest(case["input"]):
                self.assertEqual(evidence.normalize_message(case["input"]), case["output"])


class ParseLogEntryParity(unittest.TestCase):
    def test_fingerprint_type_message_and_top_frame(self):
        for case in GOLDEN["parseLogEntry"]:
            with self.subTest(case["input"][:60]):
                got = evidence.parse_log_entry(case["input"])
                self.assertIsNotNone(got)
                self.assertEqual(got["fingerprint"], case["fingerprint"])
                self.assertEqual(got["error_type"], case["errorType"])
                self.assertEqual(got["message"], case["message"])
                self.assertEqual(got["top_frame"], case["topFrame"])


class FrameParity(unittest.TestCase):
    def test_frames_match_backend(self):
        for case in GOLDEN["frames"]:
            with self.subTest(case["input"].split("\n")[0]):
                got = evidence.parse_stack_trace(case["input"])["frames"]
                view = [
                    {
                        "file": f["file"], "function": f["function"], "line": f["line"],
                        "isApp": f["is_app"], "isNative": f["is_native"], "repoPath": f["repo_path"],
                    }
                    for f in got
                ]
                self.assertEqual(view, case["frames"])


class ResolveFrameParity(unittest.TestCase):
    def test_matches_backend(self):
        self.assertGreaterEqual(len(GOLDEN["resolveFrameFile"]), 20)
        for case in GOLDEN["resolveFrameFile"]:
            with self.subTest(case["file"], repo=case["repo"]):
                cfg = evidence.merge_path_mapping(case.get("mapping"), case.get("buildPrefixes"))
                got = evidence.resolve_frame_file({"file": case["file"], "source_file": case.get("sourceFile")},
                                                  case["repo"], cfg)
                expected = dict(case["result"])
                expected["confidence"] = float(expected["confidence"])
                got["confidence"] = float(got["confidence"])
                self.assertEqual(got, expected)


class MatchFrameParity(unittest.TestCase):
    def test_matches_backend(self):
        for case in GOLDEN["matchFrameToFiles"]:
            with self.subTest(case["frame"]):
                got = evidence.match_frame_to_files({"file": case["frame"]}, case["files"])
                self.assertEqual(
                    [(m["file"], m["confidence"], m["method"]) for m in got],
                    [(m["file"], float(m["confidence"]), m["method"]) for m in case["matches"]],
                )


if __name__ == "__main__":
    unittest.main()
