import { IncidentSeverity } from '../enums/incident-severity.enum';
import { analyzeOnset, computeCauseHints, spearman } from './cause-hints';
import { assessNewFingerprints, decide, DetectInput } from './decision-engine';
import {
  DEFAULT_DETECTOR_CONFIG,
  DetectorConfig,
  resolveDetectorConfig,
  validateDetectorConfig,
} from './detector-config';
import {
  DetectionMode,
  NewFingerprintEvidence,
  WindowData,
} from './detection.types';
import { assessSeverity } from './severity';
import { createRng } from './stats/random';
import { group, makeWindow, WindowSpec } from './test-utils';

const cfg: DetectorConfig = resolveDetectorConfig();
const NO_FP: NewFingerprintEvidence = assessNewFingerprints([], cfg);
const CRASH_REF = { count: 0, seconds: 6 * 3600 };

const run = (
  post: WindowData,
  baselines: WindowData[],
  extra: Partial<DetectInput> = {},
) =>
  decide({
    cfg,
    mode: 'RELEASE_FAST',
    post,
    baselines,
    crashReference: CRASH_REF,
    newFingerprint: NO_FP,
    previousPending: [],
    ...extra,
  });

const pair = (
  seed: number,
  baseSpec: WindowSpec,
  postSpec: WindowSpec,
): { post: WindowData; base: WindowData } => {
  const rng = createRng(seed);
  return {
    base: makeWindow({ label: 'pre-deploy', ...baseSpec }, rng),
    post: makeWindow({ label: 'post-deploy', startMs: 180_000, ...postSpec }, rng),
  };
};

describe('quiet windows', () => {
  it('raises no alert when both windows are quiet', () => {
    const { post, base } = pair(1, {}, {});
    const d = run(post, [base]);
    expect(d.fired).toBe(false);
    expect(d.path).toBeNull();
    expect(d.signals.every((s) => s.status !== 'FIRING')).toBe(true);
    expect(d.reason).toMatch(/^No incident/);
  });

  it('raises no alert when there are no errors at all', () => {
    const { post, base } = pair(2, { errorLogRate: 0, share5xx: 0 }, { errorLogRate: 0, share5xx: 0 });
    const d = run(post, [base]);
    expect(d.fired).toBe(false);
    expect(d.nearMisses).toEqual([]);
  });

  it('is quiet on both the fast and the slow window of the same release', () => {
    const fast = pair(3, { seconds: 180 }, { seconds: 180 });
    const slow = pair(4, { seconds: 900 }, { seconds: 900 });
    const d1 = run(fast.post, [fast.base], { mode: 'RELEASE_FAST' });
    const d2 = run(slow.post, [slow.base], {
      mode: 'RELEASE_SLOW',
      previousPending: d1.confirmation.pending,
    });
    expect(d1.fired || d2.fired).toBe(false);
  });

  it('does not fire on 0 crashes, even with no baseline crash history', () => {
    const { post, base } = pair(5, {}, { crashes: 0 });
    const d = run(post, [base]);
    expect(d.signals.find((s) => s.signal === 'crashes')?.status).toBe('OK');
  });
});

describe('crash fast path', () => {
  it('fires on the first check from crashes alone', () => {
    const { post, base } = pair(6, {}, { crashes: 3 });
    const d = run(post, [base]);
    expect(d.fired).toBe(true);
    expect(d.path).toBe('CRASH_FAST_PATH');
    expect(d.severity).toBe(IncidentSeverity.CRITICAL);
    expect(d.confirmation.required).toBe(false);
    const crash = d.signals.find((s) => s.signal === 'crashes')!;
    expect(crash.status).toBe('FIRING');
    expect(crash.pValue).toBeLessThan(cfg.stats.crashAlpha);
  });

  it('two crashes is HIGH, and needs no traffic or rate evidence', () => {
    const { post, base } = pair(7, { rps: 0.2 }, { rps: 0.2, crashes: 2 });
    const d = run(post, [base]);
    expect(d.fired).toBe(true);
    expect(d.path).toBe('CRASH_FAST_PATH');
    expect(d.severity).toBe(IncidentSeverity.HIGH);
  });

  it('one crash is a recorded near miss, not an alert', () => {
    const { post, base } = pair(8, {}, { crashes: 1 });
    const d = run(post, [base]);
    expect(d.fired).toBe(false);
    const crash = d.signals.find((s) => s.signal === 'crashes')!;
    expect(crash.status).toBe('NEAR_MISS');
    expect(crash.blockedBy).toBe('minCrashes');
    expect(d.nearMisses.some((n) => n.signal === 'crashes')).toBe(true);
  });

  it('a service that already crash-loops before the deploy is not a new crash', () => {
    const { post, base } = pair(9, {}, { crashes: 2 });
    const d = run(post, [base], { crashReference: { count: 60, seconds: 6 * 3600 } });
    expect(d.fired).toBe(false);
  });

  it('unavailable crash metrics do not break the other signals', () => {
    const { post, base } = pair(10, {}, { crashes: null });
    const d = run(post, [base]);
    expect(d.signals.find((s) => s.signal === 'crashes')?.status).toBe('INSUFFICIENT_DATA');
  });
});

