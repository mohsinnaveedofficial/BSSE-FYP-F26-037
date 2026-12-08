import { IncidentSeverity } from '../enums/incident-severity.enum';
import { ErrorGroupSummary } from '../entities/incident.entity';
import { DetectorConfig } from './detector-config';
import {
  ConfirmationState,
  CrashReference,
  DecisionRecord,
  DetectionMode,
  FirePath,
  ImpactMetrics,
  NewFingerprintEvidence,
  SignalComparison,
  SignalEvaluation,
  SignalName,
  SignalResult,
  SignalStatus,
  WindowData,
} from './detection.types';
import {
  evaluateCrashes,
  evaluateErrorLogs,
  evaluateHttp5xx,
  evaluateLatency,
} from './signal-evaluators';
import { assessSeverity } from './severity';
import { holmAdjust } from './stats/multiple-testing';

export interface DetectInput {
  cfg: DetectorConfig;
  mode: DetectionMode;
  post: WindowData;
  /** Pre-deploy baseline first, seasonal baselines after it. */
  baselines: WindowData[];
  crashReference: CrashReference | null;
  newFingerprint: NewFingerprintEvidence;
  /** Signals that were significant but unconfirmed in the previous window. */
  previousPending: SignalName[];
  /** End time (ms) of the window where previousPending first appeared (monitor mode). */
  previousPendingSinceMs?: number | null;
}

/**
 * Monitor mode confirmation must rest on evidence the first window did not
 * already contain. A confirming window overlaps the first one by at most
 * `monitorMaxOverlapFraction` of its length. Without a recorded first window
 * (state written before this rule) nothing counts as independent yet, so the
 * clock starts on the next tick.
 */
export function monitorEvidenceIsIndependent(
  post: WindowData,
  firstWindowEndMs: number | null | undefined,
  cfg: DetectorConfig,
): boolean {
  if (firstWindowEndMs === null || firstWindowEndMs === undefined) return false;
  const windowMs = post.endMs - post.startMs;
  const overlapMs = Math.max(0, firstWindowEndMs - post.startMs);
  return overlapMs <= cfg.confirmation.monitorMaxOverlapFraction * windowMs;
}

const RATE_SIGNALS: SignalName[] = ['errorLogs', 'http5xx', 'latencyTail'];

/**
 * New-fingerprint evidence: error groups in the post window whose fingerprint
 * never appeared in any baseline (pre-deploy window, seasonal windows, and the
 * longer fingerprint look-back).
 */
export function assessNewFingerprints(
  groups: ErrorGroupSummary[],
  cfg: DetectorConfig,
): NewFingerprintEvidence {
  const total = groups.reduce((s, g) => s + g.count, 0);
  const fresh = groups.filter((g) => g.isNew);
  const newEvents = fresh.reduce((s, g) => s + g.count, 0);
  const share = total > 0 ? newEvents / total : 0;
  const t = cfg.guards.newFingerprint;
  let status: SignalStatus = 'OK';
  let reason = 'no fingerprint absent from the baseline';
  if (total === 0) {
    reason = 'no error events to fingerprint';
  } else if (newEvents >= t.minEvents && share >= t.minShare) {
    status = 'FIRING';
    reason = `${newEvents} events (${(share * 100).toFixed(0)}%) in ${fresh.length} fingerprint(s) absent from the baseline`;
  } else if (newEvents > 0) {
    status = 'NEAR_MISS';
    reason = `${newEvents} events (${(share * 100).toFixed(0)}%) in new fingerprints, below ${t.minEvents} events / ${(t.minShare * 100).toFixed(0)}%`;
  }
  return {
    status,
    newEvents,
    totalEvents: total,
    share,
    newFingerprints: fresh.slice(0, 5).map((g) => ({
      fingerprint: g.fingerprint,
      count: g.count,
      message: g.message.slice(0, 200),
      topFrame: g.topFrame
        ? `${g.topFrame.file}#${g.topFrame.function}`
        : undefined,
    })),
    thresholds: { minEvents: t.minEvents, minShare: t.minShare },
    reason,
  };
}

/**
 * The decision procedure. Pure: the same input always yields the same record,
 * which is what makes repeated checks idempotent and offline replay possible.
 * See docs/DETECTION.md for the rationale of every step.
 */
