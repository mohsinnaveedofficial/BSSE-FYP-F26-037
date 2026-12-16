# Incident detection (C1)

This document describes how OpsIntel decides that a release made things worse. Every value named here is the default in `backend/src/incidents/detection/detector-config.ts`. Change a value per project with the override mechanism in [Configuration](#configuration).

## Pipeline

1. **Windows.** A fast check runs 3 minutes after a successful deploy, and a slow check runs 15 minutes after it. The post-deploy window starts at the deploy. The pre-deploy baseline is the same length, directly before the deploy. A seasonal baseline is the same clock window 24 hours earlier.
2. **Telemetry.** Loki supplies error-log counts and error lines. Prometheus supplies request totals, 5xx totals, latency histogram buckets and restart counters. Counts are sampled every 30 s by default.
3. **Fingerprints.** Error lines are parsed (Node.js or Python), grouped by a stable fingerprint, and marked new if they did not appear in the baselines or in the 60-minute look-back.
4. **Signals.** Four signals are tested: error-log rate, 5xx share, latency-tail rate and crashes. Each signal is compared with each baseline. The most conservative comparison (largest p-value) is kept.
5. **Decision.** Guards, multiple-testing correction, confirmation rules and a severity rule produce one of: fire, near miss, or quiet.
6. **Record.** Every run stores the signal statistics, thresholds, windows, queries (with their outcome), noise counts, cause hints and the config hash. Quiet checks are stored too, so a dashboard can show why OpsIntel did not fire.

The decision is a pure function of the telemetry and config. Repeating a finished check reads the same windows and gives the same record.

## Window and confirmation defaults

These are operational defaults in addition to the statistical and impact thresholds below:

| Setting | Default | Meaning |
| --- | --- | --- |
| `windows.fastMinutes` / `slowMinutes` | 3 / 15 minutes | Post-deploy check windows. |
| `windows.baselineMultiplier` | 1 | Baseline duration as a multiple of the post window. |
| `windows.stepSeconds` | 30 seconds | Count bucket and latency sample interval. |
| `windows.seasonalBaselines` / `seasonalOffsetHours` | `true` / `[24]` | Compare with the matching clock window one day earlier. |
| `windows.crashLookbackHours` | 6 hours | Historical exposure for the crash reference rate. |
| `windows.fingerprintLookbackMinutes` | 60 minutes | Additional history used to identify previously seen fingerprints. |
| `windows.crashGraceSeconds` | 30 seconds | Ignore rollout restarts immediately after deploy. |
| `windows.maxLogLines` | 1,000 lines | Maximum Loki lines fetched for grouping per window. |
| `windows.ingestionLagSeconds` | 15 seconds | End telemetry windows this far behind the current time. |
| `monitor.enabled` | `false` | Ongoing monitoring is opt-in (`DETECTOR_MONITOR_ENABLED=true`). |
| `monitor.intervalMinutes` / `windowMinutes` | 5 / 15 minutes | Monitor tick cadence and sliding post window. |
| `monitor.correlationLookbackMinutes` | 120 minutes | Recent-release correlation window for monitoring. |
| `guards.strongRatio` / `guards.latency.strongRatio` | 3 / 2 | Minimum effect ratio for a strong single-signal path. |
| `guards.latency.rangeSeconds` | 60 seconds | Rolling range used for each histogram-bucket sample. |
| `confirmation.requireForLowSeverity` | `true` | A lone signal below HIGH severity, without a strong effect, waits for corroboration. |
| `confirmation.monitorConsecutiveTicks` | 2 | Monitor hits needed for non-critical findings, each in evidence the first hit did not contain. |
| `confirmation.monitorMaxOverlapFraction` | 0.1 | Largest share of a monitor window that may overlap the window where the candidate first appeared. Must be in [0, 1). |
| `cause.onsetToleranceSeconds` | 90 seconds | Onset window considered to begin at deployment. |
| `cause.endpointConcentrationShare` | 0.6 | Route share needed for concentrated endpoint evidence. |
| `cause.gradualCorrelation` | 0.7 | Spearman threshold for gradual-onset evidence. |
| `cause.crossVersionShare` | 0.35 | Other-version error share indicating cross-version spread. |
| `cause.minCategoryEvents` / `dominantCategoryShare` | 3 / 0.3 | Minimum category increase and share for cause evidence. |
| `fingerprintFrames` | 3 | Maximum top application frames included in a fingerprint. |

## Statistical methods

### Error-log and 5xx rates: rate-ratio test

Events are counted in the baseline window `(k1, e1)` and the post window `(k2, e2)`, where `e` is exposure (requests when Prometheus provides them, otherwise seconds).

Under H0 (equal rates), conditional on `N = k1 + k2`, the post count follows `Binomial(N, pi0)` with `pi0 = e2 / (e1 + e2)`. The one-sided p-value is `P(X >= k2)`. This is the exact conditional test for two Poisson rates. It is conservative, so it does not invent evidence.

**Overdispersion.** Errors are bursty (retries, one bad client), so plain Poisson is too eager. The dispersion factor `phi = Var/Mean` is estimated from the baseline and post-window buckets together by the Pearson statistic. (Earlier versions used the baseline alone, which gave no information when the baseline had few slow requests.) The counts are divided by `phi` before the binomial tail is taken (quasi-Poisson), and the 95% CI widens by `sqrt(phi)`.

- Buckets needed for the estimate: 6. Fallback when there are fewer: `phi = 1.5`.
- Clamp: `phi` in `[1, 10]`.

**Rate ratio.** Reported as `(k2 + 0.5)/e2 / ((k1 + 0.5)/e1)`, so a zero baseline still gives a finite number.

### Latency: histogram-tail rate ratio

The detector queries cumulative `http_request_duration_seconds_bucket` increments at the configured query step. It chooses the smallest finite bucket boundary containing at least 99% of baseline observations, unless `guards.latency.thresholdSeconds` supplies a fixed boundary. For each step it counts requests slower than that same boundary in both windows (`+Inf` count minus the selected cumulative bucket).

Those tail counts use the same one-sided conditional rate-ratio test and baseline Pearson overdispersion estimate as error counts. The overdispersion for this signal is pooled over both windows, as for error counts. Since the Prometheus bucket query uses a rolling range, its design effect is `rangeSeconds / stepSeconds` (60 / 30 = 2 at production defaults), capped by the configured maximum dispersion of 10. The rate ratio remains meaningful when the baseline tail count is zero because the test uses the same 0.5 smoothing.

The guards are minimum post-window traffic and minimum relative tail-rate increase. Because the test compares bucket counts rather than sampled p95 values, a short window can still detect a large regression without requiring many quantile samples. A jump from millisecond latency to seconds moves requests across histogram boundaries and is detectable even in the default fast window.

### Crashes: Poisson tail against a long reference

Crashes are rare. Two 3-minute windows cannot tell 0 from 2 with any power. The reference rate comes from the 6 hours before the deploy: `rate = (count + 0.5) / seconds`. The post count is tested with `P(X >= k)` under `Poisson(rate x postSeconds)`. The `+0.5` keeps a clean history from giving an expected rate of exactly zero.

### Multiple testing

The three rate signals are corrected together with Holm step-down. Only signals whose guards pass take part in the correction. A signal that cannot fire is not charged for. Holm controls the family-wise error rate for any dependence between tests and is never less powerful than Bonferroni.

### New fingerprints

Events whose fingerprint never appeared in a baseline are counted. The signal is FIRING when at least 5 new events make up at least 20% of the post-window error events. It is weighted heavily: when it is firing, the rate signals only need `p < 0.05` (not the Holm-adjusted alpha) and the fast path accepts them.

## Guards

A signal can fire only if all its guards pass. The first failing guard is recorded as `blockedBy`.

| Guard | Default | Applies to | Meaning |
| --- | --- | --- | --- |
| `minRequests` | 20 | error logs, 5xx, latency | Requests in the post window. Blocks decisions on tiny traffic. |
| `minAbsoluteIncrease` | 5 | error logs, 5xx | Events above the count expected from the baseline rate. |
| `minRelativeIncrease` | 2.0 | error logs, 5xx | Rate ratio post / baseline. |
| `minShareIncrease` | 0.005 (0.5 pp) | 5xx | Increase in the 5xx share of requests. |
| `latency.thresholdSeconds` | `null` | latency | Fixed histogram bucket boundary (must match a bucket exposed by Prometheus); `null` selects the baseline p99 bucket boundary. |
| `latency.minRelativeIncrease` | 1.5 | latency | Post / baseline rate of requests slower than the selected boundary. |
| `latency.rangeSeconds` | 60 | latency | Rolling histogram bucket range; overlap is discounted through the design effect. |
| `crash.minCrashes` | 2 | crashes | Crashes or restarts in the post window. |
| `newFingerprint.minEvents` / `minShare` | 5 / 0.2 | new fingerprints | Size of the new-fingerprint evidence. |

Crashes count the largest of three sources: process restarts (`changes(process_start_time_seconds)`), container restarts (`kube_pod_container_status_restarts_total`), and exit lines in the logs (uncaughtException, OOMKilled, SIGKILL, and similar). The first 30 s after a deploy are excluded as rollout noise.

## Significance levels

| Setting | Default | Use |
| --- | --- | --- |
| `stats.alpha` | 0.01 | Holm-adjusted level for rate and latency signals, release checks. |
| `stats.strongAlpha` | 1e-4 | Adjusted p-value that counts as strong evidence on its own. |
| `stats.nearMissAlpha` | 0.1 | Raw p-value below which a non-firing signal is stored as a near miss and carried to the next window. |
| `stats.monitorAlpha` | 1e-4 | Level for ongoing-monitor ticks, which look about every 5 minutes. |
| `stats.crashAlpha` | 1e-3 | Level for the crash test. |
| `stats.newFingerprintAlpha` | 0.05 | Raw level used when new-fingerprint evidence is firing. |

## Decision rules

A rate or latency signal that passes its guards and its adjusted level is **FIRING**. Then:

1. **Crash fast path.** A firing crash signal fires at once with `CRASH_FAST_PATH`. No confirmation is needed.
2. **CRITICAL impact** fires at once, whatever the path.
3. **New fingerprint** with a firing rate signal fires as `NEW_FINGERPRINT`.
4. **Two rate signals** fire as `MULTI_SIGNAL`.
5. **One strong signal** (adjusted p below `strongAlpha` and ratio at least `guards.strongRatio` = 3, or latency ratio at least 2) fires as `STRONG_SINGLE_SIGNAL`.
6. **Severity HIGH or CRITICAL** fires as `IMPACT_SEVERITY`. A lone signal at MEDIUM or LOW severity without a strong effect does not fire at once.
7. **Otherwise** the signal is held as `pending`. The next window fires it (`CONSECUTIVE_WINDOW`) if it is still firing. In release checks that is the slow check, which reads what the fast check left. Monitor ticks have their own rule below.

Pending signals are stored on the check, so the slow check reads what the fast check left. Monitor checks also store the end time of the window where the pending evidence first appeared (`pendingSinceMs`).

## Severity

Severity comes from user impact. The inputs are excesses over the baseline.

| Level | Rule (first match wins) |
| --- | --- |
| CRITICAL | crashes >= 3, or 5xx share increase >= 25%, or >= 10% for 10 min or more |
| HIGH | crashes >= 2, or 5xx share increase >= 10%, or >= 5% for 10 min or more, or latency-tail rate ratio >= 4 |
| MEDIUM | crashes >= 1, or 5xx share increase >= 2%, or latency-tail rate ratio >= 2, or error logs per request increase >= 0.05 |
| LOW | none of the above |

A latency ratio only counts once the latency signal is firing. `sustainedMinutes` = 10.

## Cause hints

Each incident stores `causeHints`, the structured evidence the later decision layer needs. Each feature has a direction (`CODE`, `NOT_CODE`, `NEUTRAL`, `UNKNOWN`) and a signed weight. The code score is the clamped sum, in [-1, 1].

| Feature | Code weight | Not-code weight | Rule |
| --- | --- | --- | --- |
| `onsetAtDeploy` | +0.25 | -0.15 | First elevated bucket within 90 s of the deploy, or later. |
| `gradualOnset` | | -0.25 | Spearman ramp >= 0.7 and last third at least twice the first third. |
| `endpointConcentration` | +0.2 | -0.1 | One route has >= 60% of the 5xx increase, or >= 3 routes with < 35% each. |
| `newFingerprint` | +0.35 firing / +0.1 present | -0.15 | New fingerprints, or none new with enough events. |
| `noApplicationSourceChanges` | | -0.8 | Release changed files are known and include no application source file; includes config-only and no-new-commit releases. |
| `dependencyTimeouts` | | -0.3 | Timeout and refusal lines rise by >= 3 and explain >= 30% of errors. |
| `hostResourceErrors` | | -0.3 | Disk, file-descriptor, memory and pool lines, same rule. |
| `oomKills` | | -0.25 | Any OOM increase. |
| `crossVersionSpread` | | -0.4 (-0.2 if spread) | >= 35% of errors come from versions other than the new release. |

Verdict: `LIKELY_CODE_CHANGE` at score >= 0.4, `LIKELY_NOT_CODE` at score <= -0.25, otherwise `UNCERTAIN`. The no-source feature is only evaluated when release file changes are known. Source paths are identified by common application-language extensions (C/C++, C#, Go, Java, JavaScript/TypeScript, PHP, Python, Ruby and Rust); test/spec paths and `*.config.*`/`*.conf.*` files are excluded. For monitor incidents with no release, `onsetAtDeploy` is `UNKNOWN`.

## Monitoring

The monitor runs every 5 minutes (`DETECTOR_MONITOR_ENABLED=true`). It checks the last 15 minutes against the window before it and the same window 24 h earlier, at `monitorAlpha`.

**Confirmation of non-critical findings needs independent evidence.** A candidate that first appears in a window must be seen again in a window whose start is no earlier than that window's end, less `monitorMaxOverlapFraction` of its length. Two consecutive 5-minute ticks share two thirds of their data, so the earlier rule let one anomalous bucket confirm itself. Under this rule a candidate first seen at tick T is confirmed at about T + 15 minutes, if it is still firing then. Release checks are unchanged, and so are the crash fast path and CRITICAL impact.

**Monitor detection-latency cost (measured, `simulation.spec.ts`, 10 sustained error x8 trials, seeds 8000 to 8009):**

| Confirmation rule | Detected within 30 min | Detection delays (min) |
| --- | --- | --- |
| Overlap allowed (`monitorMaxOverlapFraction` 0.99, approximates the earlier rule) | 9 of 10 | 15 x8, 10 |
| Independent evidence (0.1, the default) | 1 of 10 | 10 |

The delay alone is about 15 minutes, which is inside the 30-minute goal. The loss comes from the pre-deploy baseline. It is the window directly before the post window, so after 15 minutes it contains the fault. The rate-ratio guard then fails or the significance drops, and the conservative choice across baselines (`pickConservative`) keeps the weaker comparison. In one checked tick the pre-deploy comparison had ratio 2.36 and p = 2.2e-4, while the seasonal 24-hour comparison had p = 1.1e-12, and the detector reported the pre-deploy one. Pinning the monitor baseline to the window before the first evidence would remove this. That is a design change not made here.

**Release correlation.** A monitor tick is correlated with a release only if the latest successful release landed within 120 minutes. Otherwise `releaseCorrelation.kind = 'NONE'` and the incident title says "no release correlation".

**Limitation.** `Incident` and `IncidentCheck` require a release, and this change adds no migration. Monitor results are therefore stored against the project's latest successful release. Read `evidence.releaseCorrelation.kind`, not the release link, to know whether a release is involved.

## Config

Defaults are merged in this order, later layers winning key by key:

1. Built-in defaults.
2. Legacy env vars: `DETECTOR_MIN_TRAFFIC` (sets `guards.minRequests`), `DETECTOR_MIN_ABSOLUTE_INCREASE`, `DETECTOR_RATE_RATIO_THRESHOLD`, `INCIDENT_INITIAL_WINDOW_MINUTES`, `INCIDENT_LONG_WINDOW_MINUTES`, `DETECTOR_MONITOR_ENABLED`, `DETECTOR_MONITOR_INTERVAL_MINUTES`.
3. `DETECTOR_CONFIG_JSON`, applied to every project.
4. Project overrides from `DETECTOR_PROJECT_CONFIG_FILE` or `DETECTOR_PROJECT_CONFIG_JSON`, keyed by `"*"`, then `owner/repo`, then project id.

An invalid override is rejected for that project as a whole. A warning is stored and the defaults are used.

Query templates (`queries.*`) can be replaced per project. An empty template disables that query. Ignore rules (`noise.rules`) and built-in rule ids (`health-check`, `client-disconnect`, `third-party-timeout`) can be disabled or replaced.

## Noise

Built-in ignore rules, excluded from fingerprints and counts and pushed into LogQL as `!~` filters:

- **health-check:** errors in requests to `/health`, `/healthz`, `/readyz`, `/livez`, `/ping`, `/_health` and `/__health`.
- **client-disconnect:** aborted requests, broken pipes, `ECONNRESET` on write.
- **third-party-timeout:** timeouts whose line also names a known third-party host (Stripe, SendGrid, Twilio, Slack, Google APIs, Facebook Graph). The host list is configurable.

## Tuning

Thresholds should be chosen from data. The tuning command replays the detector offline on benchmark telemetry:

```bash
cd backend
npm run detector:tune -- --results ../bench/results/<run_id> \
  --grid "windows.fastMinutes=2,3;stats.alpha=0.01,0.001;guards.minRelativeIncrease=1.5,2,3"
```

Options: `--results` (default: newest run under `bench/results`), `--grid` (cartesian product of overrides), `--grid-file` (named JSON configs), `--base` (overrides applied to every row), `--step` (bucket width), `--sort recall|fa|latency`, `--format table|csv|json`, `--detail` (lists missed scenarios and false alarms), `--demo` (synthetic data).

Each row reports recall (overall, crash, rate/latency, infrastructure), false alarms on decoys, median and p90 detection latency, and whether it meets the starting targets from `docs/EVALUATION.md`: crash recall >= 90%, rate/latency recall >= 70%, median latency <= 120 s, zero false alarms on decoys.

Replay runs the same `decide()` as production. Two assumptions apply: the snapshots are short, so seasonal baselines are not replayed; and the crash reference is the pre-deploy window scaled to the look-back.

### Sample output

The output below is from `--demo`, which generates synthetic telemetry. It shows how the tool behaves. It does not measure real recall.

```text
Results: C:\Users\Mohsin\AppData\Local\Temp\opsintel-demo-3F0mDW
Scenarios: 36 (27 faults, 9 decoys)
SYNTHETIC DEMO DATA: 36 generated scenarios in C:\Users\Mohsin\AppData\Local\Temp\opsintel-demo-3F0mDW. Not benchmark results.
config                                   recall  crash  rate/lat  infra  FA  FA/decoy  med lat  p90 lat  TP/FN/FP  ok
---------------------------------------  ------  -----  --------  -----  -----  --------  -------  -------  --------  -----
default                                     85%   100%       67%   100%   0        0%     180s     300s    23/4/0  
windows.fastMinutes=2 stats.alpha=0.01      85%   100%       67%   100%   0        0%     120s     300s    23/4/0  
windows.fastMinutes=2 stats.alpha=0.001     67%   100%       25%   100%   0        0%     120s     120s    18/9/0  
windows.fastMinutes=3 stats.alpha=0.01      85%   100%       67%   100%   0        0%     180s     300s    23/4/0  
windows.fastMinutes=3 stats.alpha=0.001     67%   100%       25%   100%   0        0%     180s     180s    18/9/0  
* = meets targets: crash recall >= 90%, rate/latency recall >= 70%, median latency <= 120s, no false alarms on decoys
```

Reading the demo: the stricter `alpha=0.001` loses rate and latency recall. `fastMinutes=2` lowers median latency without losing recall. The missed scenarios are the small latency and memory-leak effects, which are close to the noise floor by design.

## Verification status

- Unit tests cover the special functions, the rate-ratio and rank tests against brute-force references, overdispersion, the decision rules, severity, cause hints, configuration, noise, parsers (Node and Python fixtures, including truncated and malformed), fingerprint stability, and the orchestrator and service.
- A simulated clean week (about 2,000 monitor ticks per service and three deploys per day) raises no alerts.
- Detection power is checked on synthetic faults: crash loops, error surges, error steps, latency, and a sustained monitor-only problem.
- Not yet done: a run against real `bench/results`. Numbers from the benchmark are needed before the thresholds above are final.

## Telemetry scope

Detection and the ongoing monitor only query data that the project's own telemetry scope selects:

- **Prometheus job** (prometheusJob): every PromQL query has job="<value>".
- **Loki labels** (lokiLabels): every LogQL query has the stream selector built from these labels.

A project with no job, or no labels, is never queried. Its release check or monitor tick is recorded as SKIPPED with reason NOT_CONFIGURED, which lists the missing fields. It never produces an incident. A stored value that could break a query is recorded as INVALID_CONFIGURATION. There is no fallback label such as pp="nest-demo".

The onboarding PR fills both fields when it opens, and again when the PR reaches VALIDATED. The values come from the generated templates: pp is the sanitized project name, and the Prometheus job has the same name. Values an admin has set are kept. The scrape job in your Prometheus config must use the same name.