describe('guards', () => {
  it('low traffic blocks the 5xx signal even when every request fails', () => {
    const { post, base } = pair(11, { rps: 0.05, share5xx: 0 }, { rps: 0.05, share5xx: 1, errorLogRate: 0 });
    const d = run(post, [base]);
    const http = d.signals.find((s) => s.signal === 'http5xx')!;
    expect(http.guardsPassed).toBe(false);
    expect(http.blockedBy).toBe('minTraffic');
    expect(d.fired).toBe(false);
  });

  it('minimum absolute increase blocks a statistically odd but tiny change', () => {
    // 0 -> 3 events over comparable exposure
    const base = makeWindow({ rps: 20, errorLogRate: 0, share5xx: 0 }, createRng(1));
    const post = makeWindow({ rps: 20, errorLogRate: 0, share5xx: 0 }, createRng(2));
    post.errorLogs = [0, 0, 1, 1, 0, 1];
    const d = run(post, [base]);
    const logs = d.signals.find((s) => s.signal === 'errorLogs')!;
    expect(logs.guardsPassed).toBe(false);
    expect(logs.blockedBy).toBe('minAbsoluteIncrease');
    expect(d.fired).toBe(false);
  });

  it('minimum relative increase blocks a significant but small shift', () => {
    const base = makeWindow({ rps: 200, seconds: 900, errorLogRate: 0.01 }, createRng(3));
    const post = makeWindow({ rps: 200, seconds: 900, errorLogRate: 0.016 }, createRng(4));
    const d = run(post, [base]);
    const logs = d.signals.find((s) => s.signal === 'errorLogs')!;
    expect(logs.pValue).toBeLessThan(0.01);
    expect(logs.blockedBy).toBe('minRelativeIncrease');
    expect(d.fired).toBe(false);
  });

  it('records the guard values and thresholds for every comparison', () => {
    const { post, base } = pair(12, {}, {});
    const d = run(post, [base]);
    const logs = d.signals.find((s) => s.signal === 'errorLogs')!;
    const guards = logs.comparisons[0].guards;
    expect(guards.map((g) => g.name)).toEqual([
      'minTraffic',
      'minAbsoluteIncrease',
      'minRelativeIncrease',
    ]);
    expect(guards.every((g) => g.threshold !== undefined && g.value !== undefined)).toBe(true);
  });
});

describe('error-rate and latency detection', () => {
  it('detects a 5xx rate jump and rates it by impact', () => {
    const { post, base } = pair(20, { rps: 40, share5xx: 0.002 }, { rps: 40, share5xx: 0.12, errorLogRate: 0.12 });
    const d = run(post, [base]);
    expect(d.fired).toBe(true);
    expect(['STRONG_SINGLE_SIGNAL', 'MULTI_SIGNAL', 'IMPACT_SEVERITY']).toContain(d.path);
    expect(d.severity).toBe(IncidentSeverity.HIGH);
    const http = d.signals.find((s) => s.signal === 'http5xx')!;
    expect(http.status).toBe('FIRING');
    expect(http.adjustedPValue).toBeLessThan(cfg.stats.strongAlpha);
    expect(d.reason).toContain('5xx share');
  });

  it('detects a latency-tail rate increase with no errors', () => {
    const { post, base } = pair(
      21,
      { seconds: 900, latencyMedian: 0.005, latencySigma: 0 },
      { seconds: 900, latencyMedian: 0.25, latencySigma: 0 },
    );
    const d = run(post, [base], { mode: 'RELEASE_SLOW' });
    expect(d.fired).toBe(true);
    const lat = d.signals.find((s) => s.signal === 'latencyTail')!;
    expect(lat.status).toBe('FIRING');
    expect(lat.ratio).toBeGreaterThan(2.5);
    expect(d.severity).toBe(IncidentSeverity.HIGH);
  });

  it('detects a 5ms-to-2s jump at default alpha and production query step', () => {
    expect(cfg.windows.fastMinutes).toBe(3);
    expect(cfg.windows.stepSeconds).toBe(30);
    const { post, base } = pair(
      211,
      { seconds: 180, stepSeconds: cfg.windows.stepSeconds, latencyMedian: 0.005, latencySigma: 0 },
      { seconds: 180, stepSeconds: cfg.windows.stepSeconds, latencyMedian: 2, latencySigma: 0 },
    );
    const d = run(post, [base], { mode: 'RELEASE_FAST' });
    const latency = d.signals.find((s) => s.signal === 'latencyTail')!;
    expect(d.fired).toBe(true);
    expect(latency.status).toBe('FIRING');
    expect(latency.comparisons[0].observed.thresholdSeconds).toBe(0.005);
    expect(latency.comparisons[0].statistic.pValue).toBeLessThan(cfg.stats.alpha);
  });

  it('does not fire when the latency histogram profile is flat', () => {
    const { post, base } = pair(
      22,
      { seconds: 180, latencyMedian: 0.05, latencySigma: 0 },
      { seconds: 180, latencyMedian: 0.05, latencySigma: 0 },
    );
    const d = run(post, [base], { mode: 'RELEASE_FAST' });
    const latency = d.signals.find((s) => s.signal === 'latencyTail')!;
    expect(d.fired).toBe(false);
    expect(latency.status).not.toBe('FIRING');
    expect(latency.comparisons[0].guardsPassed).toBe(false);
  });

  it('blocks latency-tail increases when post traffic is below the minimum', () => {
    const { post, base } = pair(
      23,
      { seconds: 180, rps: 0.05, latencyMedian: 0.005, latencySigma: 0 },
      { seconds: 180, rps: 0.05, latencyMedian: 2, latencySigma: 0 },
    );
    const d = run(post, [base], { mode: 'RELEASE_SLOW' });
    expect(d.fired).toBe(false);
    expect(d.signals.find((s) => s.signal === 'latencyTail')?.blockedBy).toBe('minTraffic');
  });
});

