import {
  binomialUpperTail,
  poissonUpperTail,
} from './special-functions';

export interface RateRatioInput {
  baselineCount: number;
  /** Exposure of the baseline: seconds, or number of requests. */
  baselineExposure: number;
  postCount: number;
  postExposure: number;
  /** Variance inflation factor phi = Var/Mean (>= 1). 1 means plain Poisson. */
  dispersion?: number;
}

export interface RateRatioResult {
  test: 'poisson-conditional-binomial' | 'quasi-poisson-conditional-binomial';
  /** One-sided p-value for H1: post rate > baseline rate. */
  pValue: number;
  /** Smoothed point estimate ((k2+0.5)/e2) / ((k1+0.5)/e1). */
  rateRatio: number;
  /** Unsmoothed ratio, null when the baseline count is zero. */
  rawRateRatio: number | null;
  /** 95% confidence interval for the rate ratio (log-normal approximation). */
  ci95: [number, number];
  dispersion: number;
  baselineRate: number;
  postRate: number;
  /** Events expected in the post window if the baseline rate had continued. */
  expectedPostCount: number;
  /** postCount - expectedPostCount. */
  absoluteIncrease: number;
}

const Z_975 = 1.959963984540054;

/**
 * Two-sample rate-ratio test for counts.
 *
 * Conditional on N = k1 + k2, the post count follows Binomial(N, pi0) under
 * H0 (equal rates), with pi0 = e2 / (e1 + e2). The one-sided exact p-value is
 * P(X >= k2). This is the classical conditional test for two Poisson rates.
 *
 * Overdispersion (bursty errors, retries) makes the plain Poisson test too
 * eager. With dispersion phi > 1 (variance = phi * mean, the quasi-Poisson /
 * NB2-moment-matched model) the counts are divided by phi before the tail
 * probability is evaluated, so the evidence is discounted by the same factor
 * as the variance is inflated. The confidence interval widens by sqrt(phi).
 */
export function rateRatioTest(input: RateRatioInput): RateRatioResult {
  const k1 = Math.max(0, input.baselineCount);
  const k2 = Math.max(0, input.postCount);
  const e1 = input.baselineExposure;
  const e2 = input.postExposure;
  const phi = Math.max(1, input.dispersion ?? 1);

  const baselineRate = e1 > 0 ? k1 / e1 : 0;
  const postRate = e2 > 0 ? k2 / e2 : 0;
  const expectedPostCount = baselineRate * e2;

  const invalid = !(e1 > 0) || !(e2 > 0);
  const smoothed = invalid
    ? 1
    : (k2 + 0.5) / e2 / ((k1 + 0.5) / e1);
  const se = Math.sqrt(phi * (1 / (k1 + 0.5) + 1 / (k2 + 0.5)));
  const logRr = Math.log(smoothed);

  let pValue = 1;
  const n = k1 + k2;
  if (!invalid && n > 0 && k2 > 0) {
    const pi0 = e2 / (e1 + e2);
    pValue = binomialUpperTail(k2 / phi, n / phi, pi0);
  }

  return {
    test:
      phi > 1
        ? 'quasi-poisson-conditional-binomial'
        : 'poisson-conditional-binomial',
    pValue: clamp01(pValue),
    rateRatio: smoothed,
    rawRateRatio: k1 > 0 && !invalid ? postRate / baselineRate : null,
    ci95: [Math.exp(logRr - Z_975 * se), Math.exp(logRr + Z_975 * se)],
    dispersion: phi,
    baselineRate,
    postRate,
    expectedPostCount,
    absoluteIncrease: k2 - expectedPostCount,
  };
}

export interface DispersionEstimate {
  dispersion: number;
  /** True when enough buckets existed, false when the fallback was used. */
  estimated: boolean;
  buckets: number;
}

/**
 * Pearson dispersion estimate from per-bucket counts and exposures:
 * phi = sum((y_i - mu e_i)^2 / (mu e_i)) / (n - 1), clamped to [1, maxDispersion].
 * Falls back to `fallback` when fewer than `minBuckets` buckets carry exposure
 * or the mean is zero (nothing to estimate from).
 */
export function estimateDispersion(
  counts: number[],
  exposures: number[],
  options: { minBuckets: number; fallback: number; max: number },
): DispersionEstimate {
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i < counts.length; i++) {
    const e = exposures[i] ?? 0;
    if (e > 0 && Number.isFinite(counts[i])) {
      pairs.push([counts[i], e]);
    }
  }
  const totalY = pairs.reduce((s, [y]) => s + y, 0);
  const totalE = pairs.reduce((s, [, e]) => s + e, 0);
  if (pairs.length < options.minBuckets || totalY <= 0 || totalE <= 0) {
    return {
      dispersion: clamp(options.fallback, 1, options.max),
      estimated: false,
      buckets: pairs.length,
    };
  }
  const mu = totalY / totalE;
  let chi2 = 0;
  for (const [y, e] of pairs) {
    const expected = mu * e;
    chi2 += (y - expected) ** 2 / expected;
  }
  const phi = chi2 / (pairs.length - 1);
  return {
    dispersion: clamp(phi, 1, options.max),
    estimated: true,
    buckets: pairs.length,
  };
}

export interface PoissonTailResult {
  pValue: number;
  expected: number;
}

/**
 * One-sided exact Poisson test of an observed count against a known expected
 * count (used for rare events such as crashes, where the reference rate comes
 * from a long look-back and is treated as fixed).
 */
export function poissonTailTest(
  observed: number,
  expected: number,
): PoissonTailResult {
  return {
    pValue: clamp01(poissonUpperTail(observed, expected)),
    expected,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? clamp(v, 0, 1) : 1;
}
