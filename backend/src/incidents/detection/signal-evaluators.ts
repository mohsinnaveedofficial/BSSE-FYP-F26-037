import { DetectorConfig } from './detector-config';
import {
  CrashReference,
  GuardResult,
  HistogramBucketSeries,
  Scalar,
  SignalComparison,
  SignalEvaluation,
  SignalName,
  WindowData,
} from './detection.types';
import {
  estimateDispersion,
  poissonTailTest,
  rateRatioTest,
} from './stats/rate-ratio';

const sum = (values: number[] | null): number =>
  values ? values.reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0) : 0;

function guard(
  name: string,
  passed: boolean,
  value: Scalar,
  threshold: Scalar,
  description: string,
): GuardResult {
  return { name, passed, value, threshold, description };
}

const round = (v: number, digits = 6): number =>
  Number.isFinite(v) ? Number(v.toFixed(digits)) : v;

function unavailable(signal: SignalName, reason: string): SignalEvaluation {
  return { signal, comparison: null, comparisons: [], unavailableReason: reason };
}

/**
 * Pick the comparison that is hardest to beat: among valid comparisons the one
 * with the largest p-value. Seasonal baselines therefore only ever make the
 * detector more conservative, never more eager.
 */
function pickConservative(
  signal: SignalName,
  comparisons: SignalComparison[],
): SignalEvaluation {
  const valid = comparisons.filter((c) => c.valid && c.pValue !== null);
  if (!valid.length) {
    return {
      signal,
      comparison: null,
      comparisons,
      unavailableReason:
        comparisons.find((c) => c.note)?.note ?? 'no baseline with usable data',
    };
  }
  const chosen = valid.reduce((worst, c) =>
    (c.pValue as number) > (worst.pValue as number) ? c : worst,
  );
  return { signal, comparison: chosen, comparisons };
}

function windowSeconds(w: WindowData): number {
  return Math.max(0, (w.endMs - w.startMs) / 1000);
}

/* -------------------------------------------------------------------------- */
/* Error log rate and 5xx rate                                                 */
/* -------------------------------------------------------------------------- */

export function evaluateErrorLogs(
  post: WindowData,
  baselines: WindowData[],
  cfg: DetectorConfig,
): SignalEvaluation {
  if (!post.errorLogs) {
    return unavailable('errorLogs', 'error log query unavailable');
  }
  const comparisons = baselines.map((b) => compareErrorLogs(post, b, cfg));
  return pickConservative('errorLogs', comparisons);
}

function compareErrorLogs(
  post: WindowData,
  base: WindowData,
  cfg: DetectorConfig,
): SignalComparison {
  const g = cfg.guards;
  const skeleton = (note: string): SignalComparison => ({
    baseline: base.label,
    valid: false,
    note,
    test: 'rate-ratio',
    observed: {},
    statistic: {},
    guards: [],
    guardsPassed: false,
    pValue: null,
    ratio: null,
  });
  if (!base.errorLogs) return skeleton('baseline error log data unavailable');

  const useRequests =
    !!post.requests &&
    !!base.requests &&
    sum(base.requests) > 0 &&
    sum(post.requests) > 0;
  const unit = useRequests ? 'requests' : 'seconds';
  const postExposure = useRequests ? sum(post.requests) : windowSeconds(post);
  const baseExposure = useRequests ? sum(base.requests) : windowSeconds(base);
  if (!(postExposure > 0) || !(baseExposure > 0)) {
    return skeleton('no exposure in one of the windows');
  }

  const bucketExposure = useRequests
    ? (base.requests as number[])
    : base.errorLogs.map(() => base.stepSeconds);
  const disp = estimateDispersion(base.errorLogs, bucketExposure, {
    minBuckets: cfg.stats.dispersion.minBuckets,
    fallback: cfg.stats.dispersion.fallback,
    max: cfg.stats.dispersion.max,
  });

  const baseCount = sum(base.errorLogs);
  const postCount = sum(post.errorLogs);
  const test = rateRatioTest({
    baselineCount: baseCount,
    baselineExposure: baseExposure,
    postCount,
    postExposure,
    dispersion: disp.dispersion,
  });

  const postRequests = post.requests ? sum(post.requests) : null;
  const guards: GuardResult[] = [
    guard(
      'minTraffic',
      postRequests === null || postRequests >= g.minRequests,
      postRequests,
      g.minRequests,
      'requests in the post window',
    ),
    guard(
      'minAbsoluteIncrease',
      test.absoluteIncrease >= g.minAbsoluteIncrease,
      round(test.absoluteIncrease, 2),
      g.minAbsoluteIncrease,
      'error events above the count expected from the baseline rate',
    ),
    guard(
      'minRelativeIncrease',
      test.rateRatio >= g.minRelativeIncrease,
      round(test.rateRatio, 3),
      g.minRelativeIncrease,
      'rate ratio post / baseline',
    ),
  ];

  return {
    baseline: base.label,
    valid: true,
    test: test.test,
    observed: {
      baselineCount: baseCount,
      postCount,
      baselineExposure: round(baseExposure, 2),
      postExposure: round(postExposure, 2),
      exposureUnit: unit,
      baselineRate: round(test.baselineRate, 8),
      postRate: round(test.postRate, 8),
      expectedPostCount: round(test.expectedPostCount, 3),
      absoluteIncrease: round(test.absoluteIncrease, 3),
      postRequests,
    },
    statistic: {
      pValue: test.pValue,
      rateRatio: round(test.rateRatio, 4),
      rawRateRatio: test.rawRateRatio === null ? null : round(test.rawRateRatio, 4),
      ci95Low: round(test.ci95[0], 4),
      ci95High: round(test.ci95[1], 4),
      dispersion: round(test.dispersion, 3),
      dispersionEstimated: disp.estimated,
      dispersionBuckets: disp.buckets,
    },
    guards,
    guardsPassed: guards.every((x) => x.passed),
    pValue: test.pValue,
    ratio: test.rateRatio,
  };
}