export function decide(input: DetectInput): DecisionRecord {
  const { cfg, mode, post, baselines } = input;
  const alpha = mode === 'MONITOR' ? cfg.stats.monitorAlpha : cfg.stats.alpha;

  const evaluations: Record<SignalName, SignalEvaluation> = {
    errorLogs: evaluateErrorLogs(post, baselines, cfg),
    http5xx: evaluateHttp5xx(post, baselines, cfg),
    latencyTail: evaluateLatency(post, baselines, cfg),
    crashes: evaluateCrashes(post, input.crashReference, cfg),
  };

  // Holm correction across the rate signals that can fire at all, i.e. those
  // with a p-value whose guards passed. A signal that failed a guard cannot
  // fire, so it does not need to be paid for in the correction.
  const tested = RATE_SIGNALS.filter(
    (s) => evaluations[s].comparison?.guardsPassed,
  );
  const adjusted = holmAdjust(
    tested.map((s) => evaluations[s].comparison!.pValue as number),
  );
  const adjustedBySignal = new Map<SignalName, number>();
  tested.forEach((s, i) => adjustedBySignal.set(s, adjusted[i]));

  const nfFiring = input.newFingerprint.status === 'FIRING';
  const results: SignalResult[] = [];
  const firing = new Set<SignalName>();
  /** Guards passed and adjusted p below nearMissAlpha: carried to the next window. */
  const candidates = new Set<SignalName>();
  const relaxedByNewFingerprint = new Set<SignalName>();

  for (const signal of ['errorLogs', 'http5xx', 'latencyTail', 'crashes'] as SignalName[]) {
    const ev = evaluations[signal];
    const cmp = ev.comparison;
    if (!cmp) {
      results.push({
        signal,
        status: 'INSUFFICIENT_DATA',
        reason: ev.unavailableReason ?? 'no usable data',
        pValue: null,
        adjustedPValue: null,
        alpha: null,
        ratio: null,
        guardsPassed: false,
        blockedBy: null,
        chosenBaseline: null,
        comparisons: ev.comparisons,
      });
      continue;
    }

    const p = cmp.pValue as number;
    const failed = cmp.guards.find((g) => !g.passed);
    let status: SignalStatus = 'OK';
    let usedAlpha = alpha;
    let adj: number | null = null;
    let isFiring = false;

    if (signal === 'crashes') {
      usedAlpha = cfg.stats.crashAlpha;
      isFiring = cmp.guardsPassed && p < cfg.stats.crashAlpha;
    } else {
      adj = adjustedBySignal.get(signal) ?? null;
      isFiring = adj !== null && adj < alpha;
      if (!isFiring && adj !== null && adj < cfg.stats.nearMissAlpha) {
        candidates.add(signal);
      }
      if (
        !isFiring &&
        nfFiring &&
        signal !== 'latencyTail' &&
        cmp.guardsPassed &&
        p < cfg.stats.newFingerprintAlpha
      ) {
        isFiring = true;
        usedAlpha = cfg.stats.newFingerprintAlpha;
        relaxedByNewFingerprint.add(signal);
      }
    }

    if (isFiring) {
      status = 'FIRING';
      firing.add(signal);
    } else if (p < cfg.stats.nearMissAlpha && (cmp.ratio ?? 0) > 1) {
      status = 'NEAR_MISS';
    }

    results.push({
      signal,
      status,
      reason: describeSignal(signal, cmp, status, failed?.name ?? null, adj, usedAlpha),
      pValue: p,
      adjustedPValue: adj,
      alpha: usedAlpha,
      ratio: cmp.ratio,
      guardsPassed: cmp.guardsPassed,
      blockedBy: failed?.name ?? (status === 'FIRING' ? null : 'significance'),
      chosenBaseline: cmp.baseline,
      comparisons: ev.comparisons,
    });
  }

  const byName = new Map(results.map((r) => [r.signal, r]));
  const impact = buildImpact(post, evaluations, firing);
  const severityDetail = assessSeverity(impact, cfg);
  const severity = severityDetail.severity;

  /* --------------------------------- decide -------------------------------- */
  const pendingBefore = new Set(input.previousPending);
  const confirmation: ConfirmationState = {
    required: false,
    pending: [],
    previousPending: [...input.previousPending],
    confirmedBy: 'NONE',
    note: '',
    pendingSinceMs: null,
  };

  let fired = false;
  let path: FirePath | null = null;
  const firingList = [...firing];

  if (firing.has('crashes')) {
    fired = true;
    path = 'CRASH_FAST_PATH';
    confirmation.note = 'crash fast path: no confirmation required';
  } else if (firingList.length) {
    const rateFiring = firingList.filter((s) => s !== 'crashes');
    const newFingerprintConfirms =
      nfFiring && rateFiring.some((s) => s === 'errorLogs' || s === 'http5xx');
    const multiSignal = rateFiring.length >= 2;
    const strong = rateFiring.some((s) => {
      const r = byName.get(s)!;
      const need =
        s === 'latencyTail' ? cfg.guards.latency.strongRatio : cfg.guards.strongRatio;
      return (
        (r.adjustedPValue ?? 1) < cfg.stats.strongAlpha &&
        (r.ratio ?? 0) >= need &&
        !relaxedByNewFingerprint.has(s)
      );
    });
    // A lone signal that is not strong fires at once only at HIGH or CRITICAL
    // severity. Below that it needs a second signal or a second window, the same
    // rule that already applied to LOW severity.
    const severeEnough =
      severity === IncidentSeverity.HIGH ||
      severity === IncidentSeverity.CRITICAL ||
      !cfg.confirmation.requireForLowSeverity;
    const critical = severity === IncidentSeverity.CRITICAL;
    const consecutiveWanted =
      mode === 'MONITOR' ? cfg.confirmation.monitorConsecutiveTicks > 1 : false;

    let candidatePath: FirePath | null = null;
    let confirmedBy: ConfirmationState['confirmedBy'] = 'NONE';
    if (newFingerprintConfirms) {
      candidatePath = 'NEW_FINGERPRINT';
      confirmedBy = 'NEW_FINGERPRINT';
    } else if (multiSignal) {
      candidatePath = 'MULTI_SIGNAL';
      confirmedBy = 'MULTI_SIGNAL';
    } else if (strong) {
      candidatePath = 'STRONG_SINGLE_SIGNAL';
    } else if (severeEnough) {
      candidatePath = 'IMPACT_SEVERITY';
    }

    const consecutive = firingList.some((s) => pendingBefore.has(s));
    const independent = monitorEvidenceIsIndependent(
      post,
      input.previousPendingSinceMs,
      cfg,
    );
    if (critical) {
      fired = true;
      path = candidatePath ?? 'IMPACT_SEVERITY';
      confirmation.note = 'CRITICAL impact: no confirmation required';
    } else if (consecutiveWanted) {
      // Monitor mode looks many times per day; every candidate must repeat in
      // evidence the first window did not contain.
      if (consecutive && independent) {
        fired = true;
        path = 'CONSECUTIVE_WINDOW';
        confirmation.confirmedBy = 'CONSECUTIVE_WINDOW';
        confirmation.note = `confirmed by an independent monitor window (${[...pendingBefore].join(', ')})`;
      } else {
        confirmation.required = true;
        confirmation.note = consecutive
          ? `waiting for evidence outside the first window (overlap above ${cfg.confirmation.monitorMaxOverlapFraction * 100}%)`
          : `monitor mode needs ${cfg.confirmation.monitorConsecutiveTicks} consecutive ticks`;
      }
    } else if (candidatePath) {
      fired = true;
      path = candidatePath;
      confirmation.confirmedBy = confirmedBy;
      confirmation.note = `fired via ${candidatePath}`;
    } else if (consecutive) {
      fired = true;
      path = 'CONSECUTIVE_WINDOW';
      confirmation.confirmedBy = 'CONSECUTIVE_WINDOW';
      confirmation.note = `low-severity signal confirmed by the previous window (${[...pendingBefore].join(', ')})`;
    } else {
      confirmation.required = true;
      confirmation.note =
        'low-severity single-signal candidate: waiting for a second signal or the next window';
    }
    if (!fired) {
      confirmation.pending = firingList;
    }
  } else {
    confirmation.note = 'no signal significant after correction and guards';
  }
  if (!fired) {
    // Weak first-window evidence is remembered so the next window can confirm it.
    confirmation.pending = [...new Set([...confirmation.pending, ...candidates])];
  }
  // Keep the window where the pending evidence first appeared, so independence
  // is measured from there and not from the latest tick.
  const carriedPending = confirmation.pending.some((s) => pendingBefore.has(s));
  confirmation.pendingSinceMs = confirmation.pending.length
    ? carriedPending && input.previousPendingSinceMs != null
      ? input.previousPendingSinceMs
      : post.endMs
    : null;

  const nearMisses: DecisionRecord['nearMisses'] = [];
  for (const r of results) {
    if (r.status === 'NEAR_MISS') {
      nearMisses.push({
        signal: r.signal,
        pValue: r.pValue,
        ratio: r.ratio,
        blockedBy: r.blockedBy,
        reason: r.reason,
      });
    } else if (r.status === 'FIRING' && !fired) {
      nearMisses.push({
        signal: r.signal,
        pValue: r.pValue,
        ratio: r.ratio,
        blockedBy: 'confirmation',
        reason: `${r.reason}; ${confirmation.note}`,
      });
    }
  }
  if (input.newFingerprint.status === 'NEAR_MISS' || (nfFiring && !fired)) {
    nearMisses.push({
      signal: 'newFingerprint',
      pValue: null,
      ratio: null,
      blockedBy: nfFiring ? 'confirmation' : 'minEvents/minShare',
      reason: input.newFingerprint.reason,
    });
  }

  return {
    fired,
    path,
    severity,
    reason: fired
      ? buildReason(results, input.newFingerprint, severityDetail.rule, path)
      : buildQuietReason(results, confirmation),
    signals: results,
    newFingerprint: input.newFingerprint,
    confirmation,
    severityDetail,
    nearMisses,
    correction: { method: 'holm', tests: tested.length, alpha },
  };
}

