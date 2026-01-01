import { ErrorGroupingService } from '../../analyzer/error-grouping.service';
import { NoiseFilter } from '../../fingerprint/noise-filter';
import { assessNewFingerprints, decide } from '../decision-engine';
import {
  DEFAULT_DETECTOR_CONFIG,
  DeepPartial,
  DetectorConfig,
  resolveDetectorConfig,
  validateDetectorConfig,
} from '../detector-config';
import { SignalName } from '../detection.types';
import { quantile } from '../stats/rank-tests';
import { ReplayScenario, buildWindow, countCrashes } from './snapshot-adapter';

export interface ReplayCheck {
  window: 'fast' | 'slow';
  minutes: number;
  /** Seconds from the deploy to the end of the evaluated window. */
  atSeconds: number;
  fired: boolean;
  path: string | null;
  severity: string;
  pending: SignalName[];
  nearMissSignals: string[];
}

export interface ReplayOutcome {
  scenarioId: string;
  faultType: string;
  scenarioType: string;
  expected: boolean;
  detected: boolean;
  /** Seconds from deploy to the end of the first firing window. */
  latencySeconds: number | null;
  checks: ReplayCheck[];
}

/**
 * Re-run the two post-deploy checks (fast, slow) on stored telemetry with the
 * given config. Same decide() as production. Assumptions are listed in
 * docs/DETECTION.md: no seasonal baseline (snapshots are minutes long), and
 * the crash reference rate is the baseline window's rate carried over the
 * configured crash look-back.
 */
export function replayScenario(
  scenario: ReplayScenario,
  cfg: DetectorConfig,
): ReplayOutcome {
  const grouping = new ErrorGroupingService();
  const noise = new NoiseFilter(cfg.noise);
  const checks: ReplayCheck[] = [];
  let pending: SignalName[] = [];
  let latency: number | null = null;

  const plan: Array<{ window: 'fast' | 'slow'; minutes: number }> = [
    { window: 'fast', minutes: cfg.windows.fastMinutes },
    { window: 'slow', minutes: cfg.windows.slowMinutes },
  ];

  for (const { window, minutes } of plan) {
    const postStart = scenario.deployMs;
    const postEnd = Math.min(scenario.deployMs + minutes * 60_000, scenario.endMs);
    if (postEnd - postStart < cfg.windows.stepSeconds * 1000) continue;
    // The slow window only adds information once it covers more than the fast one.
    if (
      window === 'slow' &&
      checks.length > 0 &&
      postEnd <= scenario.deployMs + checks[0].atSeconds * 1000 + 1000
    ) {
      continue;
    }

    const length = postEnd - postStart;
    const baseStart = Math.max(
      scenario.startMs,
      postStart - Math.round(length * cfg.windows.baselineMultiplier),
    );
    const post = buildWindow(scenario, 'post-deploy', postStart, postEnd, cfg, grouping, noise, {
      includeCrashes: true,
    });
    const baseline = buildWindow(scenario, 'pre-deploy', baseStart, postStart, cfg, grouping, noise, {
      includeCrashes: false,
    });

    const baselineCrashes = countCrashes(scenario, baseStart, postStart);
    const crashReference = {
      count: baselineCrashes,
      seconds: cfg.windows.crashLookbackHours * 3600,
    };

    const postLines = scenario.lines.filter((l) => l.ms > postStart && l.ms <= postEnd);
    const baseLines = scenario.lines.filter((l) => l.ms > baseStart && l.ms <= postStart);
    const grouped = grouping.groupErrorsDetailed(postLines, baseLines, {
      noise,
      parser: cfg.parser,
      fingerprintFrames: cfg.fingerprintFrames,
    });

    const decision = decide({
      cfg,
      mode: window === 'fast' ? 'RELEASE_FAST' : 'RELEASE_SLOW',
      post,
      baselines: baseline.endMs > baseline.startMs ? [baseline] : [],
      crashReference,
      newFingerprint: assessNewFingerprints(grouped.groups, cfg),
      previousPending: pending,
    });

    const atSeconds = (postEnd - postStart) / 1000;
    checks.push({
      window,
      minutes,
      atSeconds,
      fired: decision.fired,
      path: decision.path,
      severity: decision.severity,
      pending: decision.confirmation.pending,
      nearMissSignals: decision.nearMisses.map((n) => n.signal),
    });
    pending = decision.confirmation.pending;
    if (decision.fired) {
      latency = atSeconds;
      break;
    }
  }

  return {
    scenarioId: scenario.id,
    faultType: scenario.result.fault_type,
    scenarioType: scenario.result.scenario_type,
    expected: scenario.result.expected_detection,
    detected: latency !== null,
    latencySeconds: latency,
    checks,
  };
}

