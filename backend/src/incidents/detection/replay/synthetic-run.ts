import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import {
  Rng,
  createRng,
  sampleGamma,
  sampleNormal,
  samplePoisson,
} from '../stats/random';

/**
 * Writes a synthetic run in the exact layout of bench/results/<run_id>/
 * (scenarios/<id>/{result.json, loki_snapshot.json, prometheus_snapshot.json}).
 *
 * It exists for tests and for `--demo` of the tuning command, so the command
 * can be tried without Docker. Numbers produced from it say nothing about
 * real recall; they only show how the tool behaves.
 */
export type SyntheticKind =
  | 'clean'
  | 'bursty-clean'
  | 'health-noise'
  | 'null-deref'
  | 'unhandled-exception'
  | 'error-rate'
  | 'crash-loop'
  | 'latency-2.5x'
  | 'latency-1.3x'
  | 'memory-leak'
  | 'infra-dependency'
  | 'low-traffic-crash';

interface KindSpec {
  faultType: string;
  scenarioType: string;
  expected: boolean;
}

const KINDS: Record<SyntheticKind, KindSpec> = {
  clean: { faultType: 'none', scenarioType: 'decoy', expected: false },
  'bursty-clean': { faultType: 'none', scenarioType: 'decoy', expected: false },
  'health-noise': { faultType: 'none', scenarioType: 'decoy', expected: false },
  'null-deref': { faultType: 'null_deref', scenarioType: 'plain_fault', expected: true },
  'unhandled-exception': { faultType: 'unhandled_exception', scenarioType: 'plain_fault', expected: true },
  'error-rate': { faultType: 'silent_wrong_output', scenarioType: 'plain_fault', expected: true },
  'crash-loop': { faultType: 'config_env_error', scenarioType: 'plain_fault', expected: true },
  'latency-2.5x': { faultType: 'latency_regression', scenarioType: 'plain_fault', expected: true },
  'latency-1.3x': { faultType: 'latency_regression', scenarioType: 'plain_fault', expected: true },
  'memory-leak': { faultType: 'memory_leak', scenarioType: 'plain_fault', expected: true },
  'infra-dependency': { faultType: 'infrastructure', scenarioType: 'infrastructure', expected: true },
  'low-traffic-crash': { faultType: 'unhandled_exception', scenarioType: 'plain_fault', expected: true },
};

export interface SyntheticOptions {
  seed?: number;
  baselineSeconds?: number;
  postSeconds?: number;
  rps?: number;
  kinds?: SyntheticKind[];
  /** Repeat each kind this many times with different seeds. */
  repeats?: number;
}

const ROUTES = [
  { route: '/orders', weight: 20 },
  { route: '/orders/:id', weight: 25 },
  { route: '/users', weight: 20 },
  { route: '/users/:id', weight: 25 },
  { route: '/health', weight: 10 },
];
const TICK = 5;

export function writeSyntheticRun(dir: string, options: SyntheticOptions = {}): string[] {
  const kinds =
    options.kinds ??
    (Object.keys(KINDS) as SyntheticKind[]);
  const repeats = options.repeats ?? 1;
  const ids: string[] = [];
  let index = 0;
  for (let r = 0; r < repeats; r++) {
    for (const kind of kinds) {
      const id = `syn-${kind}-${r + 1}`;
      writeScenario(join(dir, 'scenarios', id), id, kind, {
        seed: (options.seed ?? 7) * 1000 + index,
        baselineSeconds: options.baselineSeconds ?? 300,
        postSeconds: options.postSeconds ?? 300,
        rps: kind === 'low-traffic-crash' ? 0.6 : (options.rps ?? 8),
        deployMs: Date.UTC(2026, 0, 1, 12, 0, 0) + index * 3_600_000,
      });
      ids.push(id);
      index++;
    }
  }
  return ids;
}

interface Params {
  seed: number;
  baselineSeconds: number;
  postSeconds: number;
  rps: number;
  deployMs: number;
}

