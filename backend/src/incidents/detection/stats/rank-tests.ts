import { normalSurvival } from './special-functions';

export interface RankTestResult {
  test: 'mann-whitney-exact' | 'mann-whitney-normal';
  /** One-sided p-value for H1: post values are stochastically larger. */
  pValue: number;
  /** Mann-Whitney U statistic for the post sample. */
  u: number;
  /** z-score (normal approximation only, otherwise null). */
  z: number | null;
  /** P(post > baseline) + 0.5 P(tie), the common-language effect size. */
  probabilityOfSuperiority: number;
  medianBaseline: number;
  medianPost: number;
  /** medianPost / medianBaseline, null when the baseline median is zero. */
  medianRatio: number | null;
  nBaseline: number;
  nPost: number;
  /** Variance inflation applied for overlapping (autocorrelated) samples. */
  designEffect: number;
}

/** Largest combined sample for which the exact permutation test is used. */
export const EXACT_MAX_TOTAL = 20;

export function median(values: number[]): number {
  if (!values.length) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Linear-interpolated quantile, q in [0, 1]. */
export function quantile(values: number[], q: number): number {
  if (!values.length) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * One-sided Mann-Whitney U (Wilcoxon rank-sum) test that `post` is shifted
 * above `baseline`.
 *
 * - Combined sample <= 20 and no variance inflation: exact permutation
 *   distribution of the rank sum (handles ties exactly).
 * - Otherwise: normal approximation with tie correction and a 0.5 continuity
 *   correction. `designEffect` (>= 1) multiplies the variance; it is used when
 *   the samples come from overlapping rolling windows (for example a 1-minute
 *   rate evaluated every 15 s), where neighbouring samples are not independent.
 */
export function mannWhitneyGreater(
  post: number[],
  baseline: number[],
  designEffect = 1,
): RankTestResult {
  const x = post.filter(Number.isFinite);
  const y = baseline.filter(Number.isFinite);
  const n1 = x.length;
  const n2 = y.length;
  const deff = Math.max(1, designEffect);
  const base = {
    nBaseline: n2,
    nPost: n1,
    medianBaseline: median(y),
    medianPost: median(x),
    designEffect: deff,
  };
  const medianRatio =
    base.medianBaseline > 0 ? base.medianPost / base.medianBaseline : null;

  if (n1 === 0 || n2 === 0) {
    return {
      test: 'mann-whitney-normal',
      pValue: 1,
      u: 0,
      z: null,
      probabilityOfSuperiority: 0.5,
      medianRatio,
      ...base,
    };
  }

  const combined = [...x, ...y];
  const ranks = midRanks(combined);
  let rankSumPost = 0;
  for (let i = 0; i < n1; i++) rankSumPost += ranks[i];
  const u = rankSumPost - (n1 * (n1 + 1)) / 2;
  const probabilityOfSuperiority = u / (n1 * n2);

  if (combined.length <= EXACT_MAX_TOTAL && deff === 1) {
    return {
      test: 'mann-whitney-exact',
      pValue: exactUpperTail(ranks, n1, rankSumPost),
      u,
      z: null,
      probabilityOfSuperiority,
      medianRatio,
      ...base,
    };
  }

  const n = n1 + n2;
  const tieTerm = tieCorrection(combined);
  const variance =
    ((n1 * n2) / 12) * (n + 1 - tieTerm / (n * (n - 1))) * deff;
  const mean = (n1 * n2) / 2;
  if (variance <= 0) {
    return {
      test: 'mann-whitney-normal',
      pValue: 1,
      u,
      z: null,
      probabilityOfSuperiority,
      medianRatio,
      ...base,
    };
  }
  const z = (u - mean - 0.5) / Math.sqrt(variance);
  return {
    test: 'mann-whitney-normal',
    pValue: normalSurvival(z),
    u,
    z,
    probabilityOfSuperiority,
    medianRatio,
    ...base,
  };
}

function midRanks(values: number[]): number[] {
  const idx = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[idx[k][1]] = rank;
    i = j + 1;
  }
  return ranks;
}

/** Sum over tie groups of (t^3 - t). */
function tieCorrection(values: number[]): number {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let sum = 0;
  for (const t of counts.values()) sum += t ** 3 - t;
  return sum;
}

/**
 * Exact P(rank sum of a random n1-subset >= observed) by enumerating all
 * subsets (<= C(20,10) = 184,756). Uses the mid-ranks of the pooled sample,
 * so ties are handled correctly.
 */
function exactUpperTail(
  ranks: number[],
  n1: number,
  observedSum: number,
): number {
  const n = ranks.length;
  const sortedDesc = [...ranks].sort((a, b) => b - a);
  // suffix sums let us prune: largest possible remaining contribution.
  let total = 0;
  let atLeast = 0;
  const eps = 1e-9;
  const maxRemaining = (from: number, need: number): number => {
    // sortedDesc[from..from+need-1] is the best that can still be picked from
    // positions >= from in a descending list.
    let s = 0;
    for (let i = from; i < from + need && i < n; i++) s += sortedDesc[i];
    return s;
  };
  const choose = (from: number, need: number, sum: number): void => {
    if (need === 0) {
      total++;
      if (sum >= observedSum - eps) atLeast++;
      return;
    }
    if (n - from < need) return;
    // Every subset in this branch is counted; prune only when all of them
    // already qualify or none can.
    if (sum + maxRemaining(from, need) < observedSum - eps) {
      total += binomialCount(n - from, need);
      return;
    }
    choose(from + 1, need - 1, sum + sortedDesc[from]);
    choose(from + 1, need, sum);
  };
  choose(0, n1, 0);
  return total === 0 ? 1 : atLeast / total;
}

function binomialCount(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= Math.min(k, n - k); i++) {
    r = (r * (n - i + 1)) / i;
  }
  return Math.round(r);
}