/* -------------------------------------------------------------------------- */

const CRASH_FAULTS = new Set([
  'unhandled_exception',
  'null_deref',
  'config_env_error',
  'bad_dependency_bump',
  'migration_break',
]);
const RATE_LATENCY_FAULTS = new Set([
  'latency_regression',
  'memory_leak',
  'silent_wrong_output',
]);

export interface ConfigMetrics {
  scenarios: number;
  positives: number;
  decoys: number;
  truePositives: number;
  falseNegatives: number;
  falseAlarms: number;
  recall: number | null;
  crashRecall: number | null;
  rateLatencyRecall: number | null;
  infraRecall: number | null;
  /** False alarms per decoy scenario. */
  falseAlarmRate: number | null;
  medianLatencySeconds: number | null;
  p90LatencySeconds: number | null;
  missed: string[];
  falseAlarmIds: string[];
}

const ratio = (num: number, den: number): number | null =>
  den > 0 ? num / den : null;

function percentile(values: number[], q: number): number | null {
  return values.length ? quantile(values, q) : null;
}

export function summarize(outcomes: ReplayOutcome[]): ConfigMetrics {
  const positives = outcomes.filter((o) => o.expected);
  const decoys = outcomes.filter((o) => !o.expected);
  const tp = positives.filter((o) => o.detected);
  const fp = decoys.filter((o) => o.detected);
  const group = (set: Set<string>) =>
    positives.filter((o) => set.has(o.faultType));
  const recallOf = (list: ReplayOutcome[]) =>
    ratio(list.filter((o) => o.detected).length, list.length);
  const latencies = tp
    .map((o) => o.latencySeconds)
    .filter((v): v is number => v !== null);
  return {
    scenarios: outcomes.length,
    positives: positives.length,
    decoys: decoys.length,
    truePositives: tp.length,
    falseNegatives: positives.length - tp.length,
    falseAlarms: fp.length,
    recall: ratio(tp.length, positives.length),
    crashRecall: recallOf(group(CRASH_FAULTS)),
    rateLatencyRecall: recallOf(group(RATE_LATENCY_FAULTS)),
    infraRecall: recallOf(positives.filter((o) => o.faultType === 'infrastructure')),
    falseAlarmRate: ratio(fp.length, decoys.length),
    medianLatencySeconds: percentile(latencies, 0.5),
    p90LatencySeconds: percentile(latencies, 0.9),
    missed: positives.filter((o) => !o.detected).map((o) => o.scenarioId),
    falseAlarmIds: fp.map((o) => o.scenarioId),
  };
}

/** Starting targets from docs/EVALUATION.md. */
export const TARGETS = {
  crashRecall: 0.9,
  rateLatencyRecall: 0.7,
  medianLatencySeconds: 120,
  falseAlarms: 0,
};

export function meetsTargets(m: ConfigMetrics): boolean {
  return (
    (m.crashRecall === null || m.crashRecall >= TARGETS.crashRecall) &&
    (m.rateLatencyRecall === null || m.rateLatencyRecall >= TARGETS.rateLatencyRecall) &&
    (m.medianLatencySeconds === null ||
      m.medianLatencySeconds <= TARGETS.medianLatencySeconds) &&
    m.falseAlarms <= TARGETS.falseAlarms
  );
}

/* -------------------------------------------------------------------------- */
/* Grid                                                                        */
/* -------------------------------------------------------------------------- */

export interface GridPoint {
  label: string;
  overrides: DeepPartial<DetectorConfig>;
}

function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split('.');
  let cursor = target;
  keys.slice(0, -1).forEach((k) => {
    const next = cursor[k];
    cursor[k] = next && typeof next === 'object' ? next : {};
    cursor = cursor[k] as Record<string, unknown>;
  });
  cursor[keys[keys.length - 1]] = value;
}

function getPath(source: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (acc, k) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined),
      source,
    );
}

