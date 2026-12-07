# services/ml: offline change attribution (C2, part 1)

Ranks the commits in a release by how likely each one caused an incident,
offline, from saved bench results. This part has a dataset builder, an
optional synthetic expansion, per-(incident, commit) features, four rankers
behind one interface, and an evaluation that compares them side by side.

Out of scope here: the learned model, a FastAPI service, backend wiring, LLM
calls, calibration, fix PRs, rollback, frontend. Backend behaviour is unchanged.

Standard library only (Python 3.10+). Nothing here starts Docker or runs a
bench scenario.

```
cd services/ml
python -m opsintel_ml build-dataset     # bench/results -> data/attribution/v1.2.0/
python -m opsintel_ml compare           # prints the comparison, writes reports/comparison.{md,json}
python -m unittest discover -s tests -t .
```

`build-dataset --no-synthetic` skips the synthetic step (about 2 minutes on
Windows, nearly all of it git). The tests take about 2 minutes for the same
reason: they read the git copies saved under `bench/results` and generate one
app history in a temp directory.

## Layout

| Path | What it is |
| --- | --- |
| `opsintel_ml/evidence.py` | Python port of the backend's message normalizer, fingerprint, stack-trace parser (Node and Python), path mapper and log-line parser. Parity with the TypeScript code is tested against golden values generated from it (`tests/fixtures/gen_backend_golden.ts`). |
| `opsintel_ml/diffs.py` | Patch hunks with line numbers, reading commits from git in the backend `Commit` shape, and finding the function that encloses a line (TS/JS and Python). |
| `opsintel_ml/dataset.py` | Saved runs to examples, repository split, leakage check, versioned files. |
| `opsintel_ml/synthetic.py` | Synthetic examples for defined-but-unrun scenarios. |
| `opsintel_ml/features.py` | Features per (incident, commit); `FEATURE_DOCS` documents each one. |
| `opsintel_ml/rankers.py` | Ranker interface, baselines A/B/C, heuristic, and a port of the existing backend ranker for reference. |
| `opsintel_ml/evaluate.py` | Metrics, slices, per-example placements, the text report. |
| `data/attribution/v1.2.0/` | The built dataset: `real.jsonl`, `synthetic.jsonl`, `dataset_manifest.json`. |
| `reports/` | Output of the last `compare` run. |

## What the saved results contain, and what that means

These facts about `bench/results` shape every result below.

- **Only nest-demo has been run.** All 9 usable runs are `opsintel-bench/nest-demo`,
  the train repository. The held-out repository (`fastapi-demo`) has **no real
  example**, so no held-out evaluation is possible yet.
- **Stack frames exist only in the two newest runs.** Until 2026-12-03 10:45 UTC
  Promtail's pipeline ended with `output: source: message`, so Loki stored only
  the message and every saved error line lacked `err.stack`. That stage is now
  removed (`infra/promtail/promtail-config.yml`, tested by
  `backend/src/incidents/telemetry/promtail-config.spec.ts`). Runs
  `20261203T105942761638Z` and `20261203T110431960035Z` store the full JSON line
  with the stack; older runs have no frames (`no_stack_frames` flag).
- **Saved frames point at compiled JavaScript.** Both runs with frames used
  `dist/*.js` without source maps, so a frame reads
  `/app/dist/orders/orders.controller.js:35`, a JS line. Frames are resolved to
  repository files with `evidence.resolve_frame_file` (port of the backend's
  `stack-trace/frame-resolver.ts`). It maps `dist/`, `build/`, `out/`, `lib/`
  and `.next/server/` to source dirs, maps `.js`/`.mjs`/`.cjs` to `.ts`/`.tsx`/`.js`,
  and keeps only paths that exist in the repository tree at the deployed sha
  (`incident.repository_files`). File features are exact; line distance is
  still approximate for these runs. The demo app now builds with `sourceMap`
  and starts with `node --enable-source-maps`, so new runs will print
  `src/*.ts` paths and TypeScript lines; no new run has been made.
- **Labels.** `bench/manifest.json` now stores each scenario's
  `culprit_identifier` (subject plus changed files). The builder takes the
  culprit as the candidate matching that identifier and checks it against the
  sha in `result.json` (`label_source: manifest_identifier`). Runs made before
  the identifier existed have different subjects, so their label comes from
  `result.json` (`label_source: run_result`, flag `label_from_run_result`).
  Infrastructure scenarios are labelled `"none"`.