describe('confirmation rules', () => {
  const weak = () =>
    pair(30, { rps: 30, share5xx: 0.004, errorLogRate: 0.004, seconds: 900 }, { rps: 30, share5xx: 0.0125, errorLogRate: 0.0125, seconds: 900 });

  it('two significant signals confirm each other', () => {
    const p = pair(
      31,
      { rps: 30, seconds: 900, latencyMedian: 0.05, share5xx: 0.002, errorLogRate: 0.002 },
      { rps: 30, seconds: 900, latencyMedian: 0.09, share5xx: 0.008, errorLogRate: 0.008 },
    );
    const d = run(p.post, [p.base], { mode: 'RELEASE_SLOW' });
    const firing = d.signals.filter((s) => s.status === 'FIRING').map((s) => s.signal);
    expect(firing.length).toBeGreaterThanOrEqual(2);
    expect(d.fired).toBe(true);
  });

  /** Deterministic windows: 5xx share rises from 0.39% to 0.97% (ratio 2.5, +0.58 pp). */
  const weakWindows = () => {
    const mk = (label: string, startMs: number, errors: number[]): WindowData => ({
      label,
      startMs,
      endMs: startMs + 180_000,
      stepSeconds: 30,
      errorLogs: [0, 0, 0, 0, 0, 0],
      requests: [600, 600, 600, 600, 600, 600],
      errors5xx: errors,
      latencyBuckets: null,
      crashes: 0,
      crashSeconds: 150,
    });
    return {
      base: mk('pre-deploy', 0, [2, 2, 3, 2, 3, 2]),
      post: mk('post-deploy', 180_000, [5, 6, 5, 7, 6, 6]),
    };
  };

  it('a single weak LOW-severity signal waits for the next window and is then confirmed', () => {
    const { post, base } = weakWindows();
    const first = run(post, [base], { mode: 'RELEASE_FAST' });
    const http = first.signals.find((s) => s.signal === 'http5xx')!;
    expect(http.status).toBe('FIRING');
    expect(first.severity).toBe(IncidentSeverity.LOW);
    expect(first.fired).toBe(false);
    expect(first.confirmation.required).toBe(true);
    expect(first.confirmation.pending).toEqual(['http5xx']);
    expect(first.nearMisses.some((n) => n.blockedBy === 'confirmation')).toBe(true);

    const second = run(post, [base], {
      mode: 'RELEASE_SLOW',
      previousPending: first.confirmation.pending,
    });
    expect(second.fired).toBe(true);
    expect(second.path).toBe('CONSECUTIVE_WINDOW');
    expect(second.confirmation.confirmedBy).toBe('CONSECUTIVE_WINDOW');
  });

  it('the same weak signal does not fire when the previous window was quiet', () => {
    const { post, base } = weakWindows();
    const d = run(post, [base], { mode: 'RELEASE_SLOW', previousPending: [] });
    expect(d.fired).toBe(false);
  });
  it('monitor mode needs two consecutive ticks for non-critical findings', () => {
    const { post, base } = pair(
      32,
      { rps: 60, seconds: 900, share5xx: 0.002, errorLogRate: 0.002 },
      { rps: 60, seconds: 900, share5xx: 0.03, errorLogRate: 0.03 },
    );
    const tick1 = run(post, [base], { mode: 'MONITOR' });
    expect(tick1.fired).toBe(false);
    expect(tick1.confirmation.required).toBe(true);
    expect(tick1.confirmation.pending.length).toBeGreaterThan(0);
    // A second tick over the same data overlaps the first window completely, so
    // it is not independent evidence and must not confirm the candidate.
    const overlapping = run(post, [base], {
      mode: 'MONITOR',
      previousPending: tick1.confirmation.pending,
      previousPendingSinceMs: post.endMs,
    });
    expect(overlapping.fired).toBe(false);
    expect(overlapping.confirmation.pendingSinceMs).toBe(post.endMs);
    // The same evidence in a window that starts where the first one ended is
    // independent, and confirms.
    const length = post.endMs - post.startMs;
    const later = { ...post, startMs: post.endMs, endMs: post.endMs + length };
    const tick2 = run(later, [base], {
      mode: 'MONITOR',
      previousPending: tick1.confirmation.pending,
      previousPendingSinceMs: post.endMs,
    });
    expect(tick2.fired).toBe(true);
    expect(tick2.path).toBe('CONSECUTIVE_WINDOW');
  });

  it('a lone borderline MEDIUM signal waits for a second window; HIGH and strong signals still fire', () => {
    // MEDIUM severity, 5xx ratio 2.4 (below the strong cutoff of 3): the old rule fired at once.
    const medium = pair(77, { rps: 40, seconds: 900, share5xx: 0.02, errorLogRate: 0.002 },
      { rps: 40, seconds: 900, share5xx: 0.05, errorLogRate: 0.002 });
    const first = run(medium.post, [medium.base], { mode: 'RELEASE_FAST' });
    expect(first.severity).toBe(IncidentSeverity.MEDIUM);
    expect(first.signals.find((s) => s.signal === 'http5xx')?.status).toBe('FIRING');
    expect(first.fired).toBe(false);
    expect(first.confirmation.required).toBe(true);
    const second = run(medium.post, [medium.base], {
      mode: 'RELEASE_FAST',
      previousPending: first.confirmation.pending,
    });
    expect(second.fired).toBe(true);
    expect(second.path).toBe('CONSECUTIVE_WINDOW');

    // HIGH severity, same kind of signal: still fires at once.
    const high = pair(77, { rps: 40, seconds: 900, share5xx: 0.05, errorLogRate: 0.002 },
      { rps: 40, seconds: 900, share5xx: 0.12, errorLogRate: 0.002 });
    const dh = run(high.post, [high.base], { mode: 'RELEASE_FAST' });
    expect(dh.severity).toBe(IncidentSeverity.HIGH);
    expect(dh.fired).toBe(true);
    expect(dh.path).toBe('IMPACT_SEVERITY');

    // A strong effect (ratio about 6, LOW severity) fires at once on its own.
    const strong = pair(77, { rps: 40, seconds: 900, share5xx: 0.002, errorLogRate: 0.002 },
      { rps: 40, seconds: 900, share5xx: 0.012, errorLogRate: 0.002 });
    const ds = run(strong.post, [strong.base], { mode: 'RELEASE_FAST' });
    expect(ds.fired).toBe(true);
    expect(ds.path).toBe('STRONG_SINGLE_SIGNAL');
  });
  it('monitor mode still fires immediately on crashes and CRITICAL impact', () => {
    const crash = pair(33, {}, { crashes: 3 });
    expect(run(crash.post, [crash.base], { mode: 'MONITOR' }).fired).toBe(true);
    const critical = pair(34, { rps: 40 }, { rps: 40, share5xx: 0.5, errorLogRate: 0.5 });
    const d = run(critical.post, [critical.base], { mode: 'MONITOR' });
    expect(d.fired).toBe(true);
    expect(d.severity).toBe(IncidentSeverity.CRITICAL);
  });

  it('monitor mode uses the stricter significance level', () => {
    const { post, base } = pair(35, {}, {});
    const d = run(post, [base], { mode: 'MONITOR' });
    expect(d.correction.alpha).toBe(cfg.stats.monitorAlpha);
    expect(run(post, [base], { mode: 'RELEASE_FAST' as DetectionMode }).correction.alpha).toBe(cfg.stats.alpha);
  });
});