function parseValue(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/**
 * "stats.alpha=0.01,0.001;guards.minRelativeIncrease=2,3" expands to the
 * cartesian product (4 points). The default config is always point zero.
 */
export function expandGrid(spec: string | undefined): GridPoint[] {
  const points: GridPoint[] = [{ label: 'default', overrides: {} }];
  if (!spec || !spec.trim()) return points;

  const axes = spec
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const eq = part.indexOf('=');
      if (eq < 1) throw new Error(`Bad grid axis "${part}", expected path=v1,v2`);
      const path = part.slice(0, eq).trim();
      const values = part
        .slice(eq + 1)
        .split(',')
        .map((v) => parseValue(v.trim()));
      if (getPath(DEFAULT_DETECTOR_CONFIG, path) === undefined) {
        throw new Error(`Unknown config path "${path}"`);
      }
      return { path, values };
    });

  let combos: Array<Array<[string, unknown]>> = [[]];
  for (const axis of axes) {
    combos = combos.flatMap((c) => axis.values.map((v) => [...c, [axis.path, v] as [string, unknown]]));
  }
  for (const combo of combos) {
    const overrides: Record<string, unknown> = {};
    for (const [path, value] of combo) setPath(overrides, path, value);
    points.push({
      label: combo.map(([p, v]) => `${p.split('.').slice(-2).join('.')}=${String(v)}`).join(' '),
      overrides: overrides as DeepPartial<DetectorConfig>,
    });
  }
  return points;
}

export interface TuningRow {
  label: string;
  metrics: ConfigMetrics;
  meetsTargets: boolean;
  outcomes: ReplayOutcome[];
}

export function tune(
  scenarios: ReplayScenario[],
  points: GridPoint[],
  base: DeepPartial<DetectorConfig> = {},
): TuningRow[] {
  return points.map((point) => {
    const cfg = resolveDetectorConfig(base, point.overrides);
    const problems = validateDetectorConfig(cfg);
    if (problems.length) {
      throw new Error(`Invalid config for "${point.label}": ${problems.join('; ')}`);
    }
    const outcomes = scenarios.map((s) => replayScenario(s, cfg));
    const metrics = summarize(outcomes);
    return { label: point.label, metrics, meetsTargets: meetsTargets(metrics), outcomes };
  });
}

/* -------------------------------------------------------------------------- */
/* Formatting                                                                  */
/* -------------------------------------------------------------------------- */

const pct = (v: number | null): string => (v === null ? '  n/a' : `${(v * 100).toFixed(0)}%`.padStart(5));
const secs = (v: number | null): string => (v === null ? '  n/a' : `${v.toFixed(0)}s`.padStart(5));

export function formatTable(rows: TuningRow[]): string {
  const width = Math.min(90, Math.max(6, ...rows.map((r) => r.label.length)));
  const header = [
    'config'.padEnd(width),
    'recall',
    'crash',
    'rate/lat',
    'infra',
    'FA',
    'FA/decoy',
    'med lat',
    'p90 lat',
    'TP/FN/FP',
    'ok',
  ];
  const lines = [header.join('  ')];
  lines.push(header.map((h, i) => '-'.repeat(i === 0 ? width : Math.max(h.length, 5))).join('  '));
  for (const r of rows) {
    const m = r.metrics;
    lines.push(
      [
        r.label.slice(0, width).padEnd(width),
        pct(m.recall).padStart(6),
        pct(m.crashRecall).padStart(5),
        pct(m.rateLatencyRecall).padStart(8),
        pct(m.infraRecall).padStart(5),
        String(m.falseAlarms).padStart(2),
        pct(m.falseAlarmRate).padStart(8),
        secs(m.medianLatencySeconds).padStart(7),
        secs(m.p90LatencySeconds).padStart(7),
        `${m.truePositives}/${m.falseNegatives}/${m.falseAlarms}`.padStart(8),
        r.meetsTargets ? ' *' : '',
      ].join('  '),
    );
  }
  lines.push('');
  lines.push(
    `* = meets targets: crash recall >= ${TARGETS.crashRecall * 100}%, rate/latency recall >= ${TARGETS.rateLatencyRecall * 100}%, median latency <= ${TARGETS.medianLatencySeconds}s, no false alarms on decoys`,
  );
  return lines.join('\n');
}

export function formatCsv(rows: TuningRow[]): string {
  const lines = ['config,recall,crash_recall,rate_latency_recall,infra_recall,false_alarms,false_alarm_rate,median_latency_s,p90_latency_s,tp,fn,fp,meets_targets'];
  for (const r of rows) {
    const m = r.metrics;
    const n = (v: number | null) => (v === null ? '' : String(Number(v.toFixed(4))));
    lines.push(
      [
        `"${r.label.replace(/"/g, '""')}"`,
        n(m.recall),
        n(m.crashRecall),
        n(m.rateLatencyRecall),
        n(m.infraRecall),
        m.falseAlarms,
        n(m.falseAlarmRate),
        n(m.medianLatencySeconds),
        n(m.p90LatencySeconds),
        m.truePositives,
        m.falseNegatives,
        m.falseAlarms,
        r.meetsTargets,
      ].join(','),
    );
  }
  return lines.join('\n');
}