- **Old runs leak the label through messages and an artifact.** Before the fix
  in `bench/injectors/commit_messages.py`, only innocent commits said
  "refactor" or "housekeeping", and the culprit also added `.bench_history.json`
  (about 320 lines). The injector no longer commits that file. It is still
  removed from every candidate (`BENCH_ARTIFACT_FILES`) because the older runs
  contain it, and the heuristic's message-keyword weights are 0 (see Rankers).
- **Diffs come from saved git copies.** Runs from 2026-12-03 keep their git
  working copy under `work/`. Older runs do not; their commits are found by sha
  in another run's copy (the base history is deterministic) or, for injected
  commits whose sha differs per run, by the same subject and file list in
  another copy (`diff_source: equivalent_commit`, with `equivalent_sha`). Every
  candidate in the current dataset has a diff.
- **Candidates are what the backend ranked.** Candidates are the commits in
  the run's saved `suspects`, ordered newest first by author time, which is the
  order the backend loads them in. For the latest multi-suspect run that is 7
  commits: the 4 release commits plus 3 history commits the bench sends with
  the baseline deploy.

## Dataset

One example per saved scenario run that created an incident. Runs without an
incident are listed in `dataset_manifest.json` under `skipped_runs` (currently
two decoys, one latency run and one null-deref run that did not alert).

```
example_id   "<run_id>/<scenario_id>" or "synthetic/<scenario_id>"
synthetic    bool
meta         scenario_id, run_id, app, repository, fault_type, scenario_type,
             difficulty, split, bench_dataset_version, quality_flags
incident     deploy_at, detected_at, start_time (first post-deploy error of a new
             fingerprint, else first error, else deploy), affected_endpoint (cause-hint
             top route, else largest 5xx rise in the Prometheus snapshot),
             error_groups [fingerprint, error_type, message, count, is_new, first_seen, frames],
             top_app_frames [repo_path, function, line, depth, group_rank, function_span],
             fingerprints, cause_hints {verdict, code_score, features},
             no_application_source_changes (from the backend cause hint; null if absent)
candidates   backend Commit shape: sha, message, authorName, authorEmail, authoredAt,
             htmlUrl, files [filename, status, patch, truncated], plus diff_source
label        culprit_sha (or "none"), label_source, culprit_in_candidates,
             existing_ranker_culprit_rank / existing_ranker_order (from saved suspects)
```

Rankers receive `incident` and `candidates` only (`rankers.ranking_input`);
`meta` and `label` never reach them.

Quality flags record known gaps per example: `no_stack_frames`,
`no_cause_hints`, `release_sha_not_correlated` (older runs, see
`bench/README.md` on the 14.27 s detection), `single_candidate`,
`diff_from_equivalent_commit`, `label_from_run_result`, and for synthetic examples `synthetic`,
`frame_derived_from_recipe`, `synthetic_generic_message`.

**Versioning.** `DATASET_VERSION` (now 1.2.0; older versions are kept for comparison) names the output directory and
changes when the schema or derivation changes. `dataset_manifest.json` also
records a SHA-256 of each file and of the whole content, the bench dataset
version and the bench manifest hash. Output has no wall-clock fields, and two
builds produce byte-identical files (checked by test and by rebuilding).

**Split.** By repository, never by row: each app's `split` in
`bench/manifest.json` maps `train` to `train` and `test` to `held_out`.
`check_no_leakage` refuses to write a dataset where a repository is in both,
or where a synthetic example is held out.

**Small-data rule.** The builder prints the number of real examples. With
fewer than 20, the dataset manifest, the comparison JSON, and every metric
block in the text report are marked "indicative only".

## Synthetic expansion

For scenarios in the manifest with no real example and with a fault recipe,
`synthetic.py` builds the app's deterministic history with
`bench/scripts/generate_history.py` in a temp directory, applies the recipe
(and any extra or near-miss commits) with `bench/injectors/inject_fault.py`,
and takes the same candidate set the bench would send. For fault types that
raise, it derives the expected error frame from the recipe: the culprit's first
changed application file, the first added line, and the function enclosing it.
The message is the literal the recipe throws, or a generic placeholder.
Latency, memory and silent-output faults get no frame, as a real incident would
not have one. Decoys and infrastructure scenarios without recipes are skipped
and listed.

Synthetic examples have `synthetic: true` and split `synthetic`. They are
reported in their own section and never pooled with real examples or put in
held-out. The derived frame points at the changed line, so frame features are
close to ideal on them. Treat synthetic numbers as a check that the code
paths work, not as accuracy.

## Features

All features are in `features.py` (`FEATURE_DOCS`) and unit-tested on
hand-made diffs in `tests/test_features.py`. Frame features are None when the
incident has no application frame, so "no evidence" is distinct from 0.

