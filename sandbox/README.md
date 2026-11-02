# Fix-PR sandbox (C5)

Runs the **target project’s own tests** on an LLM-drafted patch. A GitHub Pull Request is opened only if tests pass.

## Status

Not implemented. Phase 3. Do not generate live PRs before this exists.

## Requirements

- Isolated network as much as practical (no production credentials).  
- Time and CPU limits.  
- Use the repo’s test command (`npm test`, `pytest`, etc.).  
- Scope: **single-commit regressions** only.  
- Zero PRs opened with failing tests (hard eval target).  
- Never merge.

## Suggested approach for the FYP

1. Ephemeral Docker container.  
2. Clone the repo at the incident sha.  
3. Apply the patch.  
4. Install deps, run tests.  
5. If green, push a branch with the GitHub App and open a PR.  
6. Record logs on the `Remediation` row for the dashboard.

Honest low pass rates are fine. False fixes that pass tests should be counted and shown.
