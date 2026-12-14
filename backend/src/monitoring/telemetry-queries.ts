import type { MatrixSeries } from '../incidents/telemetry/series';
import {
  MAX_LOKI_LABELS,
  MAX_LOKI_LABEL_VALUE_LENGTH,
  escapeLabelValue,
  hasControlCharacter,
  isValidPrometheusJob,
  lokiSelector,
} from '../incidents/telemetry/telemetry-scope';

// Shared with detection: one definition of a safe job and label scope.
export {
  MAX_LOKI_LABELS,
  MAX_LOKI_LABEL_VALUE_LENGTH,
  escapeLabelValue,
  hasControlCharacter,
  isValidPrometheusJob,
  lokiSelector,
};

/**
 * Fixed query allow-list for the monitoring page. Every query is built here
 * from the project's own job or labels. The client never sends PromQL or LogQL.
 */

export const METRIC_RANGES = {
  '15m': { rangeSeconds: 15 * 60, requestedStepSeconds: 15 },
  '1h': { rangeSeconds: 60 * 60, requestedStepSeconds: 60 },
  '6h': { rangeSeconds: 6 * 60 * 60, requestedStepSeconds: 300 },
  '24h': { rangeSeconds: 24 * 60 * 60, requestedStepSeconds: 900 },
} as const;

export type MetricRange = keyof typeof METRIC_RANGES;
export const METRIC_RANGE_VALUES = Object.keys(METRIC_RANGES) as MetricRange[];
export const DEFAULT_METRIC_RANGE: MetricRange = '1h';

export const MIN_STEP_SECONDS = 15;
export const MAX_STEP_SECONDS = 3600;
/** The step is raised until a range has at most this many points. */
export const MAX_POINTS = 240;

/** Rate windows are four steps wide, but never shorter than two minutes or longer than an hour. */
const MIN_RATE_WINDOW_SECONDS = 120;
const MAX_RATE_WINDOW_SECONDS = 3600;

export interface RangePlan {
  range: MetricRange;
  rangeSeconds: number;
  stepSeconds: number;
  windowSeconds: number;
}

/** Clamps a step to the allowed bounds and to the point limit. */
export function clampStep(
  rangeSeconds: number,
  requestedStepSeconds: number,
): number {
  const minForPointLimit = Math.ceil(rangeSeconds / MAX_POINTS);
  const raised = Math.max(
    requestedStepSeconds,
    minForPointLimit,
    MIN_STEP_SECONDS,
  );
  return Math.min(MAX_STEP_SECONDS, Math.round(raised));
}

/** Plan for a range value. Returns null for a value outside the allow-list. */
export function planRange(value: string): RangePlan | null {
  if (!Object.prototype.hasOwnProperty.call(METRIC_RANGES, value)) return null;
  const range = value as MetricRange;
  const { rangeSeconds, requestedStepSeconds } = METRIC_RANGES[range];
  const stepSeconds = clampStep(rangeSeconds, requestedStepSeconds);
  const windowSeconds = Math.min(
    MAX_RATE_WINDOW_SECONDS,
    Math.max(MIN_RATE_WINDOW_SECONDS, stepSeconds * 4),
  );
  return { range, rangeSeconds, stepSeconds, windowSeconds };
}

export interface TimeGrid {
  /** Unix seconds of the first point. Aligned to the step. */
  startSec: number;
  /** Unix seconds of the last point. Aligned to the step. */
  endSec: number;
  stepSeconds: number;
  /** Number of points, both ends included. */
  length: number;
}

/** Grid that ends at the step boundary at or before `nowMs`. */
export function gridFor(nowMs: number, plan: RangePlan): TimeGrid {
  const step = plan.stepSeconds;
  const endSec = Math.floor(nowMs / 1000 / step) * step;
  const steps = Math.floor(plan.rangeSeconds / step);
  return {
    startSec: endSec - steps * step,
    endSec,
    stepSeconds: step,
    length: steps + 1,
  };
}

/** Unix-second timestamp of grid point `index`. */
export function timeAt(grid: TimeGrid, index: number): number {
  return grid.startSec + index * grid.stepSeconds;
}

/**
 * Prometheus selectors for one job. Each query is a fixed template with one
 * window and one job. The share of 5xx responses is computed from the two
 * rate series, so no division happens inside PromQL.
 */
export function buildPrometheusQueries(job: string, windowSeconds: number) {
  const selector = `job="${escapeLabelValue(job)}"`;
  return {
    requestRate: `sum(rate(http_requests_total{${selector}}[${windowSeconds}s]))`,
    serverErrorRate: `sum(rate(http_requests_total{${selector}, status_code=~"5.."}[${windowSeconds}s]))`,
    p95Seconds: `histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket{${selector}}[${windowSeconds}s])))`,
    targetUp: `min(up{${selector}})`,
  } as const;
}

export type PrometheusQueryName = keyof ReturnType<
  typeof buildPrometheusQueries
>;

/** Log lines at error level, for the error-log panel. */
export function buildErrorLogQuery(selector: string): string {
  return `${selector} | json | level="error"`;
}

/** Error lines per step, for the error-rate chart. */
export function buildErrorCountQuery(
  selector: string,
  stepSeconds: number,
): string {
  return `sum(count_over_time(${selector} | json | level="error" [${stepSeconds}s]))`;
}

/**
 * Maps a matrix result onto the grid. A sample is placed at the nearest grid
 * point. Non-finite samples (NaN, Inf) and points with no sample are null.
 * When several series remain, the largest value at a point is used.
 */
export function seriesOnGrid(
  series: MatrixSeries[],
  grid: TimeGrid,
): Array<number | null> {
  const out = new Array<number | null>(grid.length).fill(null);
  for (const s of series) {
    for (const [t, v] of s.values) {
      if (!Number.isFinite(v)) continue;
      const index = Math.round((t - grid.startSec) / grid.stepSeconds);
      if (index < 0 || index >= grid.length) continue;
      const current = out[index];
      out[index] = current === null ? v : Math.max(current, v);
    }
  }
  return out;
}

/** Share of 5xx responses, or null when there was no traffic at that point. */
export function serverErrorShare(
  requestRate: Array<number | null>,
  serverErrorRate: Array<number | null>,
): Array<number | null> {
  return requestRate.map((total, i) => {
    if (total === null || total <= 0) return null;
    return (serverErrorRate[i] ?? 0) / total;
  });
}

/** Clamps a requested limit into [1, max]. Missing or non-finite values use the default. */
export function clampLimit(
  value: unknown,
  fallback: number,
  max: number,
): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(1, Math.trunc(n)));
}
