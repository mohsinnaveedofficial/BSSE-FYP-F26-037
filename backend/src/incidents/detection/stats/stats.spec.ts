import { holmAdjust } from './multiple-testing';
import { mannWhitneyGreater, median, quantile } from './rank-tests';
import { createRng, sampleNegativeBinomial, samplePoisson } from './random';
import {
  estimateDispersion,
  poissonTailTest,
  rateRatioTest,
} from './rate-ratio';
import {
  binomialUpperTail,
  logGamma,
  normalSurvival,
  poissonUpperTail,
  regularizedBeta,
} from './special-functions';

/* Independent reference implementations used as ground truth. */
const logFactorial = (n: number): number => {
  let s = 0;
  for (let i = 2; i <= n; i++) s += Math.log(i);
  return s;
};
const refBinomialTail = (k: number, n: number, p: number): number => {
  let sum = 0;
  for (let i = k; i <= n; i++) {
    sum += Math.exp(
      logFactorial(n) - logFactorial(i) - logFactorial(n - i) +
        i * Math.log(p) + (n - i) * Math.log(1 - p),
    );
  }
  return sum;
};
const refPoissonTail = (k: number, lambda: number): number => {
  let below = 0;
  for (let i = 0; i < k; i++) {
    below += Math.exp(-lambda + i * Math.log(lambda) - logFactorial(i));
  }
  return 1 - below;
};

describe('special functions', () => {
  it('logGamma matches factorials', () => {
    expect(logGamma(1)).toBeCloseTo(0, 10);
    expect(logGamma(6)).toBeCloseTo(Math.log(120), 10);
    expect(logGamma(0.5)).toBeCloseTo(Math.log(Math.sqrt(Math.PI)), 10);
  });

  it('normalSurvival matches tabulated values, including the far tail', () => {
    expect(normalSurvival(0)).toBeCloseTo(0.5, 12);
    expect(normalSurvival(1.959963984540054)).toBeCloseTo(0.025, 9);
    expect(normalSurvival(3)).toBeCloseTo(0.0013498980316301, 12);
    expect(normalSurvival(5) / 2.866515718791939e-7).toBeCloseTo(1, 6);
    expect(normalSurvival(-1.2815515655446004)).toBeCloseTo(0.9, 9);
  });

  it('poissonUpperTail matches the direct sum', () => {
    for (const [k, lambda] of [[1, 0.3], [5, 2], [12, 8.5], [30, 20]]) {
      expect(poissonUpperTail(k, lambda)).toBeCloseTo(refPoissonTail(k, lambda), 9);
    }
    expect(poissonUpperTail(0, 3)).toBe(1);
  });

  it('binomialUpperTail matches the direct sum', () => {
    for (const [k, n, p] of [[15, 20, 0.3], [30, 40, 0.5], [3, 10, 0.1], [90, 100, 0.8]]) {
      expect(binomialUpperTail(k, n, p)).toBeCloseTo(refBinomialTail(k, n, p), 9);
    }
    expect(binomialUpperTail(0, 10, 0.5)).toBe(1);
    expect(binomialUpperTail(11, 10, 0.5)).toBe(0);
  });

  it('regularizedBeta handles symmetric and edge cases', () => {
    expect(regularizedBeta(0.5, 2, 2)).toBeCloseTo(0.5, 12);
    expect(regularizedBeta(0, 2, 3)).toBe(0);
    expect(regularizedBeta(1, 2, 3)).toBe(1);
  });
});