| Feature | Definition |
| --- | --- |
| `frame_file_overlap` | 0..1. Weighted share of top application frames whose resolved repository file the commit changes. Weight 1/(1+depth) × 1/(1+group rank), times the resolver's confidence (source map or exact 1.0, mapped build path 0.95, suffix 0.85, basename 0.6). A frame that fits several files is ambiguous: it gives no credit and is listed in `frame_files_ambiguous`. |
| `touches_failing_function` | A changed line is inside the span of the function containing the failing line (innermost app frame of the top group; span read from the source at the deployed sha). Without a span: the hunk header or a changed line names the function. |
| `failing_line_distance` | Lines from the failing line to the nearest changed line in that file; 0 means the failing line changed. |
| `error_identifier_hits` | Identifiers from the error messages (quoted names, dotted paths, snake/camel/ALL_CAPS tokens) found as whole tokens in added or removed lines. Context lines do not count. |
| `is_config_change`, `is_dependency_change`, `is_migration`, `is_env_file`, `is_tests_only`, `is_docs_only` | Change type. Migrations use the backend's `isMigrationPath` rule. |
| `touches_application_source` | Backend `isApplicationSourceFile` rule (used by the "no application source changes" cause hint). |
| `lines_changed`, `files_changed`, `release_change_share` | Commit size and its share of all lines changed by the candidates. |
| `position_from_newest`, `relative_position`, `minutes_before_deploy` | Position in the release and time from author date to deploy. |
| `files_shared_with_other_commits`, `shares_file_with_other_commit` | Other candidates change the same file. |
| `msg_fix`, `msg_refactor`, `msg_bump`, `msg_housekeeping` | Keyword in the commit message (whole word). |

## Rankers

All rankers implement `Ranker.rank(RankingInput) -> RankingResult`. A result
has a score and a short plain-language reason list per commit, plus a separate
`no_code_culprit_score` in 0..1 (≥ 0.5 means "looks like infrastructure").
Ties break toward the newer commit, then by sha.

| Ranker | Scoring | No-code score |
| --- | --- | --- |
| Baseline A, latest commit | 1/(1+position) | always 0 |
| Baseline B, file overlap only | `frame_file_overlap` | 1 if frames exist and no commit touches them, else 0 |
| Baseline C, LLM only | **Stub, not implemented.** Listed in every report as "n/i"; `rank()` raises. | — |
| Heuristic | Sum of hand-set weights × features (`HEURISTIC_WEIGHTS`); reasons are the three largest contributions | 0.2 base; +0.45 for cause-hint verdict LIKELY_NOT_CODE, −0.3 for LIKELY_CODE_CHANGE; +0.45 when the release changed no application source, −0.1 when it did; −0.3 when a commit has direct frame evidence |
| Existing (port, reference) | Port of `NaiveSuspectRankingService`; on every real example it reproduces the saved `suspects` order (tested) | always 0 |

Heuristic weights: frame overlap 3.0, touches failing function 2.0, line
proximity 1.5 × 1/(1+d/5), identifier hit 1.0 each (max 2), application source
1.0, dependency 0.5, migration 0.5, config 0.3, env file 0.3, docs-only −2.0,
tests-only −1.5, change share 0.5 × share, recency 0.3 × (1 − relative
position). **Message keywords ("fix", "bump", "refactor", "housekeeping") have
weight 0.** The bench used to put "refactor"/"housekeeping" only on innocent
commits, so those weights scored the benchmark rather than the incident. The
keyword features are still computed. "Heuristic + message keywords"
(`HeuristicWithMessageKeywords`, the earlier weights 0.2 / 0.3 / −0.5 / −0.7)
is reported next to the heuristic as a reference only. Shared files are
reported but not scored. The weights were set by reasoning about each signal,
not fitted, but they were set after looking at these saved runs, so the
heuristic's numbers on them are optimistic.

**Backend interface.** `RankingResult.to_ranked_suspects()` returns exactly the
backend `RankedSuspect` fields (`sha, message, author, score, reason,
matchedFiles`), and candidates use the backend `Commit` shape, so a ranker can
later sit behind the existing `SuspectRanker` interface. The backend passes
only commits and top frames today. The extra evidence (error messages, cause
hints, deploy time) and the no-code score would be new optional inputs and
outputs. That wiring is the second half of C2.

## Evaluation

- top-1, top-3 and MRR over examples with a code culprit. A culprit missing
  from the candidates counts as a miss.
