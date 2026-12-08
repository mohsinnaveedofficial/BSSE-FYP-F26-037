import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { ErrorGroupingService } from '../../analyzer/error-grouping.service';
import { NoiseFilter } from '../../fingerprint/noise-filter';
import { LokiLogEntry } from '../../telemetry/loki-client.service';
import { DetectorConfig } from '../detector-config';
import { WindowData } from '../detection.types';

/** result.json written by bench/scripts/run_bench.py (only the fields used here). */
export interface BenchResult {
  scenario_id: string;
  app: string;
  fault_type: string;
  scenario_type: string;
  difficulty?: string;
  expected_detection: boolean;
  expected_action?: string;
  detected: boolean;
  detection_latency_s: number | null;
  deploy_at: string;
  completed_at: string;
}

interface PromMatrix {
  data?: {
    result?: Array<{
      metric?: Record<string, string>;
      values?: Array<[number, string]>;
    }>;
  };
}

interface LokiStreams {
  data?: {
    result?: Array<{
      stream?: Record<string, string>;
      values?: Array<[string, string]>;
    }>;
  };
}

export interface ReplayScenario {
  id: string;
  result: BenchResult;
  deployMs: number;
  /** First and last instant covered by the telemetry snapshots. */
  startMs: number;
  endMs: number;
  lines: Array<LokiLogEntry & { ms: number }>;
  /** Counter increments, one per sample interval, with the series labels. */
  requestDeltas: Array<{ ms: number; value: number; status: string }>;
  /** Times at which a request counter went backwards (process restart). */
  counterResets: number[];
  latency: Array<{ ms: number; value: number }>;
  latencyBuckets: Array<{
    upperBound: string;
    samples: Array<{ ms: number; value: number }>;
  }>;
  /**
   * Scrape liveness (`up`) samples, one per scrape. Absent in snapshots taken
   * before `up` was recorded, in which case no target-down evidence exists.
   */
  upSamples?: Array<{ ms: number; value: number }> | null;
}

/** Snapshot step used by run_bench.py for the Prometheus range queries. */
const SNAPSHOT_STEP_SECONDS = 5;

const CRASH_LINE =
  /uncaughtException|unhandledRejection|FATAL ERROR|heap out of memory|OOMKilled|Segmentation fault|SIGSEGV|SIGKILL|exited with code [1-9]|exit code [1-9]|process exited|worker died|Killed process/i;