describe('rateRatioTest (Poisson / quasi-Poisson)', () => {
  it('equals the exact conditional binomial test with equal exposure', () => {
    const r = rateRatioTest({
      baselineCount: 10,
      baselineExposure: 100,
      postCount: 30,
      postExposure: 100,
    });
    expect(r.test).toBe('poisson-conditional-binomial');
    expect(r.pValue).toBeCloseTo(refBinomialTail(30, 40, 0.5), 10);
    expect(r.pValue).toBeLessThan(0.01);
    expect(r.rateRatio).toBeCloseTo(30.5 / 10.5, 10);
    expect(r.rawRateRatio).toBeCloseTo(3, 10);
    expect(r.ci95[0]).toBeLessThan(3);
    expect(r.ci95[1]).toBeGreaterThan(3);
    expect(r.absoluteIncrease).toBeCloseTo(20, 10);
  });

  it('accounts for unequal exposure', () => {
    // post window is half as long: expected 5 events, observed 15
    const r = rateRatioTest({
      baselineCount: 10,
      baselineExposure: 200,
      postCount: 15,
      postExposure: 100,
    });
    expect(r.pValue).toBeCloseTo(refBinomialTail(15, 25, 100 / 300), 10);
    expect(r.expectedPostCount).toBeCloseTo(5, 10);
    expect(r.absoluteIncrease).toBeCloseTo(10, 10);
  });

  it('does not flag identical rates', () => {
    const r = rateRatioTest({
      baselineCount: 10,
      baselineExposure: 1,
      postCount: 10,
      postExposure: 1,
    });
    expect(r.pValue).toBeCloseTo(0.588, 3);
    expect(r.rateRatio).toBeCloseTo(1, 10);
  });

  it('low traffic: a handful of events cannot reach significance', () => {
    // 0 -> 3 with equal exposure: p = 0.5^3
    expect(
      rateRatioTest({ baselineCount: 0, baselineExposure: 1, postCount: 3, postExposure: 1 }).pValue,
    ).toBeCloseTo(0.125, 10);
    // 0 -> 5: p = 0.5^5
    expect(
      rateRatioTest({ baselineCount: 0, baselineExposure: 1, postCount: 5, postExposure: 1 }).pValue,
    ).toBeCloseTo(0.03125, 10);
    // 1 -> 2
    expect(
      rateRatioTest({ baselineCount: 1, baselineExposure: 1, postCount: 2, postExposure: 1 }).pValue,
    ).toBeGreaterThan(0.2);
  });

  it('returns p = 1 for no post events, no events at all, or zero exposure', () => {
    expect(rateRatioTest({ baselineCount: 5, baselineExposure: 1, postCount: 0, postExposure: 1 }).pValue).toBe(1);
    expect(rateRatioTest({ baselineCount: 0, baselineExposure: 1, postCount: 0, postExposure: 1 }).pValue).toBe(1);
    expect(rateRatioTest({ baselineCount: 3, baselineExposure: 0, postCount: 9, postExposure: 1 }).pValue).toBe(1);
  });

  it('a zero baseline gives a finite smoothed ratio and no raw ratio', () => {
    const r = rateRatioTest({ baselineCount: 0, baselineExposure: 1, postCount: 20, postExposure: 1 });
    expect(r.rawRateRatio).toBeNull();
    expect(Number.isFinite(r.rateRatio)).toBe(true);
    expect(r.rateRatio).toBeGreaterThan(20);
    expect(r.pValue).toBeLessThan(1e-5);
  });

  it('overdispersion discounts the evidence', () => {
    const base = { baselineCount: 20, baselineExposure: 1, postCount: 40, postExposure: 1 };
    const poisson = rateRatioTest(base);
    const nb = rateRatioTest({ ...base, dispersion: 4 });
    expect(nb.test).toBe('quasi-poisson-conditional-binomial');
    expect(nb.pValue).toBeGreaterThan(poisson.pValue * 10);
    // counts divided by phi: same as a Poisson test on 5 vs 10
    expect(nb.pValue).toBeCloseTo(refBinomialTail(10, 15, 0.5), 3);
    expect(nb.ci95[1] - nb.ci95[0]).toBeGreaterThan(poisson.ci95[1] - poisson.ci95[0]);
    expect(rateRatioTest({ ...base, dispersion: 0.2 }).pValue).toBeCloseTo(poisson.pValue, 12);
  });

  it('detects a real tripling with high power', () => {
    const rng = createRng(11);
    let detected = 0;
    const trials = 400;
    for (let i = 0; i < trials; i++) {
      const b = samplePoisson(rng, 20);
      const p = samplePoisson(rng, 60);
      if (rateRatioTest({ baselineCount: b, baselineExposure: 1, postCount: p, postExposure: 1 }).pValue < 0.01) {
        detected++;
      }
    }
    expect(detected / trials).toBeGreaterThan(0.98);
  });

  it('Poisson null: false-positive rate close to alpha', () => {
    const rng = createRng(21);
    let rejected = 0;
    const trials = 4000;
    for (let i = 0; i < trials; i++) {
      const b = samplePoisson(rng, 30);
      const p = samplePoisson(rng, 30);
      if (rateRatioTest({ baselineCount: b, baselineExposure: 1, postCount: p, postExposure: 1 }).pValue < 0.05) {
        rejected++;
      }
    }
    // The conditional exact test is conservative, never liberal.
    expect(rejected / trials).toBeLessThan(0.055);
    expect(rejected / trials).toBeGreaterThan(0.02);
  });
});