- No-code-culprit accuracy over all examples (predicted no-code is score ≥ 0.5).
- Slices: overall, by fault type, by difficulty, multi-suspect
  (`scenario_type == multi_suspect`), and near-miss (another candidate changes a
  file the culprit changes). Real held-out is reported on its own; it is empty
  today.
- A per-example table with each ranker's culprit placement, and a spotlight on
  `nest-multi-suspect-null-deref` with every ranker's full order and the
  heuristic's reasons.

## Results on the saved runs (dataset v1.2.0, content `ac9c6b0839c1`)

**9 real examples from 4 distinct scenarios, all nest-demo (train); 0 real
held-out; 21 synthetic examples, reported separately. All metrics are
indicative only.** Only the two newest runs have stack frames and de-leaked
commit messages; the other 7 have neither. Full tables:
`reports/comparison.md` and `reports/comparison.json`.

### Replay of the two runs with frames through the new matcher

No scenario was rerun. The saved `result.json`, Loki snapshot and git copy of
each run were replayed offline. Every top frame resolves to one file, none
ambiguous: `/app/dist/orders/orders.controller.js` resolves to
`src/orders/orders.controller.ts` and `/app/dist/users/users.controller.js` to
`src/users/users.controller.ts` (method `mapped`).

| Run | Candidates | Saved backend (old matcher) | Existing ranker, new matcher | B file overlap | Heuristic |
| --- | --- | --- | --- | --- | --- |
| `20261203T105942761638Z/nest-null-deref-orders` | 4 | 1 | 1 | 1 | 1 |
| `20261203T110431960035Z/nest-multi-suspect-null-deref` | 7 | 4 | **2** | **2** | 1 |

- **Existing ranker.** With the old substring match, `orders.controller.js`
  never matched `orders.controller.ts`, so in the multi-suspect run every commit
  got the recency fallback and the culprit came 4th. With the new matcher, each
  commit that changes `orders.controller.ts` scores 100: 50 per frame, because
  two of the three top error groups fail in that file. The function bonus does
  not fire: it looks for `orderscontroller.findone` in the patch, which no
  commit contains. The culprit ties with the near-miss
  commit and an older history commit. The tie keeps input order, newest first,
  so the culprit is 2nd. In the null-deref run it ties with the same older
  commit and stays 1st because it is newer.
- **Baseline B.** Same ties for the same reason: all three commits get overlap
  0.777. That is 0.95 confidence on the two `orders` frames, a little below the
  0.82 that v1.1.0 gave, because a mapped build path now scores 0.95 instead of
  1.0. B still puts the culprit 2nd in the multi-suspect run.
- **Heuristic.** 1st in both. Only the culprit changes lines inside
  `OrdersController.findOne`.

File matching alone cannot separate commits that change the same file. Telling
them apart needs function or line evidence, which is what the heuristic adds.

### All real examples (keywords at weight 0 unless stated)

| Ranker | top-1 | top-3 | MRR | no-code acc. |
| --- | --- | --- | --- | --- |
| A latest | 0.57 | 0.57 | 0.68 | 0.78 |
| B file overlap | 0.57 | 0.71 | 0.71 | 0.78 |
| C LLM only | not implemented | | | |
| Heuristic | 0.71 | 1.00 | 0.81 | 0.89 |
| Heuristic + message keywords (reference) | 1.00 | 1.00 | 1.00 | 0.89 |
| Existing (port, new matcher) | 0.57 | 0.71 | 0.73 | 0.78 |

The keyword weights matter only on the two older multi-suspect runs: no frames
there, and the old messages leak the label (culprit 3rd without them, 1st with
them). The no-code decision on the two infrastructure runs is unchanged. The
heuristic gets the 2026-12-03 run right and the 2026-11-30 run wrong.

## Limitations

- 9 real examples, 4 distinct scenarios, one repository; only 2 have frames.
  Repeated runs of a scenario are near-duplicates. No held-out real example.
- The saved frames carry compiled-JS line numbers; source maps are enabled
  for future runs but none has been made.
- The synthetic frame is derived from the culprit itself, so it favours frame
  features by construction.
- `touches_failing_function` uses the function span at the deployed sha, but
  each commit's hunk line numbers are from that commit's own post-image. Later
  commits in the release can shift lines.
- The evidence port follows only the primary error of a chain and does not
  apply source maps.
- `is_application_source_file` keeps the backend rule, so `*.spec.ts` counts as
  source there, while `is_tests_only` treats it as a test.
- Change type still differs between roles in the bench: culprits are never
  documentation-only. That is plausible in real releases too, so it is a
  feature, not a label leak, but the bench does not test it.