export function evaluateHttp5xx(
  post: WindowData,
  baselines: WindowData[],
  cfg: DetectorConfig,
): SignalEvaluation {
  if (!post.requests || !post.errors5xx) {
    return unavailable('http5xx', 'HTTP request metrics unavailable');
  }
  const comparisons = baselines.map((b) => compare5xx(post, b, cfg));
  return pickConservative('http5xx', comparisons);
}

/**
 * Rule, not a statistical test: the target was down for at least
 * `minDownSeconds` after the grace period. p is reported as 0 so that the
 * crash alpha check passes; the observed downtime is in `observed`.
 */
function sustainedDownEvaluation(downSeconds: number, cfg: DetectorConfig): SignalEvaluation {
  const min = cfg.guards.crash.minDownSeconds;
  const guards: GuardResult[] = [
    guard(
      'minDownSeconds',
      downSeconds >= min,
      round(downSeconds, 1),
      min,
      'seconds the scrape target was down after the grace period',
    ),
  ];
  const comparison: SignalComparison = {
    baseline: 'target-up-rule',
    valid: true,
    test: 'sustained-target-down-rule',
    observed: {
      postCrashes: 0,
      expectedPostCrashes: 0,
      targetDownSeconds: round(downSeconds, 1),
      exposureUnit: 'seconds',
    },
    statistic: { pValue: 0 },
    guards,
    guardsPassed: guards.every((x) => x.passed),
    pValue: 0,
    ratio: null,
  };
  return { signal: 'crashes', comparison, comparisons: [comparison] };
}

