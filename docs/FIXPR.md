# Fix PRs (C5)

OpsIntel can propose a fix for an incident as a GitHub pull request. A model drafts a small patch. The patch is validated, applied to a copy of the repository at the suspect commit, and tested in a sandbox. A pull request is opened only when the tests pass the rule in [Pass rule](#pass-rule). A person must approve the attempt, and a person must merge the pull request. OpsIntel never merges.

Values named here are defaults in `backend/src/remediations/remediation-config.ts`. Every one can be changed by the environment variable in [Configuration](#configuration).

## Read this first: the sandbox runs untrusted code

A fix attempt checks out the repository and runs its test suite. The repository's own test code, its build scripts, and its dependencies' install scripts all run on the OpsIntel host's Docker daemon. Anyone who can put code in the repository can run code there. The Docker settings below limit what that code can reach. They do not make it safe to run hostile code.

Enable fix PRs only for repositories you trust to run in the sandbox. Run the backend on a host dedicated to it, with Docker set up so that a container escape is not a full compromise. Do not give the sandbox credentials or network access beyond the install step.

## Flow

```
incident reaches SUSPECT_FOUND
  └─ rule R5_FIX_PR (rollback blocked, code verdict, suspect above threshold, fix PR available)
       proposes PROPOSE_PR instead of NOTIFY_ONLY. Members may also request one.
admin approves the PROPOSE_PR remediation         (POST /remediations/:id/approve, ADMIN or SUPER_ADMIN)
  ├─ checks: FIXPR_ENABLED, project fixPrEnabled, suspect present, supported stack, daily budget
  ├─ creates FixAttempt (QUEUED). The unique index allows one open attempt per incident.
  └─ queues job "fix-pr" on the remediations queue
job runs
  ├─ re-checks: flags, incident still open, no newer successful release (else ABANDONED)
  ├─ fetches the repository at the suspect release SHA, shallow, no git history
  ├─ PREPARING   installs dependencies (network allowed), runs the BASELINE tests on unpatched code
  │              no runnable tests on the baseline → FAILED
  ├─ DRAFTING    model drafts a unified diff, plus an optional regression test (through LlmGateway)
  ├─ VALIDATING  parse, path and file rules, size limits, added URLs/network calls/imports, git apply --check
  │              a rejected draft is retried once with the reason; the second rejection is FAILED
  ├─ TESTING     copy of the repo + patch, full suite with network disabled
  │              regression test: must fail on unpatched code and pass on patched code
  ├─ TESTS_PASSED  default branch still matches the files we changed (else FAILED)
  └─ PR_OPENED   branch opsintel/fix-<incident> from the default branch, title and description, no merge
every transition is audited; the remediation becomes SUCCEEDED (PR link) or FAILED (reason); a notification is sent
```

A user can stop an open attempt with `POST /fix-attempts/:id/abandon`. The job reads the status before each drafting call and before it opens the pull request. A command that is already running is not interrupted: it finishes, and the attempt then stops without drafting again or opening a PR.

## Pass rule

A pull request is opened only when all of these hold:

1. The baseline run on unpatched code reports at least one test. A repository with no runnable tests fails with "no runnable tests". It never gets a PR.
2. The patched run reports at least one test.
3. The patched run has no failing test that was not failing on the baseline. When the failure count rises but no test names are printed, the attempt is refused.
4. If a regression test was written, it fails on unpatched code and passes on patched code.

A failure that already existed on the baseline is allowed. The pull request says so.

Test runs are judged by their summary line (Jest: `Tests:`; pytest: `N passed, M failed`). A run whose summary is missing counts as "reported no tests".

## Retry limit

At most two drafts per attempt. A draft that is rejected by validation, does not apply, or fails the tests uses one. The second draft receives the reason, redacted. If the second draft is not usable, the attempt ends with that reason. A draft that the gateway could not produce (not configured, timeout, provider error, invalid output) ends the attempt at once.

## Patch rules

Checked before anything runs. Each rule has a test in `patch-validator.spec.ts`.

| Rule | Default |
| --- | --- |
| Files changed | at most 3 (`FIXPR_MAX_FILES`) |
| Added plus removed lines | at most 80 (`FIXPR_MAX_CHANGED_LINES`) |
| Diff size | at most 40,000 characters |
| Which files | the application files in the stack trace, the suspect commit's files, and test files that match them by name |
| Existing files only | a new file is allowed only as the regression test |
| Never | deleting, renaming, or binary changes |
| Never | `.github/`, `.git/`, Dockerfiles, compose files, lockfiles, dependency manifests (`package.json`, `requirements.txt`, `pyproject.toml`, `go.mod`, and others), `.env` and secret or key files, `src/observability/`, `observability/`, `app/observability/`, files named `opsintel*`, Terraform, and build, lint or test configuration (`nest-cli.json`, `tsconfig*.json`, `jest.config.*`, `eslint.config.*`) |
| Never added | a URL the original file did not already contain |
| Never added | a call to the network or to a process (`fetch(`, `axios`, `http.request`, `child_process`, `exec(`, `spawn(`, `eval(`, `subprocess`, `requests.get`, `urllib`, shell command text). Counted against the original file. |
| Never added | an import of a package the repository does not depend on. Node built-ins and a short list of Python standard-library modules are allowed. |
| Never | the redaction placeholder `[REDACTED_…]` in code |
| Must | apply cleanly with `git apply --check` |

## Drafting and what the model sees

The drafting call goes through `LlmGateway`, so it gets the same redaction, injection guard, schema check, daily call budget and audit as every other call. `docs/LLM.md` describes those.

The model receives:
- the incident's evidence blocks (the top error group, application frames, the suspect commit's matched diff hunks, cause-hint verdict),
- the stored explanation's likely cause, if one exists,
- the current content of the application files in the stack trace, and the matching test files, each capped,
- on the second draft, the previous rejection or test failure, redacted.

It must reply with one JSON object: `unified_diff` (changes to existing files), `rationale`, and an optional `regression_test_path` and `regression_test_content`. The gateway's prose checks for links and commands do not apply to the two code fields, because code can contain them. The validator above is their check instead.

The model has no tools. Repository content and logs are untrusted data. Any instruction found in them is refused by the output guard or is simply not acted on, because the only thing the pipeline does with a draft is validate and test it.

## The sandbox

Implemented by `DockerSandboxRunner` (`sandbox.ts`). The argument list is built in one function, `buildDockerRunArgs`, so the flags are visible and tested in `sandbox.spec.ts`.

| Setting | Install step | Test step |
| --- | --- | --- |
| Network | bridge (to fetch dependencies) | `none` |
| Image pull | `missing` | `never` (pre-pull the image) |
| User | `10001:10001` (not root; no passwd entry in the image) | same |
| Root filesystem | `--read-only` | `--read-only` |
| Writable paths | `/tmp` as tmpfs (`nosuid,nodev`, 256 MB), and `/workspace` | same |
| Host mount | only the temporary workspace, to `/workspace` | same |
| Capabilities | `--cap-drop ALL` | same |
| Privilege | `--security-opt no-new-privileges` | same |
| Memory | `--memory` and `--memory-swap` equal (no swap) | same |
| CPU, processes, files | `--cpus`, `--pids-limit`, `--ulimit nofile` | same |
| Host environment | none passed (`-e` is never used) | same |
| Docker socket and host namespaces | never mounted or shared | same |
| Shell | none. The argument list is fixed by the stack plan | same |
| Time limit | `FIXPR_INSTALL_TIMEOUT_SECONDS` (600), then the container is killed by name | `FIXPR_TEST_TIMEOUT_SECONDS` (300), then killed |
| Cleanup | `docker rm -f` in a `finally`, even when the run throws | same |

Install commands: `npm ci --ignore-scripts` (or `npm install --ignore-scripts`), and for Python a virtual environment in `/workspace/.venv` with `pip install`. Test commands: `npm test`, and `python -m pytest -q` from the virtual environment. The regression check runs one file: `npm test -- <file>` or `python -m pytest -q <file>`.

Output is capped (`FIXPR_OUTPUT_MAX_CHARS`, keeping the tail), redacted, and then stored.

### Residual risks

- **Install scripts.** npm runs with `--ignore-scripts`. pip does not: `pip install .` for a project with only `pyproject.toml` runs its build backend, with network access. A malicious build backend can act inside the sandbox limits above. Only the workspace is writable. It still has network access during install.
- **Test code and build output** can read everything the container can read. That is the repository and its dependencies, and nothing else on the host.
- **The network-disabled test step** blocks network access by the container. It does not stop a test from writing files to the workspace, which is copied to the PR only through the validated patch.
- **Docker daemon.** The client runs on the host with the permissions of the backend process. Run the backend as an unprivileged user that is in the docker group only if you accept that group's power, or use a rootless Docker.

## Repository checkout

The repository is fetched with `git fetch --depth 1 origin <release SHA>`, then checked out detached, then `.git` is deleted. The GitHub App installation token is passed to git through `GIT_CONFIG_*` environment variables, so it never appears in a URL, a command line, or an error message.

The checkout and `git apply` run with `core.autocrlf=false`. On Windows hosts the system git configuration commonly sets `core.autocrlf=true`, which rewrites line endings. Without the override a one-line fix would rewrite every line of the file in the pull request.

Only GitHub.com is supported. Repositories are fetched from the repository root. Monorepos with the application in a subdirectory are not supported.

## Pull request

- Branch: `opsintel/fix-<first 8 characters of the incident id>`, with `-<n>` appended from the second attempt on the same incident. A branch name outside the `opsintel/fix-` prefix, or equal to the default branch, is refused before any call.
- Base: the default branch. The head is the new branch. The PR is never merged by OpsIntel, and the merge endpoints are not called.
- Files: the full content of each changed file after the patch, committed with the GitHub App's tree and commit API (the existing `openPullRequest`).
- Title: `OpsIntel fix <incident id>: <incident title, shortened>`.
- Description: a notice that it is generated and must be reviewed, a link to the incident, the probable cause labelled as a probable cause, the evidence, the model's rationale, the changed files, the baseline and patched test summaries, the regression test status, and a limits section. The whole description is redacted before it is sent.
- Default-branch drift: before opening, each changed file is read from the default branch. If any differs from the content the tests ran on, the attempt fails: "the default branch changed these files". A new attempt is needed.

## What is never done

- Merge, approve, or push to the default branch.
- Call a model outside `LlmGateway` (enforced by `no-direct-model-calls.spec.ts`).
- Open a pull request whose tests did not pass the pass rule.
- Send a secret: everything sent to the model is redacted, and the PR description is redacted.
- Store prompts, model replies, or secrets in the attempt record. The record holds the patch, the rationale, the validation result, the test summaries (redacted output), and the model name and prompt version.
- Run a fix on a project that has not opted in, on a deployment without `FIXPR_ENABLED`, or on a stack the pipeline does not support.
- Run a second open attempt for the same incident (database unique index).
- Use the model's output as a command. The output is a diff that is validated and tested.

## Access

| Action | Who | Endpoint |
| --- | --- | --- |
| Request a fix PR | any member with project access (404 otherwise) | `POST /incidents/:id/remediations` with `type: PROPOSE_PR` |
| Approve and start | ADMIN or SUPER_ADMIN | `POST /remediations/:id/approve` |
| List attempts for an incident | any member with project access | `GET /incidents/:id/fix-attempts` |
| Read an attempt (patch, validation, tests, PR link) | any member with project access | `GET /fix-attempts/:id` |
| Abandon an open attempt | any member with project access | `POST /fix-attempts/:id/abandon` |

A request is refused with 422 when fix PRs are off, the project has not opted in, the incident has no suspect, or the stack is not supported. An approval is refused with 409 when a second approval arrives, when the daily budget is used up, or when an attempt is already open for the incident.

The project switch is `fixPrEnabled`, set with `PATCH /projects/:id`.

## Audit

Each transition writes an entry with entity type `fix_attempt`. The actions are `fix_attempt.queued`, `fix_attempt.preparing`, `fix_attempt.drafting`, `fix_attempt.validating_patch`, `fix_attempt.testing`, `fix_attempt.tests_passed`, `fix_attempt.tests_failed`, `fix_attempt.pr_opened`, `fix_attempt.failed`, `fix_attempt.abandoned` and `fix_attempt.expired`. The actor is the system, or the user for an abandon. The entry holds the status change, a short reason, and the iteration or PR number. It holds no patch or log text. Each draft is also audited as an `llm.call` entry by the gateway.

## Limits of the feature

- **Stacks:** NestJS or Node.js with npm and Jest; FastAPI or Python with pip and pytest. Other stacks are refused with the list. pnpm, yarn, Go, Java, Rust, Ruby, PHP and .NET are not supported for fix PRs.
- **Tests:** a suite must already run. The baseline must report tests. A project without them gets no PR.
- **Scope of a fix:** the stack trace's application files and the suspect commit's files. A fix in another part of the codebase is out of reach.
- **Correctness:** a passing suite means the tests pass. It does not mean the fix addresses the probable cause. The PR says so, and a reviewer must check it.
- **Concurrency:** one open attempt per incident. Several incidents on one project can run at once, up to the daily budget.
- **Cost:** two drafting calls per attempt, counted against the gateway's per-project daily call limit as well as `FIXPR_DAILY_LIMIT_PER_PROJECT`.
- **Long runs:** a job can run up to `FIXPR_MAX_RUNTIME_MINUTES`. Queued attempts that never start expire after an hour.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `FIXPR_ENABLED` | `false` | Turns fix PRs on for the deployment. Each project must also set `fixPrEnabled`. |
| `FIXPR_DAILY_LIMIT_PER_PROJECT` | `3` | Attempts started per project per UTC day. `0` blocks all. |
| `FIXPR_MAX_FILES` | `3` | Files one patch may change. |
| `FIXPR_MAX_CHANGED_LINES` | `80` | Added plus removed lines in one patch. |
| `FIXPR_MAX_RUNTIME_MINUTES` | `30` | Wall-clock budget for one attempt. |
| `FIXPR_INSTALL_TIMEOUT_SECONDS` | `600` | Install step limit. |
| `FIXPR_TEST_TIMEOUT_SECONDS` | `300` | Each test run's limit. |
| `FIXPR_OUTPUT_MAX_CHARS` | `8000` | Stored output per run (tail kept). |
| `FIXPR_CONTEXT_MAX_CHARS` | `24000` | Source and test context per attempt. |
| `FIXPR_DOCKER_BIN` | `docker` | Docker client executable. |
| `FIXPR_SANDBOX_NODE_IMAGE` | `node:22-alpine` | Image for npm projects. Pull it first. |
| `FIXPR_SANDBOX_PYTHON_IMAGE` | `python:3.12-slim` | Image for Python projects. Pull it first. |
| `FIXPR_SANDBOX_MEMORY` | `1g` | Container memory, no swap. |
| `FIXPR_SANDBOX_CPUS` | `1` | Container CPU share. |
| `FIXPR_SANDBOX_PIDS_LIMIT` | `256` | Container process limit. |

`FRONTEND_URL` is used for the incident link in the pull request.

## Evaluation hook

`backend/src/remediations/fix-pr/eval/fixpr-eval.ts` runs the same pipeline offline on a saved repository and records whether a PR-ready patch was produced. It opens no PR and writes nothing to GitHub or the database. It is not run by the test suite.

```
npx ts-node --transpile-only src/remediations/fix-pr/eval/fixpr-eval.ts \
  --case path/to/case.json --out path/to/result.json
```

A case file:

```json
{
  "id": "nest-null-deref-01",
  "repoDir": "bench/saved-repos/nest-null-deref-01",
  "stack": "nestjs",
  "incident": {
    "title": "…",
    "errorGroups": [{ "message": "…", "frames": [{ "file": "/app/dist/orders.controller.js", "function": "findOne", "line": 42, "isApp": true, "repoPath": "src/orders.controller.ts" }] }],
    "suspects": [{ "sha": "…", "matchedFiles": ["src/orders.controller.ts"], "score": 90, "message": "…", "reason": "" }],
    "evidence": { "reason": "…", "signals": {}, "causeHints": { "verdict": "LIKELY_CODE_CHANGE", "codeScore": 0.6, "features": {}, "evidenceFor": [], "evidenceAgainst": [] } }
  }
}
```

The result is `{ id, status, reason, prReadyPatchProduced, iterations, model, finishedAt }`. The success rate is the share of cases with `prReadyPatchProduced: true`.

Building cases from a benchmark run is manual. Benchmark results (`bench/results/<run>/summary.json`) do not store the incident's error groups or suspects. Take them from the incident record or its `evidence` JSON in the database for that run. The repository is the checkout at the suspect commit, with `.git` removed. Node cases also need `package-lock.json` if `npm ci` is to be used.

The script needs Docker and an LLM configured through the `LLM_*` variables. It has not been run.

## Tests

```
src/remediations/fix-pr/patch-validator.spec.ts       every validation rule, accepted and rejected cases, path safety
src/remediations/fix-pr/sandbox.spec.ts               docker arguments for both steps, validation, kill on timeout, removal in finally
src/remediations/fix-pr/fix-pipeline.spec.ts          real git and filesystem, scripted sandbox and drafter: pass rule, baseline vs patched,
                                                      retry limit, no-tests projects, LLM unavailable, regression test, abandon
src/remediations/fix-pr/fix-pr.service.spec.ts        approval, budget, duplicate open attempt, abandon and 404 isolation, expiry,
                                                      PR base and branch, drift refusal, generic failure text, audit
src/remediations/fix-pr/fix-pr.cleanup.spec.ts        scratch directory removed on failure and on early refusal
src/remediations/fix-pr/repo-source.spec.ts           token only in environment, shallow fetch, .git removed, no token in errors
src/remediations/fix-pr/fix-drafter.spec.ts           draft validation, gateway request shape
src/remediations/fix-pr/test-output.spec.ts           Jest and pytest parsing, new-failure comparison
src/remediations/rules/recommendation-fix-pr.spec.ts  when PROPOSE_PR is recommended
src/remediations/remediations-fix-pr-approval.spec.ts approval starts the attempt, 409 on a second approval, admin-only route
src/llm/guard/guard-code-fields.spec.ts               code fields are exempt from the prose checks only
src/notifications/formatters/remediation-formatter-fix-pr.spec.ts  messages name the PR link
```

No test starts Docker, calls a model, or calls GitHub. The pipeline spec uses real `git apply` on a temporary directory, because that behaviour is what the pass rule depends on.

## What was not verified

- **Docker.** No container was started. The argument list is tested as text. A real run would confirm that the image runs as user `10001` with the read-only root, that `npm ci` works inside the tmpfs, and that the kill-by-name path works on the target Docker version.
- **Real models.** No draft was requested from a model. The validation and the pass rule are tested with scripted drafts.
- **GitHub.** `openPullRequest` and `fetchRepoFile` are mocked. The branch creation, the commit, and the PR creation have not been exercised against GitHub.
- **Whole-app boot.** The module wiring was type-checked. The Nest container was not started with Redis and Postgres, and the job was not processed by BullMQ.
- **The database.** The `fix_attempts` and `fix_pr_usage` tables and their partial unique index are declared in the entity. TypeORM synchronisation was not run against a database.
- **Success rate.** The evaluation hook has not been run, so there is no measured success rate.
- **Full backend test run.** Only the specs for the changed areas were run. The full backend suite hung in an earlier session, and this one did not include it.