describe('new fingerprint evidence', () => {
  it('weighs heavily: few errors that are all new fire, the same count of known errors does not', () => {
    const base = makeWindow({ rps: 10, errorLogRate: 0, share5xx: 0 }, createRng(40));
    const post = makeWindow({ rps: 10, errorLogRate: 0, share5xx: 0 }, createRng(41));
    post.errorLogs = [0, 1, 2, 2, 2, 1]; // 8 events
    const fresh = assessNewFingerprints([group('aaaa', 8, true)], cfg);
    const known = assessNewFingerprints([group('aaaa', 8, false)], cfg);
    expect(fresh.status).toBe('FIRING');
    expect(known.status).toBe('OK');

    const withNew = run(post, [base], { newFingerprint: fresh });
    const withKnown = run(post, [base], { newFingerprint: known });
    expect(withNew.fired).toBe(true);
    expect(withNew.path).toBe('NEW_FINGERPRINT');
    expect(withKnown.fired).toBe(false);
  });

  it('is reported with counts, share and the offending fingerprints', () => {
    const e = assessNewFingerprints(
      [group('aaaa', 8, true, 'Cannot read x'), group('bbbb', 40, false)],
      cfg,
    );
    expect(e.newEvents).toBe(8);
    expect(e.totalEvents).toBe(48);
    expect(e.share).toBeCloseTo(8 / 48, 10);
    expect(e.newFingerprints[0]).toMatchObject({ fingerprint: 'aaaa', count: 8 });
    expect(e.thresholds).toEqual({ minEvents: 5, minShare: 0.2 });
    // 17% share is under minShare: recorded as a near miss
    expect(e.status).toBe('NEAR_MISS');
  });

  it('new fingerprints alone cannot fire without a significant rate signal', () => {
    const { post, base } = pair(42, {}, {});
    const d = run(post, [base], { newFingerprint: assessNewFingerprints([group('x', 6, true)], cfg) });
    expect(d.fired).toBe(false);
    expect(d.nearMisses.some((n) => n.signal === 'newFingerprint')).toBe(true);
  });
});