function compare5xx(
  post: WindowData,
  base: WindowData,
  cfg: DetectorConfig,
): SignalComparison {
  const g = cfg.guards;
  const skeleton = (note: string): SignalComparison => ({
    baseline: base.label,
    valid: false,
    note,
    test: 'rate-ratio',
    observed: {},
    statistic: {},
    guards: [],
    guardsPassed: false,
    pValue: null,
    ratio: null,
  });
  if (!base.requests || !base.errors5xx) {
    return skeleton('baseline HTTP metrics unavailable');
  }
  const baseRequests = sum(base.requests);
  const postRequests = sum(post.requests);
  if (!(baseRequests > 0)) return skeleton('no baseline traffic');
  if (!(postRequests > 0)) return skeleton('no post-deploy traffic');

  const baseCount = sum(base.errors5xx);
  const postCount = sum(post.errors5xx);
  const disp = estimateDispersion(base.errors5xx, base.requests, {
    minBuckets: cfg.stats.dispersion.minBuckets,
    fallback: cfg.stats.dispersion.fallback,
    max: cfg.stats.dispersion.max,
  });
  const test = rateRatioTest({
    baselineCount: baseCount,
    baselineExposure: baseRequests,
    postCount,
    postExposure: postRequests,
    dispersion: disp.dispersion,
  });
  const baseShare = baseCount / baseRequests;
  const postShare = postCount / postRequests;

  const guards: GuardResult[] = [
    guard(
      'minTraffic',
      postRequests >= g.minRequests,
      round(postRequests, 1),
      g.minRequests,
      'requests in the post window',
    ),
    guard(
      'minAbsoluteIncrease',
      test.absoluteIncrease >= g.minAbsoluteIncrease,
      round(test.absoluteIncrease, 2),
      g.minAbsoluteIncrease,
      '5xx responses above the count expected from the baseline share',
    ),
    guard(
      'minRelativeIncrease',
      test.rateRatio >= g.minRelativeIncrease,
      round(test.rateRatio, 3),
      g.minRelativeIncrease,
      '5xx share ratio post / baseline',
    ),
    guard(
      'minShareIncrease',
      postShare - baseShare >= g.minShareIncrease,
      round(postShare - baseShare, 5),
      g.minShareIncrease,
      '5xx share increase (fraction of requests)',
    ),
  ];

  return {
    baseline: base.label,
    valid: true,
    test: test.test,
    observed: {
      baselineCount: round(baseCount, 2),
      postCount: round(postCount, 2),
      baselineExposure: round(baseRequests, 1),
      postExposure: round(postRequests, 1),
      exposureUnit: 'requests',
      baselineShare: round(baseShare, 6),
      postShare: round(postShare, 6),
      expectedPostCount: round(test.expectedPostCount, 3),
      absoluteIncrease: round(test.absoluteIncrease, 3),
    },
    statistic: {
      pValue: test.pValue,
      rateRatio: round(test.rateRatio, 4),
      rawRateRatio: test.rawRateRatio === null ? null : round(test.rawRateRatio, 4),
      ci95Low: round(test.ci95[0], 4),
      ci95High: round(test.ci95[1], 4),
      dispersion: round(test.dispersion, 3),
      dispersionEstimated: disp.estimated,
      dispersionBuckets: disp.buckets,
    },
    guards,
    guardsPassed: guards.every((x) => x.passed),
    pValue: test.pValue,
    ratio: test.rateRatio,
  };
}

/* -------------------------------------------------------------------------- */
/* Latency                                                                     */
/* -------------------------------------------------------------------------- */

export function evaluateLatency(
  post: WindowData,
  baselines: WindowData[],
  cfg: DetectorConfig,
): SignalEvaluation {
  if (!post.latencyBuckets?.length) {
    return unavailable('latencyTail', 'latency histogram query unavailable');
  }
  const comparisons = baselines.map((b) => compareLatency(post, b, cfg));
  return pickConservative('latencyTail', comparisons);
}