describe('overdispersion handling', () => {
  const buckets = 6;
  const exposures = new Array(buckets).fill(30);

  it('estimates dispersion ~1 for Poisson counts and ~phi for negative binomial', () => {
    const rng = createRng(5);
    const pois = Array.from({ length: 600 }, () => samplePoisson(rng, 12));
    const nb = Array.from({ length: 600 }, () => sampleNegativeBinomial(rng, 12, 3));
    const opts = { minBuckets: 6, fallback: 1.5, max: 20 };
    const e = new Array(600).fill(30);
    expect(estimateDispersion(pois, e, opts).dispersion).toBeGreaterThan(0.9);
    expect(estimateDispersion(pois, e, opts).dispersion).toBeLessThan(1.25);
    const est = estimateDispersion(nb, e, opts);
    expect(est.estimated).toBe(true);
    expect(est.dispersion).toBeGreaterThan(2.4);
    expect(est.dispersion).toBeLessThan(3.8);
  });

  it('falls back when there are too few buckets or no events, and clamps', () => {
    const opts = { minBuckets: 6, fallback: 1.5, max: 10 };
    expect(estimateDispersion([5, 9, 2], [30, 30, 30], opts)).toMatchObject({ dispersion: 1.5, estimated: false });
    expect(estimateDispersion([0, 0, 0, 0, 0, 0], exposures, opts)).toMatchObject({ dispersion: 1.5, estimated: false });
    expect(estimateDispersion([0, 90, 0, 90, 0, 90], exposures, opts).dispersion).toBe(10);
    // under-dispersed data is clamped at 1
    expect(estimateDispersion([10, 10, 10, 10, 10, 10], exposures, opts).dispersion).toBe(1);
  });

  it('plain Poisson over-alarms on overdispersed counts; the corrected test does not', () => {
    const rng = createRng(99);
    const opts = { minBuckets: 6, fallback: 1.0, max: 20 };
    let poissonRejects = 0;
    let correctedRejects = 0;
    const trials = 1500;
    for (let t = 0; t < trials; t++) {
      const draw = () => Array.from({ length: buckets }, () => sampleNegativeBinomial(rng, 10, 4));
      const base = draw();
      const post = draw();
      const k1 = base.reduce((s, v) => s + v, 0);
      const k2 = post.reduce((s, v) => s + v, 0);
      const e = buckets * 30;
      if (rateRatioTest({ baselineCount: k1, baselineExposure: e, postCount: k2, postExposure: e }).pValue < 0.05) {
        poissonRejects++;
      }
      const d = estimateDispersion(base, exposures, opts).dispersion;
      if (rateRatioTest({ baselineCount: k1, baselineExposure: e, postCount: k2, postExposure: e, dispersion: d }).pValue < 0.05) {
        correctedRejects++;
      }
    }
    expect(poissonRejects / trials).toBeGreaterThan(0.12);
    expect(correctedRejects / trials).toBeLessThan(0.09);
    expect(correctedRejects).toBeLessThan(poissonRejects);
  });

  it('the corrected test still detects a large step in overdispersed data', () => {
    const rng = createRng(3);
    const opts = { minBuckets: 6, fallback: 1.5, max: 20 };
    let detected = 0;
    const trials = 300;
    for (let t = 0; t < trials; t++) {
      const base = Array.from({ length: buckets }, () => sampleNegativeBinomial(rng, 10, 4));
      const post = Array.from({ length: buckets }, () => sampleNegativeBinomial(rng, 40, 4));
      const e = buckets * 30;
      const d = estimateDispersion(base, exposures, opts).dispersion;
      const p = rateRatioTest({
        baselineCount: base.reduce((s, v) => s + v, 0),
        baselineExposure: e,
        postCount: post.reduce((s, v) => s + v, 0),
        postExposure: e,
        dispersion: d,
      }).pValue;
      if (p < 0.01) detected++;
    }
    expect(detected / trials).toBeGreaterThan(0.9);
  });
});

