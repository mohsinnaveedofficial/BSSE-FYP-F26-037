/** A numeric time series as returned by Loki/Prometheus range queries. */
export interface MatrixSeries {
  metric: Record<string, string>;
  /** [unix seconds, value]; NaN and Inf samples are kept as non-finite numbers. */
  values: Array<[number, number]>;
}

export interface VectorSample {
  metric: Record<string, string>;
  value: number;
}

interface RawMatrixResult {
  metric?: Record<string, string>;
  values?: Array<[number, string]>;
}

export function parseMatrix(result: unknown): MatrixSeries[] {
  if (!Array.isArray(result)) return [];
  return (result as RawMatrixResult[]).map((r) => ({
    metric: r.metric ?? {},
    values: (r.values ?? []).map(([t, v]) => [Number(t), parseFloat(v)] as [number, number]),
  }));
}

interface RawVectorResult {
  metric?: Record<string, string>;
  value?: [number, string];
}

export function parseVector(result: unknown): VectorSample[] {
  if (!Array.isArray(result)) return [];
  return (result as RawVectorResult[])
    .filter((r) => Array.isArray(r.value))
    .map((r) => ({
      metric: r.metric ?? {},
      value: parseFloat(r.value![1]),
    }));
}

/**
 * Sum all series into fixed buckets covering (startSec, endSec]. A sample at
 * time t belongs to bucket ceil((t - startSec) / step) - 1. Missing buckets
 * are 0 (an empty Loki/Prometheus result means "no events").
 */
export function sumIntoBuckets(
  series: MatrixSeries[],
  startSec: number,
  endSec: number,
  stepSeconds: number,
): number[] {
  const n = Math.max(0, Math.floor((endSec - startSec) / stepSeconds + 1e-9));
  const buckets = new Array<number>(n).fill(0);
  for (const s of series) {
    for (const [t, v] of s.values) {
      if (!Number.isFinite(v) || t <= startSec) continue;
      const idx = Math.ceil((t - startSec) / stepSeconds - 1e-9) - 1;
      if (idx >= 0 && idx < n) buckets[idx] += v;
    }
  }
  return buckets;
}

/** Finite sample values of the first series, in time order. */
export function samplesOf(series: MatrixSeries[]): number[] {
  const merged = new Map<number, number>();
  for (const s of series) {
    for (const [t, v] of s.values) {
      if (Number.isFinite(v)) merged.set(t, Math.max(merged.get(t) ?? v, v));
    }
  }
  return [...merged.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
}