function compareLatency(
  post: WindowData,
  base: WindowData,
  cfg: DetectorConfig,
): SignalComparison {
  const g = cfg.guards;
  const lg = g.latency;
  const skeleton = (note: string): SignalComparison => ({
    baseline: base.label,
    valid: false,
    note,
    test: 'rate-ratio',
    observed: {},
    statistic: {},
    guards: [],
    guardsPassed: false,
    pValue: null,
    ratio: null,
  });
  if (!base.latencyBuckets?.length) {
    return skeleton('baseline latency histogram unavailable');
  }
  const baselineProfile = histogramProfile(base.latencyBuckets);
  if (!baselineProfile) return skeleton('baseline latency histogram has no observations');
  const threshold =
    lg.thresholdSeconds ?? p99BucketBoundary(baselineProfile);
  if (threshold === null) return skeleton('could not determine baseline p99 histogram bucket');

  const baseTail = tailCountsAt(base.latencyBuckets, threshold);
  const postTail = tailCountsAt(post.latencyBuckets ?? [], threshold);
  if (!baseTail || !postTail) {
    return skeleton(`latency histogram does not contain the ${threshold}s boundary`);
  }

  const designEffect = Math.max(1, lg.rangeSeconds / post.stepSeconds);
  const exposureScale = designEffect;
  const baselineRequests =
    base.requests?.map((count) => count * exposureScale) ??
    baseTail.total.map((count) => count);
  const postRequestsByStep =
    post.requests?.map((count) => count * exposureScale) ??
    postTail.total.map((count) => count);
  const baselineExposure = sum(baselineRequests);
  const postExposure = sum(postRequestsByStep);
  if (!(baselineExposure > 0) || !(postExposure > 0)) {
    return skeleton('no request exposure in one of the latency windows');
  }

  // Estimate overdispersion from both windows, not the baseline alone. A quiet
  // baseline (zero or a few slow requests) gives no information about how
  // clustered slow requests are, and the baseline-only estimate then fell back
  // to the design effect. Under the null hypothesis both windows share one rate,
  // so the pooled Pearson estimate is consistent; a real latency shift only makes
  // it larger, which is the conservative direction.
  const dispersionEstimate = estimateDispersion(
    [...baseTail.tail, ...postTail.tail],
    [...baselineRequests, ...postRequestsByStep],
    {
      minBuckets: cfg.stats.dispersion.minBuckets,
      fallback: cfg.stats.dispersion.fallback,
      max: cfg.stats.dispersion.max,
    },
  );
  const dispersion = Math.max(
    dispersionEstimate.dispersion,
    Math.min(cfg.stats.dispersion.max, designEffect),
  );
  const baseCount = sum(baseTail.tail);
  const postCount = sum(postTail.tail);
  const test = rateRatioTest({
    baselineCount: baseCount,
    baselineExposure,
    postCount,
    postExposure,
    dispersion,
  });
  const postTraffic = post.requests
    ? sum(post.requests)
    : sum(postTail.total) / exposureScale;
  const ratio = test.rateRatio;

  const guards: GuardResult[] = [
    guard(
      'minTraffic',
      postTraffic >= g.minRequests,
      round(postTraffic, 1),
      g.minRequests,
      'requests in the post window',
    ),
    guard(
      'minRelativeIncrease',
      ratio >= lg.minRelativeIncrease,
      round(ratio, 3),
      lg.minRelativeIncrease,
      'rate ratio of requests slower than the selected histogram boundary',
    ),
  ];

  return {
    baseline: base.label,
    valid: true,
    test: test.test,
    observed: {
      thresholdSeconds: threshold,
      baselineTailCount: round(baseCount, 2),
      postTailCount: round(postCount, 2),
      baselineExposure: round(baselineExposure, 2),
      postExposure: round(postExposure, 2),
      exposureUnit: post.requests && base.requests ? 'requests' : 'histogram observations',
      baselineRequests: round(sum(baseTail.total) / exposureScale, 1),
      postRequests: round(postTraffic, 1),
    },
    statistic: {
      pValue: test.pValue,
      rateRatio: round(test.rateRatio, 4),
      rawRateRatio: test.rawRateRatio === null ? null : round(test.rawRateRatio, 4),
      ci95Low: round(test.ci95[0], 4),
      ci95High: round(test.ci95[1], 4),
      dispersion: round(test.dispersion, 3),
      dispersionEstimated: dispersionEstimate.estimated,
      dispersionBuckets: dispersionEstimate.buckets,
      rollingWindowDesignEffect: round(designEffect, 2),
    },
    guards,
    guardsPassed: guards.every((x) => x.passed),
    pValue: test.pValue,
    ratio,
  };
}

interface HistogramProfile {
  buckets: Array<{ boundary: number; total: number }>;
  totalByStep: number[];
}

function histogramProfile(series: HistogramBucketSeries[]): HistogramProfile | null {
  const buckets = series
    .map((bucket) => ({
      boundary:
        bucket.upperBound === '+Inf' || bucket.upperBound === 'Inf'
          ? Number.POSITIVE_INFINITY
          : Number(bucket.upperBound),
      total: sum(bucket.counts),
    }))
    .filter((bucket) => !Number.isNaN(bucket.boundary))
    .sort((a, b) => a.boundary - b.boundary);
  if (!buckets.length) return null;
  const totalSeries =
    buckets.find((bucket) => !Number.isFinite(bucket.boundary)) ?? buckets[buckets.length - 1];
  const source = series.find((bucket) => {
    const boundary =
      bucket.upperBound === '+Inf' || bucket.upperBound === 'Inf'
        ? Number.POSITIVE_INFINITY
        : Number(bucket.upperBound);
    return boundary === totalSeries.boundary;
  });
  return source
    ? {
      buckets,
      totalByStep: source.counts.map((count) => Math.max(0, count)),
    }
    : null;
}