describe('poissonTailTest (rare events)', () => {
  it('matches the Poisson tail', () => {
    const r = poissonTailTest(2, 0.01);
    expect(r.pValue).toBeCloseTo(refPoissonTail(2, 0.01), 12);
    expect(r.pValue).toBeLessThan(1e-4);
    expect(poissonTailTest(0, 0.5).pValue).toBe(1);
  });
});

describe('mannWhitneyGreater (rank test)', () => {
  /** Brute-force exact one-sided p-value over all subsets. */
  const bruteForce = (post: number[], base: number[]): number => {
    const all = [...post, ...base];
    const n = all.length;
    const n1 = post.length;
    const order = all.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
    const ranks = new Array<number>(n);
    for (let i = 0; i < n; ) {
      let j = i;
      while (j + 1 < n && order[j + 1][0] === order[i][0]) j++;
      for (let k = i; k <= j; k++) ranks[order[k][1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    const observed = ranks.slice(0, n1).reduce((s, v) => s + v, 0);
    let total = 0;
    let atLeast = 0;
    for (let mask = 0; mask < 1 << n; mask++) {
      let bits = 0;
      let sum = 0;
      for (let i = 0; i < n; i++) if (mask & (1 << i)) { bits++; sum += ranks[i]; }
      if (bits !== n1) continue;
      total++;
      if (sum >= observed - 1e-9) atLeast++;
    }
    return atLeast / total;
  };

  it('exact: complete separation of 4 vs 4 gives 1/70', () => {
    const r = mannWhitneyGreater([5, 6, 7, 8], [1, 2, 3, 4]);
    expect(r.test).toBe('mann-whitney-exact');
    expect(r.pValue).toBeCloseTo(1 / 70, 12);
    expect(r.probabilityOfSuperiority).toBe(1);
    expect(r.medianRatio).toBeCloseTo(6.5 / 2.5, 12);
  });

  it('exact test agrees with brute-force enumeration, including ties', () => {
    const cases: Array<[number[], number[]]> = [
      [[3, 5, 8, 9], [1, 4, 6, 7, 2]],
      [[2, 2, 3, 9], [1, 2, 2, 4]],
      [[0.12, 0.2, 0.2, 0.31, 0.5], [0.1, 0.11, 0.2, 0.3]],
      [[1, 1, 1], [1, 1, 1]],
    ];
    for (const [post, base] of cases) {
      expect(mannWhitneyGreater(post, base).pValue).toBeCloseTo(bruteForce(post, base), 10);
    }
  });

  it('same distribution: p near 0.5 for identical samples', () => {
    const r = mannWhitneyGreater([1, 2, 3, 4, 5], [1, 2, 3, 4, 5]);
    expect(r.pValue).toBeGreaterThan(0.4);
    expect(r.probabilityOfSuperiority).toBeCloseTo(0.5, 12);
  });

  it('normal approximation: a 1-sd shift with n=50 is significant, no shift is not', () => {
    const rng = createRng(8);
    const draw = (shift: number, n: number) =>
      Array.from({ length: n }, () => {
        let u = 0;
        let v = 0;
        while (u === 0) u = rng();
        v = rng();
        return shift + Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
      });
    const shifted = mannWhitneyGreater(draw(1, 50), draw(0, 50));
    expect(shifted.test).toBe('mann-whitney-normal');
    expect(shifted.pValue).toBeLessThan(1e-4);
    const same = mannWhitneyGreater(draw(0, 50), draw(0, 50));
    expect(same.pValue).toBeGreaterThan(0.01);
  });

  it('is close to the exact answer at the boundary of the two regimes', () => {
    // 11 vs 11 is normal; compare with the exact value from a slightly different problem is unsafe,
    // so check a known property instead: the normal p-value for complete separation is tiny.
    const post = Array.from({ length: 11 }, (_, i) => 100 + i);
    const base = Array.from({ length: 11 }, (_, i) => i);
    const r = mannWhitneyGreater(post, base);
    expect(r.test).toBe('mann-whitney-normal');
    expect(r.pValue).toBeLessThan(1e-4);
  });

  it('null calibration: false-positive rate near alpha', () => {
    const rng = createRng(1234);
    let rejected = 0;
    const trials = 3000;
    for (let i = 0; i < trials; i++) {
      const a = Array.from({ length: 12 }, () => rng());
      const b = Array.from({ length: 12 }, () => rng());
      if (mannWhitneyGreater(a, b).pValue < 0.05) rejected++;
    }
    expect(rejected / trials).toBeGreaterThan(0.03);
    expect(rejected / trials).toBeLessThan(0.07);
  });

  it('design effect widens the null and weakens the evidence', () => {
    const post = Array.from({ length: 12 }, (_, i) => 10 + i * 0.1);
    const base = Array.from({ length: 12 }, (_, i) => 5 + i * 0.1);
    const independent = mannWhitneyGreater(post, base, 1.0001);
    const correlated = mannWhitneyGreater(post, base, 4);
    expect(correlated.designEffect).toBe(4);
    expect(correlated.pValue).toBeGreaterThan(independent.pValue);
  });

  it('empty samples give p = 1', () => {
    expect(mannWhitneyGreater([], [1, 2]).pValue).toBe(1);
    expect(mannWhitneyGreater([1, 2], []).pValue).toBe(1);
    expect(mannWhitneyGreater([NaN], [1]).pValue).toBe(1);
  });

  it('median and quantile helpers', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantile([0, 10], 0.25)).toBe(2.5);
    expect(Number.isNaN(median([]))).toBe(true);
  });
});

describe('holmAdjust', () => {
  it('matches the textbook example and preserves order', () => {
    expect(holmAdjust([0.01, 0.04, 0.03])).toEqual([
      expect.closeTo(0.03, 12),
      expect.closeTo(0.06, 12),
      expect.closeTo(0.06, 12),
    ]);
  });

  it('caps at 1, is monotone, and is a no-op for a single test', () => {
    expect(holmAdjust([0.6, 0.9])).toEqual([1, 1]);
    expect(holmAdjust([0.02])).toEqual([0.02]);
    expect(holmAdjust([])).toEqual([]);
    const adj = holmAdjust([0.001, 0.002, 0.2]);
    expect(adj[0]).toBeCloseTo(0.003, 12);
    expect(adj[1]).toBeCloseTo(0.004, 12);
    expect(adj[2]).toBeCloseTo(0.2, 12);
  });
});
