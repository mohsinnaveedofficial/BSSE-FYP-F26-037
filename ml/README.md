# OpsIntel ranking and decision models

Original FYP contribution: a **custom change-attribution ranker** plus a **calibrated remediation decision**. No LLM is trained or fine-tuned here.

## Status

Not implemented. Phase 2 ships a heuristic. Phase 3 trains logistic regression or gradient boosting.

## What to build

### Ranker (C2)

For each commit in a release, features:

- Stack-frame to diff-hunk overlap  
- Blame-line overlap  
- Time from deploy to first error  
- Dependency or config change flags  
- Commit-message similarity to the error text  

Train/eval **split by repository**. Report top-1, top-3, MRR, plus ablations.

Baselines the model must beat (or we report that it did not):

1. Always pick the latest commit  
2. File-overlap only  
3. LLM-only prompt (evaluation baseline, not production)

### Decision (C3)

Classes: `propose_pr`, `rollback`, `notify_only`.

Calibrate confidence (Platt or isotonic). Report ECE, a reliability diagram, and correct-abstain rate on “not a code change” cases.

## Suggested layout (when code exists)

```
ml/
  features/     extractors shared conceptually with backend
  ranker/       heuristic, logreg/gbdt, ablations
  decision/     classifier + calibration
  eval/         metrics vs bench labels
  models/       serialized artifacts (git-lfs or release assets, not huge binaries in git)
```

Python is a good fit for training (scikit-learn or XGBoost). NestJS can load ONNX/JSON weights or call a small FastAPI sidecar. Decide in Phase 3; keep feature names identical to the backend extractor.

## Honest reporting

Low numbers are acceptable. Do not hide a baseline that beats the trained model.