describe('seasonal baselines', () => {
  it('uses the most conservative baseline', () => {
    // pre-deploy is quiet, but the same time yesterday was just as noisy as now
    const rng = createRng(50);
    const pre = makeWindow({ label: 'pre-deploy', rps: 40, errorLogRate: 0.001, share5xx: 0.001 }, rng);
    const post = makeWindow({ label: 'post-deploy', rps: 40, errorLogRate: 0.02, share5xx: 0.02 }, rng);
    const yesterday = makeWindow({ label: 'seasonal-24h', rps: 40, errorLogRate: 0.02, share5xx: 0.02 }, rng);

    expect(run(post, [pre]).fired).toBe(true);
    const both = run(post, [pre, yesterday]);
    expect(both.fired).toBe(false);
    expect(both.signals.find((s) => s.signal === 'http5xx')?.chosenBaseline).toBe('seasonal-24h');
    expect(both.signals.find((s) => s.signal === 'http5xx')?.comparisons).toHaveLength(2);
  });

  it('ignores a seasonal baseline that has no data', () => {
    const rng = createRng(51);
    const pre = makeWindow({ label: 'pre-deploy', rps: 40, share5xx: 0.001 }, rng);
    const post = makeWindow({ label: 'post-deploy', rps: 40, share5xx: 0.15, errorLogRate: 0.15 }, rng);
    const empty = makeWindow({ label: 'seasonal-24h', rps: 0, errorLogRate: 0, share5xx: 0 }, rng);
    const d = run(post, [pre, empty]);
    expect(d.fired).toBe(true);
    expect(d.signals.find((s) => s.signal === 'http5xx')?.chosenBaseline).toBe('pre-deploy');
  });
});

describe('missing telemetry', () => {
  it('without Prometheus the error log signal still works and others report INSUFFICIENT_DATA', () => {
    const rng = createRng(60);
    const base = makeWindow({ noHttpMetrics: true, noLatency: true, errorLogRate: 0, rps: 20 }, rng);
    const post = makeWindow({ noHttpMetrics: true, noLatency: true, errorLogRate: 0, rps: 20 }, rng);
    post.errorLogs = [10, 12, 9, 11, 14, 13];
    const d = run(post, [base], { newFingerprint: assessNewFingerprints([group('a', 69, true)], cfg) });
    expect(d.signals.find((s) => s.signal === 'http5xx')?.status).toBe('INSUFFICIENT_DATA');
    expect(d.signals.find((s) => s.signal === 'latencyTail')?.status).toBe('INSUFFICIENT_DATA');
    expect(d.signals.find((s) => s.signal === 'errorLogs')?.comparisons[0].observed.exposureUnit).toBe('seconds');
    expect(d.fired).toBe(true);
  });
});

