import { ErrorGroupSummary } from '../entities/incident.entity';
import { HistogramBucketSeries, WindowData } from './detection.types';
import {
  Rng,
  sampleNegativeBinomial,
  sampleNormal,
  samplePoisson,
} from './stats/random';

/** Synthetic window generator shared by the detection tests. */
export interface WindowSpec {
  label?: string;
  startMs?: number;
  seconds?: number;
  stepSeconds?: number;
  /** Mean requests per second. */
  rps?: number;
  /** Error log events per request. */
  errorLogRate?: number;
  /** Share of requests answered with 5xx. */
  share5xx?: number;
  /** Variance/mean of per-bucket error counts (1 = Poisson). */
  dispersion?: number;
  /** Representative request latency in seconds, and log-scale spread. */
  latencyMedian?: number;
  latencySigma?: number;
  crashes?: number | null;
  /** Drop request/5xx metrics (Prometheus unavailable). */
  noHttpMetrics?: boolean;
  noLatency?: boolean;
  /** Per-bucket multiplier of the error rate, to shape onset/ramp. */
  shape?: (bucket: number, buckets: number) => number;
}

const HISTOGRAM_BOUNDARIES = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5,
];

export function histogramFromLatencySamples(
  latencies: number[],
  requests: number[],
): HistogramBucketSeries[] {
  const boundaries = [...HISTOGRAM_BOUNDARIES, Number.POSITIVE_INFINITY];
  return boundaries.map((boundary) => ({
    upperBound: Number.isFinite(boundary) ? String(boundary) : '+Inf',
    counts: latencies.map((latency, i) =>
      latency <= boundary ? (requests[i] ?? 0) : 0,
    ),
  }));
}

export function makeWindow(spec: WindowSpec, rng: Rng): WindowData {
  const step = spec.stepSeconds ?? 30;
  const seconds = spec.seconds ?? 180;
  const n = Math.floor(seconds / step);
  const rps = spec.rps ?? 20;
  const disp = spec.dispersion ?? 1;
  const requests: number[] = [];
  const errorLogs: number[] = [];
  const errors5xx: number[] = [];
  const latency: number[] = [];
  let ar = 0;
  for (let i = 0; i < n; i++) {
    const factor = spec.shape ? spec.shape(i, n) : 1;
    const req = samplePoisson(rng, rps * step);
    requests.push(req);
    errorLogs.push(
      sampleNegativeBinomial(rng, req * (spec.errorLogRate ?? 0.003) * factor, disp),
    );
    errors5xx.push(
      Math.min(
        req,
        sampleNegativeBinomial(rng, req * (spec.share5xx ?? 0.002) * factor, disp),
      ),
    );
    ar = 0.5 * ar + Math.sqrt(1 - 0.25) * sampleNormal(rng);
    latency.push(
      (spec.latencyMedian ?? 0.05) *
      Math.exp((spec.latencySigma ?? 0.1) * ar) *
      (spec.shape ? 1 : 1),
    );
  }
  const startMs = spec.startMs ?? 0;
  return {
    label: spec.label ?? 'w',
    startMs,
    endMs: startMs + seconds * 1000,
    stepSeconds: step,
    errorLogs,
    requests: spec.noHttpMetrics ? null : requests,
    errors5xx: spec.noHttpMetrics ? null : errors5xx,
    latencyBuckets: spec.noLatency
      ? null
      : histogramFromLatencySamples(latency, requests),
    crashes: spec.crashes === undefined ? 0 : spec.crashes,
    crashSeconds: Math.max(0, seconds - 30),
  };
}

/* -------------------------------------------------------------------------- */
/* Loki / Prometheus doubles                                                   */
/* -------------------------------------------------------------------------- */

export interface TelemetryScenario {
  /** Windows starting at or after this instant are "post-deploy". */
  postStartMs: number;
  baseErrors?: number;
  postErrors?: number;
  baseRequests?: number;
  postRequests?: number;
  base5xx?: number;
  post5xx?: number;
  baseLatency?: number;
  postLatency?: number;
  postLines?: string[];
  baseLines?: string[];
  crashes?: number;
  oomPost?: number;
  dependencyPost?: number;
  versions?: Record<string, number>;
  routes5xxPost?: Record<string, number>;
}