function buildImpact(
  post: WindowData,
  evaluations: Record<SignalName, SignalEvaluation>,
  firing: Set<SignalName>,
): ImpactMetrics {
  const http = evaluations.http5xx.comparison;
  const logs = evaluations.errorLogs.comparison;
  const lat = evaluations.latencyTail.comparison;
  const crash = evaluations.crashes.comparison;
  const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

  const affectedShare = http
    ? Math.max(
      0,
      (num(http.observed.postShare) ?? 0) - (num(http.observed.baselineShare) ?? 0),
    )
    : null;

  let errorsPerRequest: number | null = null;
  if (logs && logs.observed.exposureUnit === 'requests') {
    const postRate = num(logs.observed.postRate) ?? 0;
    const baseRate = num(logs.observed.baselineRate) ?? 0;
    errorsPerRequest = Math.max(0, postRate - baseRate);
  }

  // A latency regression only counts as impact once the signal is firing.
  const latencyRatio =
    lat && firing.has('latencyTail') ? lat.ratio : null;

  return {
    affectedShare,
    errorsPerRequest,
    durationMinutes: Math.max(0, (post.endMs - post.startMs) / 60000),
    crashCount: crash ? (num(crash.observed.postCrashes) ?? 0) : 0,
    latencyRatio,
  };
}