describe('explainability and idempotency', () => {
  it('stores statistics, thresholds, windows and the chosen baseline for each signal', () => {
    const { post, base } = pair(70, { rps: 40 }, { rps: 40, share5xx: 0.1, errorLogRate: 0.1 });
    const d = run(post, [base]);
    const logs = d.signals.find((s) => s.signal === 'errorLogs')!;
    const cmp = logs.comparisons[0];
    expect(cmp.test).toBe('quasi-poisson-conditional-binomial');
    expect(cmp.statistic).toEqual(
      expect.objectContaining({
        pValue: expect.any(Number),
        rateRatio: expect.any(Number),
        ci95Low: expect.any(Number),
        ci95High: expect.any(Number),
        dispersion: expect.any(Number),
        dispersionEstimated: expect.any(Boolean),
      }),
    );
    expect(cmp.observed).toEqual(
      expect.objectContaining({ baselineCount: expect.any(Number), postCount: expect.any(Number), exposureUnit: 'requests' }),
    );
    expect(d.correction).toEqual({ method: 'holm', tests: expect.any(Number), alpha: cfg.stats.alpha });
    expect(d.severityDetail.rule).toMatch(/^(LOW|MEDIUM|HIGH|CRITICAL):/);
    expect(JSON.parse(JSON.stringify(d))).toEqual(d);
  });

  it('is deterministic: repeating a check on the same data gives the same record', () => {
    const { post, base } = pair(71, { rps: 40 }, { rps: 40, share5xx: 0.05, errorLogRate: 0.05 });
    const a = run(post, [base]);
    const b = run(post, [base]);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('keeps near misses that stayed under the threshold for tuning', () => {
    const base = makeWindow({ rps: 20, errorLogRate: 0 }, createRng(72));
    const post = makeWindow({ rps: 20, errorLogRate: 0 }, createRng(73));
    base.errorLogs = [0, 0, 0, 0, 0, 0];
    post.errorLogs = [1, 1, 1, 1, 1, 1]; // 6 events: guards pass, p just above alpha
    const d = run(post, [base]);
    expect(d.fired).toBe(false);
    const nm = d.nearMisses.find((n) => n.signal === 'errorLogs');
    expect(nm).toBeDefined();
    expect(nm?.pValue).toBeLessThan(0.1);
    expect(nm?.pValue).toBeGreaterThan(0.01);
    expect(nm?.blockedBy).toBe('significance');
    expect(d.signals.find((s) => s.signal === 'errorLogs')?.status).toBe('NEAR_MISS');
  });
});
describe('severity thresholds', () => {
  const impact = (over: Partial<Parameters<typeof assessSeverity>[0]> = {}) =>
    assessSeverity(
      {
        affectedShare: 0,
        errorsPerRequest: 0,
        durationMinutes: 3,
        crashCount: 0,
        latencyRatio: null,
        ...over,
      },
      cfg,
    );

  it.each([
    [{ crashCount: 3 }, IncidentSeverity.CRITICAL],
    [{ affectedShare: 0.25 }, IncidentSeverity.CRITICAL],
    [{ affectedShare: 0.1, durationMinutes: 10 }, IncidentSeverity.CRITICAL],
    [{ crashCount: 2 }, IncidentSeverity.HIGH],
    [{ affectedShare: 0.1 }, IncidentSeverity.HIGH],
    [{ affectedShare: 0.05, durationMinutes: 10 }, IncidentSeverity.HIGH],
    [{ latencyRatio: 4 }, IncidentSeverity.HIGH],
    [{ crashCount: 1 }, IncidentSeverity.MEDIUM],
    [{ affectedShare: 0.02 }, IncidentSeverity.MEDIUM],
    [{ latencyRatio: 2 }, IncidentSeverity.MEDIUM],
    [{ errorsPerRequest: 0.05 }, IncidentSeverity.MEDIUM],
    [{ affectedShare: 0.0199, latencyRatio: 1.9, errorsPerRequest: 0.049 }, IncidentSeverity.LOW],
    [{ affectedShare: 0.05, durationMinutes: 9 }, IncidentSeverity.MEDIUM],
  ])('%j -> %s', (over, expected) => {
    expect(impact(over).severity).toBe(expected);
  });

  it('explains the rule and flags duration-based bumps', () => {
    const a = impact({ affectedShare: 0.05, durationMinutes: 12 });
    expect(a.rule).toContain('HIGH');
    expect(a.sustainedBump).toBe(true);
    expect(impact({ crashCount: 3 }).sustainedBump).toBe(false);
  });
});

describe('cause hints', () => {
  const base = (rng = createRng(80)) => makeWindow({ label: 'pre-deploy', rps: 20, errorLogRate: 0.002 }, rng);

  const hints = (over: Partial<Parameters<typeof computeCauseHints>[0]>) => {
    const rng = createRng(81);
    const pre = base(rng);
    const post = makeWindow({ label: 'post-deploy', rps: 20, errorLogRate: 0.002, seconds: 180 }, rng);
    return computeCauseHints({
      cfg,
      post,
      baseline: pre,
      postStartOffsetSeconds: 0,
      releaseCorrelation: { kind: 'RELEASE', releaseId: 'r', minutesSinceDeploy: 3 },
      newFingerprint: NO_FP,
      oom: null,
      dependency: null,
      resource: null,
      errorsByVersion: null,
      currentVersionHints: [],
      errorsByRoute: null,
      postErrorEvents: 30,
      ...over,
    });
  };

  it('code-change pattern: starts at deploy, new fingerprint, one endpoint', () => {
    const rng = createRng(82);
    const pre = base(rng);
    const post = makeWindow({ label: 'post-deploy', rps: 20, errorLogRate: 0.2, seconds: 180 }, rng);
    const nf = assessNewFingerprints([group('a', 40, true)], cfg);
    const h = computeCauseHints({
      cfg,
      post,
      baseline: pre,
      postStartOffsetSeconds: 0,
      releaseCorrelation: { kind: 'RELEASE', releaseId: 'r', minutesSinceDeploy: 3 },
      newFingerprint: nf,
      oom: { post: 0, baseline: 0 },
      dependency: { post: 1, baseline: 1 },
      resource: { post: 0, baseline: 0 },
      errorsByVersion: { 'abc1234': 40 },
      currentVersionHints: ['abc1234'],
      errorsByRoute: { post: { '/orders/:id': 38, '/users': 2 }, baseline: { '/orders/:id': 0, '/users': 1 } },
      postErrorEvents: 40,
    });
    expect(h.verdict).toBe('LIKELY_CODE_CHANGE');
    expect(h.features.onsetAtDeploy.direction).toBe('CODE');
    expect(h.features.newFingerprint.direction).toBe('CODE');
    expect(h.features.endpointConcentration.direction).toBe('CODE');
    expect(h.features.endpointConcentration.detail.topRoute).toBe('/orders/:id');
    expect(h.codeScore).toBeGreaterThanOrEqual(0.4);
    expect(h.evidenceFor.length).toBeGreaterThanOrEqual(3);
  });

  it('classifies a configuration-only release as not a code change', () => {
    const h = hints({ releaseChangedFiles: ['.env', 'package.json', 'Dockerfile'] });
    expect(h.features.noApplicationSourceChanges).toMatchObject({
      direction: 'NOT_CODE',
      weight: -0.8,
      detail: { changedFiles: 3, sourceFiles: 0 },
    });
    expect(h.verdict).toBe('LIKELY_NOT_CODE');
  });

  it('classifies a release with no new commits as not a code change', () => {
    const h = hints({ releaseChangedFiles: [] });
    expect(h.features.noApplicationSourceChanges).toMatchObject({
      direction: 'NOT_CODE',
      weight: -0.8,
      detail: { changedFiles: 0, sourceFiles: 0 },
    });
    expect(h.verdict).toBe('LIKELY_NOT_CODE');
  });

  it('not-code pattern: gradual ramp, dependency timeouts, resource errors, OOM, spread over versions', () => {
    const rng = createRng(83);
    const pre = base(rng);
    const post = makeWindow(
      {
        label: 'post-deploy',
        rps: 20,
        errorLogRate: 0.03,
        seconds: 600,
        shape: (i, n) => (i + 1) / n,
      },
      rng,
    );
    const nf = assessNewFingerprints([group('a', 40, false)], cfg);
    const h = computeCauseHints({
      cfg,
      post,
      baseline: pre,
      postStartOffsetSeconds: 0,
      releaseCorrelation: { kind: 'RELEASE', releaseId: 'r', minutesSinceDeploy: 10 },
      newFingerprint: nf,
      oom: { post: 2, baseline: 0 },
      dependency: { post: 30, baseline: 2 },
      resource: { post: 12, baseline: 0 },
      errorsByVersion: { 'v1.0.0': 22, 'abc1234': 18 },
      currentVersionHints: ['abc1234'],
      errorsByRoute: {
        post: { '/a': 10, '/b': 9, '/c': 8, '/d': 9 },
        baseline: {},
      },
      postErrorEvents: 40,
    });
    expect(h.verdict).toBe('LIKELY_NOT_CODE');
    expect(h.features.gradualOnset.direction).toBe('NOT_CODE');
    expect(h.features.dependencyTimeouts.direction).toBe('NOT_CODE');
    expect(h.features.hostResourceErrors.direction).toBe('NOT_CODE');
    expect(h.features.oomKills.direction).toBe('NOT_CODE');
    expect(h.features.crossVersionSpread.direction).toBe('NOT_CODE');
    expect(h.features.newFingerprint.direction).toBe('NOT_CODE');
    expect(h.features.endpointConcentration.direction).toBe('NOT_CODE');
    expect(h.codeScore).toBeLessThan(-0.25);
    expect(h.evidenceAgainst.length).toBeGreaterThanOrEqual(4);
  });

  it('marks onset as late when errors start long after the deploy', () => {
    const rng = createRng(84);
    const pre = base(rng);
    const post = makeWindow(
      { label: 'post-deploy', rps: 20, errorLogRate: 0.2, seconds: 900, shape: (i) => (i >= 12 ? 1 : 0) },
      rng,
    );
    const h = computeCauseHints({
      cfg, post, baseline: pre, postStartOffsetSeconds: 0,
      releaseCorrelation: { kind: 'RELEASE', releaseId: 'r', minutesSinceDeploy: 15 },
      newFingerprint: NO_FP, oom: null, dependency: null, resource: null,
      errorsByVersion: null, currentVersionHints: [], errorsByRoute: null, postErrorEvents: 30,
    });
    expect(h.features.onsetAtDeploy.direction).toBe('NOT_CODE');
    expect(h.features.onsetAtDeploy.detail.onsetSecondsAfterDeploy).toBe(360);
  });

  it('stays unknown without data and without a release anchor', () => {
    const h = hints({ releaseCorrelation: { kind: 'NONE', lastReleaseId: null, minutesSinceDeploy: null }, postStartOffsetSeconds: null });
    expect(h.features.onsetAtDeploy.direction).toBe('UNKNOWN');
    expect(h.features.crossVersionSpread.direction).toBe('UNKNOWN');
    expect(h.features.dependencyTimeouts.direction).toBe('UNKNOWN');
    expect(h.verdict).toBe('UNCERTAIN');
    expect(Object.keys(h.features).sort()).toEqual([
      'crossVersionSpread', 'dependencyTimeouts', 'endpointConcentration', 'gradualOnset',
      'hostResourceErrors', 'newFingerprint', 'noApplicationSourceChanges',
      'onsetAtDeploy', 'oomKills',
    ]);
  });

  it('onset and ramp helpers', () => {
    expect(spearman([1, 2, 3, 4, 5, 6])).toBeCloseTo(1, 10);
    expect(spearman([6, 5, 4, 3, 2, 1])).toBeCloseTo(-1, 10);
    expect(spearman([5, 5, 5, 5])).toBe(0);
    const step = analyzeOnset([0, 1, 0, 1, 0, 0], [0, 12, 11, 13, 12, 12], 30)!;
    expect(step.seconds).toBe(30);
    expect(step.rampCorrelation).toBeLessThan(0.7);
    const ramp = analyzeOnset([0, 1, 0, 1, 0, 0], [0, 1, 3, 6, 9, 14], 30)!;
    expect(ramp.rampCorrelation).toBeGreaterThan(0.9);
    expect(analyzeOnset([1, 1], [0, 0, 1], 30)!.seconds).toBeNull();
    expect(analyzeOnset([0], [1], 30)).toBeNull();
  });
});

describe('detector configuration', () => {
  it('merges overrides deeply and leaves defaults untouched', () => {
    const c = resolveDetectorConfig({
      stats: { alpha: 0.005 },
      guards: { latency: { thresholdSeconds: 0.1 } },
    });
    expect(c.stats.alpha).toBe(0.005);
    expect(c.stats.strongAlpha).toBe(DEFAULT_DETECTOR_CONFIG.stats.strongAlpha);
    expect(c.guards.latency.thresholdSeconds).toBe(0.1);
    expect(c.guards.latency.minRelativeIncrease).toBe(1.5);
    expect(DEFAULT_DETECTOR_CONFIG.stats.alpha).toBe(0.01);
  });

  it('validates', () => {
    expect(validateDetectorConfig(resolveDetectorConfig())).toEqual([]);
    expect(validateDetectorConfig(resolveDetectorConfig({ stats: { alpha: 2 } })).length).toBeGreaterThan(0);
    expect(
      validateDetectorConfig(resolveDetectorConfig({ windows: { fastMinutes: 20, slowMinutes: 15 } })),
    ).toEqual(expect.arrayContaining([expect.stringContaining('fastMinutes')]));
    expect(
      validateDetectorConfig(resolveDetectorConfig({ stats: { strongAlpha: 0.5, alpha: 0.01 } })),
    ).toEqual(expect.arrayContaining([expect.stringContaining('strongAlpha')]));
  });

  it('documented defaults', () => {
    expect(DEFAULT_DETECTOR_CONFIG.windows).toMatchObject({ fastMinutes: 3, slowMinutes: 15, stepSeconds: 30 });
    expect(DEFAULT_DETECTOR_CONFIG.stats).toMatchObject({ alpha: 0.01, strongAlpha: 1e-4, monitorAlpha: 1e-4, crashAlpha: 1e-3 });
    expect(DEFAULT_DETECTOR_CONFIG.guards).toMatchObject({ minRequests: 20, minAbsoluteIncrease: 5, minRelativeIncrease: 2 });
  });
});
