import { DetectorConfig } from './detector-config';
import {
  CrashReference,
  GuardResult,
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
import { mannWhitneyGreater } from './stats/rank-tests';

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
  if (!post.latencyP95) {
    return unavailable('latencyP95', 'latency query unavailable');
  }
  const comparisons = baselines.map((b) => compareLatency(post, b, cfg));
  return pickConservative('latencyP95', comparisons);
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
    test: 'mann-whitney',
    observed: {},
    statistic: {},
    guards: [],
    guardsPassed: false,
    pValue: null,
    ratio: null,
  });
  if (!base.latencyP95) return skeleton('baseline latency data unavailable');

  const designEffect = Math.max(1, lg.rangeSeconds / post.stepSeconds);
  const result = mannWhitneyGreater(
    post.latencyP95 ?? [],
    base.latencyP95,
    designEffect,
  );
  const postRequests = post.requests ? sum(post.requests) : null;
  const ratio = result.medianRatio;
  const absIncrease = result.medianPost - result.medianBaseline;

  const guards: GuardResult[] = [
    guard(
      'minSamples',
      result.nPost >= lg.minSamples && result.nBaseline >= lg.minSamples,
      Math.min(result.nPost, result.nBaseline),
      lg.minSamples,
      'p95 samples in each window',
    ),
    guard(
      'minTraffic',
      postRequests === null || postRequests >= g.minRequests,
      postRequests === null ? null : round(postRequests, 1),
      g.minRequests,
      'requests in the post window',
    ),
    guard(
      'minRelativeIncrease',
      ratio === null
        ? result.medianPost > 0
        : ratio >= lg.minRelativeIncrease,
      ratio === null ? null : round(ratio, 3),
      lg.minRelativeIncrease,
      'median p95 post / baseline',
    ),
    guard(
      'minAbsoluteIncrease',
      absIncrease >= lg.minAbsoluteIncreaseSeconds,
      round(absIncrease, 4),
      lg.minAbsoluteIncreaseSeconds,
      'median p95 increase in seconds',
    ),
    guard(
      'minEffectSize',
      result.probabilityOfSuperiority >= lg.minProbabilityOfSuperiority,
      round(result.probabilityOfSuperiority, 3),
      lg.minProbabilityOfSuperiority,
      'P(post sample > baseline sample)',
    ),
  ];

  return {
    baseline: base.label,
    valid: result.nPost > 0 && result.nBaseline > 0,
    note:
      result.nPost > 0 && result.nBaseline > 0
        ? undefined
        : 'no latency samples in one of the windows',
    test: result.test,
    observed: {
      nBaseline: result.nBaseline,
      nPost: result.nPost,
      medianBaselineSeconds: round(result.medianBaseline, 5),
      medianPostSeconds: round(result.medianPost, 5),
    },
    statistic: {
      pValue: result.pValue,
      u: round(result.u, 2),
      z: result.z === null ? null : round(result.z, 4),
      probabilityOfSuperiority: round(result.probabilityOfSuperiority, 4),
      medianRatio: ratio === null ? null : round(ratio, 4),
      designEffect: round(designEffect, 2),
    },
    guards,
    guardsPassed: guards.every((x) => x.passed),
    pValue: result.pValue,
    ratio,
  };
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