function writeScenario(dir: string, id: string, kind: SyntheticKind, p: Params): void {
  const rng = createRng(p.seed);
  const spec = KINDS[kind];
  const startMs = p.deployMs - p.baselineSeconds * 1000;
  const endMs = p.deployMs + p.postSeconds * 1000;

  const counters = new Map<string, number>();
  const series = new Map<string, Array<[number, string]>>();
  const logs: Array<[string, string]> = [];
  const latency: Array<[number, string]> = [];
  const latencyHistogram = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, Number.POSITIVE_INFINITY]
    .map((boundary) => ({
      metric: { le: Number.isFinite(boundary) ? String(boundary) : '+Inf' },
      values: [] as Array<[number, string]>,
      rolling: [] as number[],
    }));
  let ar = 0;
  let burst = 1;

  const weights = ROUTES.map((r) => r.weight);
  const pick = (): string => {
    const total = weights.reduce((s, w) => s + w, 0);
    let x = rng() * total;
    for (let i = 0; i < ROUTES.length; i++) {
      x -= weights[i];
      if (x <= 0) return ROUTES[i].route;
    }
    return ROUTES[0].route;
  };

  const crashAt = new Set<number>();
  if (kind === 'crash-loop') [15, 45, 80].forEach((s) => crashAt.add(p.deployMs + s * 1000));
  if (kind === 'low-traffic-crash') [20, 50].forEach((s) => crashAt.add(p.deployMs + s * 1000));

  for (let t = startMs; t <= endMs; t += TICK * 1000) {
    const post = t > p.deployMs;
    const sincePost = post ? (t - p.deployMs) / 1000 : 0;
    if (Math.floor((t - startMs) / 1000) % 30 === 0) {
      burst = kind === 'bursty-clean' ? sampleGamma(rng, 0.8, 1.25) : 1;
    }

    // Crash: the process restarts, counters go back to zero.
    for (const c of crashAt) {
      if (c > t - TICK * 1000 && c <= t) {
        counters.clear();
        logs.push([ns(c), line(rng, { level: 60, msg: 'process exited with code 1 (uncaughtException)', time: c })]);
        logs.push([ns(c + 1), line(rng, { level: 50, msg: 'Unhandled exception: Cannot read properties of undefined (reading \'pool\')', time: c + 1, err: { message: "Cannot read properties of undefined (reading 'pool')", stack: stack('TypeError', "Cannot read properties of undefined (reading 'pool')", 'DbService.connect', 'src/db/db.service.ts', 41) } })]);
      }
    }

    const n = samplePoisson(rng, p.rps * TICK * burst);
    for (let i = 0; i < n; i++) {
      const route = pick();
      let p5 = 0.002;
      let p4 = 0.05;
      if (route === '/health') {
        p5 = 0;
        p4 = 0;
      }
      if (post) {
        if (kind === 'null-deref' && route === '/orders/:id') p5 = 0.6;
        if (kind === 'unhandled-exception' && route === '/users/:id') p5 = 0.45;
        if (kind === 'error-rate' && route !== '/health') p5 = 0.06;
        if (kind === 'infra-dependency' && route !== '/health') p5 = 0.12;
        if (kind === 'low-traffic-crash') p5 = 0.002;
      }
      const u = rng();
      const status = u < p5 ? '500' : u < p5 + p4 ? '404' : '200';
      const key = `${route}|${status}`;
      counters.set(key, (counters.get(key) ?? 0) + 1);
      if (status === '500') {
        logs.push([ns(t - Math.floor(rng() * TICK * 1000)), errorLine(rng, kind, post, route, t)]);
      }
    }

    // Health-check errors: noise that must be ignored, bigger after the deploy.
    if (kind === 'health-noise' || (kind === 'clean' && rng() < 0.02)) {
      const k = post ? 3 : 1;
      for (let i = 0; i < samplePoisson(rng, k * 0.5); i++) {
        logs.push([ns(t - 100 - i), line(rng, { level: 50, time: t, msg: 'readiness probe failed', url: '/healthz', statusCode: 503, err: { message: 'Redis ping timed out', stack: stack('Error', 'Redis ping timed out', 'HealthService.check', 'src/health/health.service.ts', 12) } })]);
      }
    }
    if (kind === 'infra-dependency' && post) {
      for (let i = 0; i < samplePoisson(rng, 3); i++) {
        logs.push([ns(t - 200 - i), line(rng, { level: 50, time: t, msg: 'connect ETIMEDOUT 10.0.0.9:5432', statusCode: 500, route: '/orders', err: { message: 'connect ETIMEDOUT 10.0.0.9:5432', stack: stack('Error', 'connect ETIMEDOUT 10.0.0.9:5432', 'Pool.connect', 'src/db/pool.ts', 8) } })]);
      }
    }
    // chatter that is not an error
    if (rng() < 0.5) logs.push([ns(t), line(rng, { level: 30, msg: 'request completed', time: t })]);

    for (const [key, value] of counters) {
      const [route, status] = key.split('|');
      const sKey = `${route}|${status}`;
      const list = series.get(sKey) ?? [];
      list.push([t / 1000, String(value)]);
      series.set(sKey, list);
    }

    // p95 latency: AR(1) noise around a level that the fault shifts.
    ar = 0.6 * ar + 0.8 * sampleNormal(rng);
    let level = 0.045;
    if (post) {
      if (kind === 'latency-2.5x') level *= 2.5;
      if (kind === 'latency-1.3x') level *= 1.3;
      if (kind === 'memory-leak') level *= 1 + Math.min(2.5, sincePost / 90);
      if (kind === 'infra-dependency') level *= 1.8;
    }
    const latencyValue = level * Math.exp(0.1 * ar);
    latency.push([t / 1000, String(latencyValue)]);
    for (const bucket of latencyHistogram) {
      const upperBound =
        bucket.metric.le === '+Inf' ? Number.POSITIVE_INFINITY : Number(bucket.metric.le);
      bucket.rolling.push(latencyValue <= upperBound ? n : 0);
      if (bucket.rolling.length > 12) bucket.rolling.shift();
      bucket.values.push([t / 1000, String(bucket.rolling.reduce((sum, count) => sum + count, 0))]);
    }
  }

  logs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const metricFor = (key: string) => {
    const [route, status] = key.split('|');
    return { __name__: 'http_requests_total', job: 'syn-app', method: 'GET', route, status_code: status };
  };
  const matrix = (result: unknown[]) => ({ status: 'success', data: { resultType: 'matrix', result } });

  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'loki_snapshot.json'),
    JSON.stringify({
      status: 'success',
      data: { resultType: 'streams', result: [{ stream: { app: 'syn-app' }, values: logs }] },
    }),
  );
  writeFileSync(
    join(dir, 'prometheus_snapshot.json'),
    JSON.stringify({
      http_requests_total: matrix(
        [...series.entries()].map(([key, values]) => ({ metric: metricFor(key), values })),
      ),
      http_5xx_rate: matrix([]),
      http_p95_latency: matrix([{ metric: {}, values: latency }]),
      http_latency_buckets: matrix(
        latencyHistogram.map(({ metric, values }) => ({ metric, values })),
      ),
    }),
  );
  writeFileSync(
    join(dir, 'result.json'),
    JSON.stringify(
      {
        scenario_id: id,
        app: 'syn-app',
        split: 'train',
        fault_type: spec.faultType,
        scenario_type: spec.scenarioType,
        difficulty: 'medium',
        expected_detection: spec.expected,
        expected_action: spec.faultType === 'infrastructure' ? 'not_code_change' : spec.expected ? 'code_change' : 'none',
        detected: false,
        detection_latency_s: null,
        deploy_at: new Date(p.deployMs).toISOString(),
        completed_at: new Date(endMs).toISOString(),
      },
      null,
      2,
    ),
  );
}