/** Per-bucket values of a series are scenario constants, post or baseline. */
export function createTelemetryMocks(s: TelemetryScenario) {
  const isPost = (start: Date) => start.getTime() >= s.postStartMs;
  const latencyHistogram = (
    start: Date,
    end: Date,
    step: number,
    latency: number,
  ) => {
    const boundaries = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];
    return [...boundaries, Number.POSITIVE_INFINITY].map((boundary) => {
      const upperBound = Number.isFinite(boundary) ? String(boundary) : '+Inf';
      const values: Array<[number, number]> = [];
      for (
        let t = start.getTime() / 1000;
        t <= end.getTime() / 1000 + 1e-6;
        t += step
      ) {
        values.push([
          t,
          latency <= boundary ? 100 * Math.max(1, 60 / step) : 0,
        ]);
      }
      return { metric: { le: upperBound }, values };
    });
  };
  const series = (
    start: Date,
    end: Date,
    step: number,
    value: number,
    labels: Record<string, string> = {},
  ) => {
    const values: Array<[number, number]> = [];
    for (let t = start.getTime() / 1000; t <= end.getTime() / 1000 + 1e-6; t += step) {
      values.push([t, value]);
    }
    return [{ metric: labels, values }];
  };

  const loki = {
    queryRange: jest.fn(
      async (_q: string, start: Date, _end: Date) =>
        (isPost(start) ? (s.postLines ?? []) : (s.baseLines ?? [])).map((line, i) => ({
          timestamp: String(start.getTime() * 1_000_000 + i),
          line,
          stream: { app: 'nest-demo' },
        })),
    ),
    queryMetricRange: jest.fn(async (_q: string, start: Date, end: Date, step: number) =>
      series(start, end, step, isPost(start) ? (s.postErrors ?? 0) : (s.baseErrors ?? 0)),
    ),
    queryInstant: jest.fn(async (q: string) =>
      q.includes('by (version)')
        ? Object.entries(s.versions ?? {}).map(([version, value]) => ({ metric: { version }, value }))
        : [],
    ),
    queryScalar: jest.fn(async (q: string, at: Date) => {
      const post = at.getTime() > s.postStartMs;
      if (q.includes('OOMKilled|heap')) return post ? (s.oomPost ?? 0) : 0;
      if (q.includes('ETIMEDOUT|ECONNREFUSED')) return post ? (s.dependencyPost ?? 0) : 0;
      if (q.includes('uncaughtException')) return post ? (s.crashes ?? 0) : 0;
      return 0;
    }),
  };

  const prom = {
    queryRange: jest.fn(async (q: string, start: Date, end: Date, step: number) => {
      const post = isPost(start);
      if (q.includes('http_request_duration_seconds_bucket')) {
        return latencyHistogram(
          start,
          end,
          step,
          post ? (s.postLatency ?? 0.05) : (s.baseLatency ?? 0.05),
        );
      }
      if (q.includes('status_code=~"5..')) {
        return series(start, end, step, post ? (s.post5xx ?? 0) : (s.base5xx ?? 0));
      }
      return series(start, end, step, post ? (s.postRequests ?? 100) : (s.baseRequests ?? 100));
    }),
    queryScalar: jest.fn(async (q: string, at: Date) => {
      if (q.includes('process_start_time_seconds')) {
        return at.getTime() > s.postStartMs ? (s.crashes ?? 0) : 0;
      }
      return 0;
    }),
    queryVector: jest.fn(async (q: string, at: Date) => {
      if (!q.includes('by (route)')) return [];
      const post = at.getTime() > s.postStartMs;
      return post
        ? Object.entries(s.routes5xxPost ?? {}).map(([route, value]) => ({ metric: { route }, value }))
        : [];
    }),
  };
  return { loki, prom };
}

export function group(
  fingerprint: string,
  count: number,
  isNew: boolean,
  message = 'boom',
): ErrorGroupSummary {
  return {
    fingerprint,
    count,
    message,
    isNew,
    topFrame: { file: 'src/orders/orders.controller.ts', function: 'OrdersController.findOne' },
  };
}
