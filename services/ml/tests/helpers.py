"""Small hand-made commits and incidents for unit tests."""
from __future__ import annotations

from typing import Any, Dict, List, Optional


def commit(sha: str, files: Dict[str, Optional[str]], message: str = "feat: change",
           authored: str = "2026-02-01T12:00:00Z") -> Dict[str, Any]:
    return {
        "sha": sha, "message": message, "authorName": "Dev", "authorEmail": "dev@example.com",
        "authoredAt": authored, "htmlUrl": None,
        "files": [{"filename": f, "status": "modified", "patch": p, "truncated": False}
                  for f, p in sorted(files.items())],
    }


def frame(repo_path: str, function: str, line: int, depth: int = 0, group_rank: int = 0,
          span: Optional[List[int]] = None) -> Dict[str, Any]:
    return {"file": f"/app/{repo_path}", "repo_path": repo_path, "function": function, "line": line,
            "is_app": True, "is_native": False, "depth": depth, "group_rank": group_rank,
            "fingerprint": "f", "function_span": span}


def incident(frames: Optional[List[Dict[str, Any]]] = None, messages: Optional[List[str]] = None,
             deploy_at: str = "2026-02-01T13:00:00Z", verdict: Optional[str] = None,
             no_app_src: Optional[bool] = None) -> Dict[str, Any]:
    groups = [{"fingerprint": f"g{i}", "error_type": "Error", "message": m, "count": 1, "is_new": True,
               "first_seen": deploy_at, "frames": [], "sample_stack_trace": None}
              for i, m in enumerate(messages or [])]
    return {
        "deploy_at": deploy_at, "detected_at": None, "start_time": deploy_at, "affected_endpoint": None,
        "error_groups": groups, "top_app_frames": frames or [], "fingerprints": [g["fingerprint"] for g in groups],
        "cause_hints": None if verdict is None else {"verdict": verdict, "code_score": 0, "features": {}},
        "no_application_source_changes": no_app_src,
    }


# A 3-line change at lines 10-12 of orders.ts: line 11 replaced.
PATCH_ORDERS = "\n".join([
    "@@ -10,3 +10,3 @@ export class Orders {",
    "   findOne(id: string) {",
    "-    if (BUG_ENABLED) {",
    "+    if (true) {",
    "     return order.metadata.notes;",
])

PATCH_COMMENT = "\n".join([
    "@@ -40,2 +40,4 @@ export class Orders {",
    " }",
    " // end",
    "+",
    "+// refactor note",
])