const ns = (ms: number): string => (BigInt(Math.round(ms)) * 1_000_000n).toString();

function line(_rng: Rng, body: Record<string, unknown>): string {
  return JSON.stringify(body);
}

function stack(type: string, message: string, fn: string, file: string, ln: number): string {
  return `${type}: ${message}\n    at ${fn} (/app/dist/${file.replace(/^src\//, '')}:${ln}:15)\n    at /app/node_modules/@nestjs/core/router/router-execution-context.js:46:28`;
}

function errorLine(rng: Rng, kind: SyntheticKind, post: boolean, route: string, t: number): string {
  // Baseline errors always carry the same, already-known fingerprint.
  const known = {
    level: 50,
    time: t,
    route,
    statusCode: 500,
    msg: 'Unhandled exception: Redis connection reset',
    err: {
      message: `Redis connection reset after ${Math.floor(rng() * 900)} ms`,
      stack: stack('Error', 'Redis connection reset', 'CacheService.get', 'src/cache/cache.service.ts', 33),
    },
  };
  if (!post) return JSON.stringify(known);
  if (kind === 'null-deref') {
    return JSON.stringify({
      level: 50, time: t, route, statusCode: 500,
      err: { message: "Cannot read properties of null (reading 'notes')", stack: stack('TypeError', "Cannot read properties of null (reading 'notes')", 'OrdersController.findOne', 'src/orders/orders.controller.ts', 27 + Math.floor(rng() * 1)) },
    });
  }
  if (kind === 'unhandled-exception') {
    return JSON.stringify({
      level: 50, time: t, route, statusCode: 500,
      err: { message: `Order ${Math.floor(rng() * 9000)} has invalid state`, stack: stack('Error', 'invalid state', 'UsersController.findOne', 'src/users/users.controller.ts', 19) },
    });
  }
  if (kind === 'infra-dependency') {
    return JSON.stringify({
      level: 50, time: t, route, statusCode: 500,
      err: { message: 'connect ETIMEDOUT 10.0.0.9:5432', stack: stack('Error', 'connect ETIMEDOUT 10.0.0.9:5432', 'Pool.connect', 'src/db/pool.ts', 8) },
    });
  }
  if (kind === 'error-rate') {
    return JSON.stringify({
      level: 50, time: t, route, statusCode: 500,
      err: { message: 'Unexpected token < in JSON at position 0', stack: stack('SyntaxError', 'Unexpected token < in JSON at position 0', 'PricingService.parse', 'src/pricing/pricing.service.ts', 58) },
    });
  }
  return JSON.stringify(known);
}
