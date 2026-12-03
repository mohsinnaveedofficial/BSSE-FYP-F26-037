import { mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { resolveDetectorConfig } from '../detector-config';
import {
  ReplayOutcome,
  expandGrid,
  formatCsv,
  formatTable,
  meetsTargets,
  replayScenario,
  summarize,
  tune,
} from './replay';
import { loadRun, loadScenario } from './snapshot-adapter';
import { SyntheticKind, writeSyntheticRun } from './synthetic-run';

const tmp = () => mkdtempSync(join(tmpdir(), 'opsintel-replay-'));

describe('snapshot adapter', () => {
  it('reads the files written by bench/scripts/run_bench.py', () => {
    const dir = tmp();
    const scenario = join(dir, 'scenarios', 'nest-null-deref-orders');
    mkdirSync(scenario, { recursive: true });
    const deploy = Date.parse('2026-02-01T10:00:00Z');
    const ns = (ms: number) => String(BigInt(ms) * 1_000_000n);
    writeFileSync(
      join(scenario, 'result.json'),
      JSON.stringify({
        scenario_id: 'nest-null-deref-orders',
        app: 'nest-demo',
        fault_type: 'null_deref',
        scenario_type: 'plain_fault',
        expected_detection: true,
        expected_action: 'code_change',
        detected: true,
        detection_latency_s: 70,
        deploy_at: '2026-02-01T10:00:00+00:00',
        completed_at: '2026-02-01T10:03:00+00:00',
      }),
    );
    writeFileSync(
      join(scenario, 'loki_snapshot.json'),
      JSON.stringify({
        status: 'success',
        data: {
          resultType: 'streams',
          result: [
            {
              stream: { app: 'nest-demo' },
              values: [
                [ns(deploy + 10_000), JSON.stringify({ level: 50, err: { message: 'x', stack: 'TypeError: x\n    at A.b (/app/src/a.ts:1:1)' } })],
                [ns(deploy - 10_000), JSON.stringify({ level: 30, msg: 'ok' })],
              ],
            },
          ],
        },
      }),
    );
    const counter = (route: string, status: string, values: Array<[number, string]>) => ({
      metric: { __name__: 'http_requests_total', job: 'nest-demo', method: 'GET', route, status_code: status },
      values,
    });
    writeFileSync(
      join(scenario, 'prometheus_snapshot.json'),
      JSON.stringify({
        http_requests_total: {
          status: 'success',
          data: {
            resultType: 'matrix',
            result: [
              counter('/orders', '200', [[deploy / 1000 - 5, '10'], [deploy / 1000, '15'], [deploy / 1000 + 5, '3']]),
              counter('/orders', '500', [[deploy / 1000, '0'], [deploy / 1000 + 5, '2']]),
            ],
          },
        },
        http_5xx_rate: { status: 'success', data: { resultType: 'matrix', result: [] } },
        http_p95_latency: {
          status: 'success',
          data: { resultType: 'matrix', result: [{ metric: {}, values: [[deploy / 1000, '0.05'], [deploy / 1000 + 5, 'NaN']] }] },
        },
        http_latency_buckets: {
          status: 'success',
          data: {
            resultType: 'matrix',
            result: [
              { metric: { le: '0.05' }, values: [[deploy / 1000, '20']] },
              { metric: { le: '+Inf' }, values: [[deploy / 1000, '20']] },
            ],
          },
        },
      }),
    );

    const { scenarios, skipped } = loadRun(dir);
    expect(skipped).toEqual([]);
    expect(scenarios).toHaveLength(1);
    const s = scenarios[0];
    expect(s.id).toBe('nest-null-deref-orders');
    expect(s.deployMs).toBe(deploy);
    expect(s.lines).toHaveLength(2);
    expect(s.lines[0].ms).toBe(deploy - 10_000);
    // deltas: +5 (200), then a reset at +5s (3 < 15) counts the new value; 500 series: +2
    expect(s.requestDeltas.filter((d) => d.status === '200').map((d) => d.value)).toEqual([5, 3]);
    expect(s.counterResets).toEqual([deploy + 5000]);
    expect(s.latency).toEqual([{ ms: deploy, value: 0.05 }]);
    expect(s.latencyBuckets).toEqual([
      { upperBound: '0.05', samples: [{ ms: deploy, value: 20 }] },
      { upperBound: '+Inf', samples: [{ ms: deploy, value: 20 }] },
    ]);
    expect(loadScenario(join(dir, 'scenarios', 'missing'))).toBeNull();
  });

  it('reports scenarios that lack snapshots instead of failing the whole run', () => {
    const dir = tmp();
    mkdirSync(join(dir, 'scenarios', 'broken'), { recursive: true });
    writeFileSync(join(dir, 'scenarios', 'broken', 'result.json'), '{}');
    const out = loadRun(dir);
    expect(out.scenarios).toEqual([]);
    expect(out.skipped[0]).toContain('broken');
    expect(() => loadRun(join(dir, 'nowhere'))).toThrow('No scenarios directory');
  });
});

describe('replay on a synthetic run', () => {
  const dir = tmp();
  const kinds: SyntheticKind[] = [
    'clean',
    'bursty-clean',
    'health-noise',
    'null-deref',
    'crash-loop',
    'error-rate',
    'latency-2.5x',
    'infra-dependency',
    'low-traffic-crash',
  ];
  writeSyntheticRun(dir, { seed: 3, kinds, repeats: 2 });
  const { scenarios } = loadRun(dir);
  const cfg = resolveDetectorConfig();
  const outcomeOf = (id: string): ReplayOutcome =>
    replayScenario(scenarios.find((s) => s.id === id)!, cfg);

  it('loads every generated scenario', () => {
    expect(scenarios).toHaveLength(kinds.length * 2);
  });

  it('detects faults and stays quiet on decoys with default thresholds', () => {
    for (const rep of [1, 2]) {
      expect(outcomeOf(`syn-null-deref-${rep}`).detected).toBe(true);
      expect(outcomeOf(`syn-crash-loop-${rep}`).detected).toBe(true);
      expect(outcomeOf(`syn-error-rate-${rep}`).detected).toBe(true);
      expect(outcomeOf(`syn-latency-2.5x-${rep}`).detected).toBe(true);
      expect(outcomeOf(`syn-infra-dependency-${rep}`).detected).toBe(true);
      expect(outcomeOf(`syn-clean-${rep}`).detected).toBe(false);
      expect(outcomeOf(`syn-bursty-clean-${rep}`).detected).toBe(false);
      expect(outcomeOf(`syn-health-noise-${rep}`).detected).toBe(false);
    }
  });

  it('crashes are caught at the fast check', () => {
    const o = outcomeOf('syn-crash-loop-1');
    expect(o.checks[0]).toMatchObject({ window: 'fast', fired: true, path: 'CRASH_FAST_PATH' });
    expect(o.latencySeconds).toBe(180);
  });

  it('health-check noise does not alarm with the default ignore list', () => {
    const quiet = [1, 2].map((rep) => outcomeOf(`syn-health-noise-${rep}`));
    expect(quiet.every((o) => !o.detected)).toBe(true);
  });
  it('a shorter fast window lowers detection latency and the grid shows it', () => {
    const rows = tune(scenarios, expandGrid('windows.fastMinutes=1,2'));
    expect(rows.map((r) => r.label)).toEqual([
      'default',
      'windows.fastMinutes=1',
      'windows.fastMinutes=2',
    ]);
    const byLabel = Object.fromEntries(rows.map((r) => [r.label, r.metrics]));
    expect(byLabel['windows.fastMinutes=1'].medianLatencySeconds!).toBeLessThan(
      byLabel['default'].medianLatencySeconds!,
    );
    expect(byLabel['default'].falseAlarms).toBe(0);
  });

  it('a very strict significance level loses recall, a very lax one raises false alarms or keeps them at zero', () => {
    const rows = tune(scenarios, expandGrid('stats.alpha=0.0001,0.2;guards.minRelativeIncrease=1'));
    const strict = rows.find((r) => r.label.includes('alpha=0.0001'))!;
    const lax = rows.find((r) => r.label.includes('alpha=0.2'))!;
    expect(strict.metrics.recall!).toBeLessThanOrEqual(rows[0].metrics.recall!);
    expect(lax.metrics.falseAlarms).toBeGreaterThanOrEqual(rows[0].metrics.falseAlarms);
  });

  it('applies base overrides to every row and rejects invalid configs', () => {
    const rows = tune(scenarios, expandGrid(undefined), { windows: { stepSeconds: 15 } });
    expect(rows).toHaveLength(1);
    expect(() => tune(scenarios, expandGrid('stats.alpha=3'))).toThrow('Invalid config');
  });
});

describe('metrics and grid', () => {
  const outcome = (
    id: string,
    fault: string,
    expected: boolean,
    detected: boolean,
    latency: number | null,
  ): ReplayOutcome => ({
    scenarioId: id,
    faultType: fault,
    scenarioType: 'plain_fault',
    expected,
    detected,
    latencySeconds: latency,
    checks: [],
  });

  it('computes recall, false alarms and latency', () => {
    const m = summarize([
      outcome('a', 'null_deref', true, true, 60),
      outcome('b', 'unhandled_exception', true, true, 120),
      outcome('c', 'null_deref', true, false, null),
      outcome('d', 'latency_regression', true, true, 180),
      outcome('e', 'latency_regression', true, false, null),
      outcome('f', 'infrastructure', true, true, 180),
      outcome('g', 'none', false, true, 60),
      outcome('h', 'none', false, false, null),
    ]);
    expect(m.positives).toBe(6);
    expect(m.decoys).toBe(2);
    expect(m.recall).toBeCloseTo(4 / 6, 10);
    expect(m.crashRecall).toBeCloseTo(2 / 3, 10);
    expect(m.rateLatencyRecall).toBeCloseTo(0.5, 10);
    expect(m.infraRecall).toBe(1);
    expect(m.falseAlarms).toBe(1);
    expect(m.falseAlarmRate).toBe(0.5);
    expect(m.medianLatencySeconds).toBe(150);
    expect(m.missed).toEqual(['c', 'e']);
    expect(m.falseAlarmIds).toEqual(['g']);
    expect(meetsTargets(m)).toBe(false);
  });

  it('handles empty groups', () => {
    const m = summarize([outcome('a', 'none', false, false, null)]);
    expect(m.recall).toBeNull();
    expect(m.medianLatencySeconds).toBeNull();
    expect(meetsTargets(m)).toBe(true);
  });

  it('expands grids as a cartesian product and validates paths', () => {
    const points = expandGrid('stats.alpha=0.01,0.001;guards.minRelativeIncrease=2,3;confirmation.requireForLowSeverity=false');
    expect(points).toHaveLength(1 + 4);
    expect(points[1].overrides).toEqual({
      stats: { alpha: 0.01 },
      guards: { minRelativeIncrease: 2 },
      confirmation: { requireForLowSeverity: false },
    });
    expect(() => expandGrid('stats.nope=1')).toThrow('Unknown config path');
    expect(() => expandGrid('broken')).toThrow('Bad grid axis');
  });

  it('formats a table and CSV', () => {
    const rows = tune([], [{ label: 'default', overrides: {} }]);
    expect(rows[0].metrics.scenarios).toBe(0);
    const table = formatTable(rows);
    expect(table).toContain('recall');
    expect(table).toContain('FA/decoy');
    expect(table).toContain('meets targets');
    expect(formatCsv(rows).split('\n')[0]).toContain('false_alarm_rate');
  });
});
