/**
 * Small seeded random helpers. Used by tests, the clean-week simulation and the
 * offline tuning demo so synthetic data is reproducible.
 */
export type Rng = () => number;

/** mulberry32 PRNG. Returns uniform numbers in [0, 1). */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sampleNormal(rng: Rng): number {
  let u = 0;
  while (u === 0) u = rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function samplePoisson(rng: Rng, lambda: number): number {
  if (lambda <= 0) return 0;
  if (lambda > 60) {
    return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * sampleNormal(rng)));
  }
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng();
  } while (p > limit);
  return k - 1;
}

/** Marsaglia-Tsang gamma sampler (shape > 0, scale > 0). */
export function sampleGamma(rng: Rng, shape: number, scale = 1): number {
  if (shape < 1) {
    const u = rng() || 1e-12;
    return sampleGamma(rng, shape + 1, scale) * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number;
    let v: number;
    do {
      x = sampleNormal(rng);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = rng();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v * scale;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) {
      return d * v * scale;
    }
  }
}

/**
 * Negative binomial sample with the given mean and dispersion phi = var / mean
 * (phi >= 1). Implemented as a gamma-Poisson mixture.
 */
export function sampleNegativeBinomial(
  rng: Rng,
  mean: number,
  dispersion: number,
): number {
  if (dispersion <= 1.0001 || mean <= 0) {
    return samplePoisson(rng, mean);
  }
  // var = mean + mean^2 / r  =>  r = mean / (phi - 1)
  const r = mean / (dispersion - 1);
  const lambda = sampleGamma(rng, r, mean / r);
  return samplePoisson(rng, lambda);
}