function p99BucketBoundary(profile: HistogramProfile): number | null {
  const total = sum(profile.totalByStep);
  if (!(total > 0)) return null;
  const boundary = profile.buckets.find((bucket) => bucket.total >= total * 0.99);
  return boundary && Number.isFinite(boundary.boundary) ? boundary.boundary : null;
}

function tailCountsAt(
  series: HistogramBucketSeries[],
  threshold: number,
): { tail: number[]; total: number[] } | null {
  const profile = histogramProfile(series);
  if (!profile) return null;
  const thresholdSeries = series.find((bucket) => {
    const boundary =
      bucket.upperBound === '+Inf' || bucket.upperBound === 'Inf'
        ? Number.POSITIVE_INFINITY
        : Number(bucket.upperBound);
    return boundary === threshold;
  });
  const totalSeries = series.find((bucket) => {
    const boundary =
      bucket.upperBound === '+Inf' || bucket.upperBound === 'Inf'
        ? Number.POSITIVE_INFINITY
        : Number(bucket.upperBound);
    return boundary === (profile.buckets.find((item) => !Number.isFinite(item.boundary))?.boundary ??
      profile.buckets[profile.buckets.length - 1].boundary);
  });
  if (!thresholdSeries || !totalSeries) return null;
  const n = Math.min(thresholdSeries.counts.length, totalSeries.counts.length);
  const total = totalSeries.counts.slice(0, n).map((count) => Math.max(0, count));
  const tail = total.map((count, i) =>
    Math.max(0, count - Math.max(0, thresholdSeries.counts[i] ?? 0)),
  );
  return { tail, total };
}

/* -------------------------------------------------------------------------- */
/* Crashes                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Crashes are rare, so a post-vs-baseline test of two short windows has no
 * power (0 vs 2 events gives p = 0.25 at equal exposure). The reference rate
 * therefore comes from a long look-back, treated as known, with a +0.5 count
 * so a clean history still leaves a non-zero expected rate.
 */
export function evaluateCrashes(
  post: WindowData,
  reference: CrashReference | null,
  cfg: DetectorConfig,
): SignalEvaluation {
  // A scrape target that stays down past the grace period is a crash on its own.
  // It needs no reference rate and no HTTP data (a dead target has none).
  const downSeconds = post.targetDownSeconds ?? null;
  if (downSeconds !== null && downSeconds >= cfg.guards.crash.minDownSeconds) {
    return sustainedDownEvaluation(downSeconds, cfg);
  }
  if (post.crashes === null) {
    return unavailable('crashes', 'crash/restart queries unavailable');
  }
  if (!reference || !(reference.seconds > 0)) {
    return unavailable('crashes', 'no crash reference window');
  }
  const postSeconds = Math.max(1, post.crashSeconds);
  const rate = (reference.count + 0.5) / reference.seconds;
  const expected = rate * postSeconds;
  const test = poissonTailTest(post.crashes, expected);
  const guards: GuardResult[] = [
    guard(
      'minCrashes',
      post.crashes >= cfg.guards.crash.minCrashes,
      post.crashes,
      cfg.guards.crash.minCrashes,
      'crashes or restarts in the post window',
    ),
  ];
  const comparison: SignalComparison = {
    baseline: 'crash-reference',
    valid: true,
    test: 'poisson-tail-vs-reference-rate',
    observed: {
      postCrashes: post.crashes,
      postSeconds: round(postSeconds, 1),
      referenceCrashes: reference.count,
      referenceSeconds: reference.seconds,
      expectedPostCrashes: round(expected, 6),
    },
    statistic: { pValue: test.pValue },
    guards,
    guardsPassed: guards.every((x) => x.passed),
    pValue: test.pValue,
    ratio: expected > 0 ? post.crashes / expected : null,
  };
  return { signal: 'crashes', comparison, comparisons: [comparison] };
}
