/* eslint-disable no-console */
/**
 * Offline threshold tuning.
 *
 *   npm run detector:tune -- --results ../bench/results/<run_id> \
 *       --grid "stats.alpha=0.01,0.001;guards.minRelativeIncrease=1.5,2,3"
 *
 * Replays the detector on stored Loki/Prometheus snapshots from the benchmark
 * for every combination of the grid, and prints recall, false alarms and
 * detection latency per combination. See docs/DETECTION.md.
 */
import { existsSync, mkdtempSync, readdirSync, statSync, writeFileSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { DeepPartial, DetectorConfig } from '../detector-config';
import { TuningRow, expandGrid, formatCsv, formatTable, tune } from './replay';
import { loadRun } from './snapshot-adapter';
import { writeSyntheticRun } from './synthetic-run';

interface Args {
  results?: string;
  grid?: string;
  gridFile?: string;
  base?: string;
  step?: number;
  format: 'table' | 'json' | 'csv';
  out?: string;
  demo: boolean;
  sort?: 'recall' | 'fa' | 'latency';
  help: boolean;
  detail: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { format: 'table', demo: false, help: false, detail: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    switch (a) {
      case '--results': args.results = next(); break;
      case '--grid': args.grid = next(); break;
      case '--grid-file': args.gridFile = next(); break;
      case '--base': args.base = next(); break;
      case '--step': args.step = Number(next()); break;
      case '--format': args.format = next() as Args['format']; break;
      case '--out': args.out = next(); break;
      case '--sort': args.sort = next() as Args['sort']; break;
      case '--demo': args.demo = true; break;
      case '--detail': args.detail = true; break;
      case '-h':
      case '--help': args.help = true; break;
      default:
        throw new Error(`Unknown argument ${a}. Use --help.`);
    }
  }
  return args;
}

const HELP = `Replay the incident detector on benchmark telemetry snapshots.

Options
  --results <dir>     bench/results/<run_id> (default: newest run under bench/results)
  --grid "<spec>"     path=v1,v2;path=v1,v2  cartesian product of config overrides
                      e.g. "stats.alpha=0.01,0.001;guards.minRelativeIncrease=1.5,2,3"
  --grid-file <json>  JSON object { "label": { ...DeepPartial<DetectorConfig> } }
  --base <json>       overrides applied to every row
  --step <seconds>    bucket width used in replay (default: config windows.stepSeconds)
  --sort <key>        recall | fa | latency (default: keep grid order)
  --format <fmt>      table (default) | csv | json
  --out <file>        write the output to a file as well
  --detail            also list missed scenarios and false alarms per row
  --demo              generate a synthetic bench run in a temp dir and tune on it
`;

function newestRun(root: string): string | null {
  if (!existsSync(root)) return null;
  const dirs = readdirSync(root)
    .map((name) => join(root, name))
    .filter((p) => statSync(p).isDirectory() && existsSync(join(p, 'scenarios')))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  return dirs[0] ?? null;
}

function main(): number {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(HELP);
    return 0;
  }

  const repoRoot = resolve(__dirname, '../../../../..');
  let resultsDir = args.results ? resolve(args.results) : null;
  let note = '';
  if (args.demo) {
    resultsDir = mkdtempSync(join(tmpdir(), 'opsintel-demo-'));
    const ids = writeSyntheticRun(resultsDir, { repeats: 3 });
    note = `SYNTHETIC DEMO DATA: ${ids.length} generated scenarios in ${resultsDir}. Not benchmark results.`;
  } else if (!resultsDir) {
    resultsDir = newestRun(join(repoRoot, 'bench', 'results'));
  }
  if (!resultsDir || !existsSync(resultsDir)) {
    console.error(
      'No benchmark results found. Run the benchmark first (python bench/scripts/run_bench.py --all), ' +
        'pass --results <dir>, or try --demo.',
    );
    return 2;
  }

  const { scenarios, skipped } = loadRun(resultsDir);
  if (!scenarios.length) {
    console.error(`No usable scenarios in ${resultsDir}`);
    skipped.forEach((s) => console.error(`  skipped ${s}`));
    return 2;
  }

  let points = expandGrid(args.grid);
  if (args.gridFile) {
    const named = JSON.parse(readFileSync(args.gridFile, 'utf8')) as Record<
      string,
      DeepPartial<DetectorConfig>
    >;
    points = [
      ...points,
      ...Object.entries(named).map(([label, overrides]) => ({ label, overrides })),
    ];
  }
  const base: DeepPartial<DetectorConfig> = args.base
    ? (JSON.parse(args.base) as DeepPartial<DetectorConfig>)
    : {};
  if (args.step) {
    base.windows = { ...(base.windows ?? {}), stepSeconds: args.step };
  }

  let rows: TuningRow[] = tune(scenarios, points, base);
  if (args.sort === 'recall') {
    rows = [...rows].sort((a, b) => (b.metrics.recall ?? 0) - (a.metrics.recall ?? 0));
  } else if (args.sort === 'fa') {
    rows = [...rows].sort((a, b) => a.metrics.falseAlarms - b.metrics.falseAlarms);
  } else if (args.sort === 'latency') {
    rows = [...rows].sort(
      (a, b) =>
        (a.metrics.medianLatencySeconds ?? Infinity) -
        (b.metrics.medianLatencySeconds ?? Infinity),
    );
  }

  const header = [
    `Results: ${resultsDir}`,
    `Scenarios: ${scenarios.length} (${rows[0].metrics.positives} faults, ${rows[0].metrics.decoys} decoys)` +
      (skipped.length ? `, skipped ${skipped.length}` : ''),
    note,
  ]
    .filter(Boolean)
    .join('\n');

  let output: string;
  if (args.format === 'json') {
    output = JSON.stringify(
      rows.map((r) => ({
        label: r.label,
        meetsTargets: r.meetsTargets,
        metrics: r.metrics,
      })),
      null,
      2,
    );
  } else if (args.format === 'csv') {
    output = formatCsv(rows);
  } else {
    output = `${header}\n\n${formatTable(rows)}`;
    if (args.detail) {
      output +=
        '\n\n' +
        rows
          .map(
            (r) =>
              `${r.label}\n  missed: ${r.metrics.missed.join(', ') || '-'}\n  false alarms: ${r.metrics.falseAlarmIds.join(', ') || '-'}`,
          )
          .join('\n');
    }
  }
  console.log(output);
  if (args.out) writeFileSync(args.out, output + '\n');
  return 0;
}

if (require.main === module) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