/** Load every scenario under <results>/scenarios that has telemetry snapshots. */
export function loadRun(resultsDir: string): {
  scenarios: ReplayScenario[];
  skipped: string[];
} {
  const root = join(resultsDir, 'scenarios');
  const scenarios: ReplayScenario[] = [];
  const skipped: string[] = [];
  if (!existsSync(root)) {
    throw new Error(`No scenarios directory in ${resultsDir}`);
  }
  for (const name of readdirSync(root).sort()) {
    const dir = join(root, name);
    if (!statSync(dir).isDirectory()) continue;
    try {
      const scenario = loadScenario(dir);
      if (scenario) scenarios.push(scenario);
      else skipped.push(`${name}: missing result or snapshot files`);
    } catch (error) {
      skipped.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { scenarios, skipped };
}

export function loadScenario(dir: string): ReplayScenario | null {
  const resultPath = join(dir, 'result.json');
  const lokiPath = join(dir, 'loki_snapshot.json');
  const promPath = join(dir, 'prometheus_snapshot.json');
  if (![resultPath, lokiPath, promPath].every(existsSync)) return null;

  const result = JSON.parse(readFileSync(resultPath, 'utf8')) as BenchResult;
  const loki = JSON.parse(readFileSync(lokiPath, 'utf8')) as LokiStreams;
  const prom = JSON.parse(readFileSync(promPath, 'utf8')) as Record<string, PromMatrix>;

  const lines: ReplayScenario['lines'] = [];
  for (const s of loki.data?.result ?? []) {
    for (const [ns, line] of s.values ?? []) {
      lines.push({
        timestamp: ns,
        line,
        stream: s.stream ?? {},
        ms: Number(BigInt(ns) / 1_000_000n),
      });
    }
  }
  lines.sort((a, b) => a.ms - b.ms);

  const requestDeltas: ReplayScenario['requestDeltas'] = [];
  const counterResets: number[] = [];
  for (const series of prom.http_requests_total?.data?.result ?? []) {
    const status = series.metric?.status_code ?? '';
    let prev: number | null = null;
    for (const [t, raw] of series.values ?? []) {
      const v = parseFloat(raw);
      if (!Number.isFinite(v)) continue;
      const ms = t * 1000;
      if (prev !== null) {
        if (v < prev) {
          counterResets.push(ms);
          requestDeltas.push({ ms, value: v, status });
        } else if (v > prev) {
          requestDeltas.push({ ms, value: v - prev, status });
        }
      }
      prev = v;
    }
  }

  const latency: ReplayScenario['latency'] = [];
  for (const series of prom.http_p95_latency?.data?.result ?? []) {
    for (const [t, raw] of series.values ?? []) {
      const v = parseFloat(raw);
      if (Number.isFinite(v)) latency.push({ ms: t * 1000, value: v });
    }
  }
  latency.sort((a, b) => a.ms - b.ms);
  const latencyBuckets: ReplayScenario['latencyBuckets'] = [];
  for (const series of prom.http_latency_buckets?.data?.result ?? []) {
    const upperBound = series.metric?.le;
    if (!upperBound) continue;
    latencyBuckets.push({
      upperBound,
      samples: (series.values ?? [])
        .map(([t, raw]) => ({ ms: t * 1000, value: parseFloat(raw) }))
        .filter((sample) => Number.isFinite(sample.value)),
    });
  }

  const upSeries = prom.up?.data?.result ?? [];
  const upSamples: Array<{ ms: number; value: number }> | null = upSeries.length
    ? upSeries.flatMap((series) =>
      (series.values ?? [])
        .map(([t, raw]) => ({ ms: t * 1000, value: parseFloat(raw) }))
        .filter((sample) => Number.isFinite(sample.value)),
    )
    : null;

  const times = [
    ...lines.map((l) => l.ms),
    ...requestDeltas.map((r) => r.ms),
    ...latency.map((l) => l.ms),
    ...latencyBuckets.flatMap((b) => b.samples.map((s) => s.ms)),
  ];
  const deployMs = Date.parse(result.deploy_at);
  const endFromResult = Date.parse(result.completed_at);
  return {
    id: result.scenario_id ?? dir,
    result,
    deployMs,
    startMs: times.length ? Math.min(...times, deployMs) : deployMs,
    endMs: Math.max(
      times.length ? Math.max(...times) : deployMs,
      Number.isFinite(endFromResult) ? endFromResult : 0,
    ),
    lines,
    requestDeltas,
    counterResets: counterResets.sort((a, b) => a - b),
    latency,
    latencyBuckets,
    upSamples,
  };
}

/**
 * Turn raw snapshot data into the WindowData the live detector consumes, so
 * replay exercises exactly the same decision code. Error events are the log
 * lines the fingerprinter classifies as errors and the noise filter keeps.
 */
export function buildWindow(
  scenario: ReplayScenario,
  label: string,
  startMs: number,
  endMs: number,
  cfg: DetectorConfig,
  grouping: ErrorGroupingService,
  noise: NoiseFilter,
  options: { includeCrashes: boolean },
): WindowData {
  const step = cfg.windows.stepSeconds;
  const n = Math.max(0, Math.floor((endMs - startMs) / 1000 / step + 1e-9));
  const bucketOf = (ms: number): number =>
    Math.ceil((ms - startMs) / 1000 / step - 1e-9) - 1;

  const errorLogs = new Array<number>(n).fill(0);
  const requests = new Array<number>(n).fill(0);
  const errors5xx = new Array<number>(n).fill(0);
  const latencyBuckets = scenario.latencyBuckets.map((series) => ({
    upperBound: series.upperBound,
    counts: new Array<number>(n).fill(0),
  }));
  for (const series of scenario.latencyBuckets) {
    const target = latencyBuckets.find((bucket) => bucket.upperBound === series.upperBound);
    if (!target) continue;
    for (const sample of series.samples) {
      if (sample.ms <= startMs || sample.ms > endMs) continue;
      const idx = bucketOf(sample.ms);
      if (idx >= 0 && idx < n) target.counts[idx] += sample.value;
    }
  }

  const windowLines = scenario.lines.filter((l) => l.ms > startMs && l.ms <= endMs);
  for (const entry of grouping.joinMultilineEntries(windowLines)) {
    const ms = (entry as LokiLogEntry & { ms?: number }).ms ?? windowLines[0]?.ms ?? startMs;
    const parsed = grouping.parseLogEntry(entry.line, { noise });
    if (!parsed || parsed.ignoredBy) continue;
    const idx = bucketOf(ms);
    if (idx >= 0 && idx < n) errorLogs[idx] += 1;
  }

  let haveRequests = false;
  for (const d of scenario.requestDeltas) {
    if (d.ms <= startMs || d.ms > endMs) continue;
    haveRequests = true;
    const idx = bucketOf(d.ms);
    if (idx < 0 || idx >= n) continue;
    requests[idx] += d.value;
    if (d.status.startsWith('5')) errors5xx[idx] += d.value;
  }

  let crashes: number | null = null;
  let crashSeconds = (endMs - startMs) / 1000;
  let targetDownSeconds: number | null = null;
  if (options.includeCrashes) {
    const crashStart = startMs + cfg.windows.crashGraceSeconds * 1000;
    crashSeconds = Math.max(0, (endMs - crashStart) / 1000);
    const fromLogs = scenario.lines.filter(
      (l) => l.ms > crashStart && l.ms <= endMs && CRASH_LINE.test(l.line),
    ).length;
    const resets = scenario.counterResets.filter(
      (t) => t > crashStart && t <= endMs,
    ).length;
    crashes = Math.max(fromLogs, resets);
    if (scenario.upSamples) {
      const downScrapes = scenario.upSamples.filter(
        (s) => s.ms > crashStart && s.ms <= endMs && s.value === 0,
      ).length;
      targetDownSeconds = downScrapes * SNAPSHOT_STEP_SECONDS;
    }
  }

  return {
    label,
    startMs,
    endMs,
    stepSeconds: step,
    errorLogs,
    requests: haveRequests ? requests : null,
    errors5xx: haveRequests ? errors5xx : null,
    latencyBuckets: latencyBuckets.length ? latencyBuckets : null,
    crashes,
    crashSeconds,
    targetDownSeconds,
  };
}

/** Crash events in a window, same sources as the live detector. */
export function countCrashes(
  scenario: ReplayScenario,
  startMs: number,
  endMs: number,
): number {
  const fromLogs = scenario.lines.filter(
    (l) => l.ms > startMs && l.ms <= endMs && CRASH_LINE.test(l.line),
  ).length;
  const resets = scenario.counterResets.filter((t) => t > startMs && t <= endMs).length;
  return Math.max(fromLogs, resets);
}