function describeSignal(
  signal: SignalName,
  cmp: SignalComparison,
  status: SignalStatus,
  blockedBy: string | null,
  adjusted: number | null,
  alpha: number,
): string {
  const o = cmp.observed;
  const s = cmp.statistic;
  const pText = (cmp.pValue as number).toExponential(2);
  const adjText = adjusted === null ? '' : `, adjusted p=${adjusted.toExponential(2)}`;
  let body: string;
  switch (signal) {
    case 'errorLogs':
      body = `error logs ${o.baselineCount} -> ${o.postCount} (rate ratio ${s.rateRatio}, 95% CI ${s.ci95Low}-${s.ci95High}, dispersion ${s.dispersion}), p=${pText}${adjText}`;
      break;
    case 'http5xx':
      body = `5xx share ${fmtShare(o.baselineShare)} -> ${fmtShare(o.postShare)} (rate ratio ${s.rateRatio}, dispersion ${s.dispersion}), p=${pText}${adjText}`;
      break;
    case 'latencyTail':
      body = `requests slower than ${o.thresholdSeconds}s: ${o.baselineTailCount} -> ${o.postTailCount} (rate ratio ${s.rateRatio}, dispersion ${s.dispersion}), p=${pText}${adjText}`;
      break;
    default:
      body =
        cmp.test === 'sustained-target-down-rule'
          ? `scrape target down ${o.targetDownSeconds}s after the grace period (rule: at least ${cmp.guards[0]?.threshold}s)`
          : `crashes ${o.postCrashes} vs ${o.expectedPostCrashes} expected, p=${pText}`;
  }
  if (status === 'FIRING') return `${body} < alpha ${alpha}`;
  if (status === 'NEAR_MISS') return `${body}; blocked by ${blockedBy ?? 'significance'}`;
  return `${body}; within normal variation`;
}

function fmtShare(v: unknown): string {
  return typeof v === 'number' ? `${(v * 100).toFixed(2)}%` : 'n/a';
}

function buildReason(
  results: SignalResult[],
  nf: NewFingerprintEvidence,
  severityRule: string,
  path: FirePath | null,
): string {
  const parts = results.filter((r) => r.status === 'FIRING').map((r) => r.reason);
  if (nf.status === 'FIRING') parts.push(`new fingerprints: ${nf.reason}`);
  return `${parts.join('; ')} [${path}; ${severityRule}]`;
}

function buildQuietReason(
  results: SignalResult[],
  confirmation: ConfirmationState,
): string {
  const notable = results.filter(
    (r) => r.status === 'NEAR_MISS' || r.status === 'FIRING',
  );
  if (notable.length) {
    return `No incident: ${confirmation.note}. ${notable.map((r) => r.reason).join('; ')}`;
  }
  const insufficient = results.filter((r) => r.status === 'INSUFFICIENT_DATA');
  const unavailable = insufficient.length
    ? ` (no data: ${insufficient.map((r) => r.signal).join(', ')})`
    : '';
  return `No incident: all signals within normal variation${unavailable}`;
}
