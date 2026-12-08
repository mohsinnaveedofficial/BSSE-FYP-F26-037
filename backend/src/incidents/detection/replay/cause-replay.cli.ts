/* eslint-disable no-console */
/**
 * Replay the cause-hint verdict on saved benchmark scenarios.
 *
 *   npx ts-node --transpile-only src/incidents/detection/replay/cause-replay.cli.ts \
 *       --pattern old|new <scenario-dir> [<scenario-dir> ...]
 *
 * Mirrors the live pipeline for the 2-minute check: the Loki error filter (the
 * same RE2 pattern the live query uses) selects error lines, the grouping
 * service builds fingerprints against the pre-deploy window, and computeCauseHints
 * scores the result. Route, version, OOM and dependency features need series or
 * logs the replay does not load, so they are reported as absent.
 */
import { DEFAULT_DETECTOR_CONFIG, ERROR_LINE_PATTERN } from '../detector-config';
import { computeCauseHints } from '../cause-hints';
import { assessNewFingerprints } from '../decision-engine';
import { ErrorGroupingService } from '../../analyzer/error-grouping.service';
import { NoiseFilter } from '../../fingerprint/noise-filter';
import { buildWindow, loadScenario, ReplayScenario } from './snapshot-adapter';

/** The filter as it was before the spacing fix. Kept only for before/after replay. */
const OLD_ERROR_LINE_PATTERN =
  '^\\s*\\{.*("level(?:name)?":("(error|fatal|ERROR|FATAL|CRITICAL|critical)"|50|60)|"statusCode":5\\d\\d)|^\\s*[^{\\s].*(?i:\\b(error|exception|fatal|traceback)\\b)';

const toJs = (re2: string) => new RegExp(re2.replace(/\(\?i:/g, '(?:'), 'i');

function replayCauseHints(scenario: ReplayScenario, pattern: RegExp) {
  const cfg = DEFAULT_DETECTOR_CONFIG;
  const grouping = new ErrorGroupingService();
  const noise = new NoiseFilter(cfg.noise);
  const deploy = scenario.deployMs;
  const window = 120_000;
  const post = { startMs: deploy, endMs: deploy + window };
  const base = { startMs: deploy - window, endMs: deploy };
  // Loki-side filter: only lines matching the error pattern reach the counts.
  const filtered: ReplayScenario = {
    ...scenario,
    lines: scenario.lines.filter((l) => pattern.test(l.line)),
  };
  const postWin = buildWindow(filtered, 'post-deploy', post.startMs, post.endMs, cfg, grouping, noise, { includeCrashes: true });
  const baseWin = buildWindow(filtered, 'pre-deploy', base.startMs, base.endMs, cfg, grouping, noise, { includeCrashes: false });
  const postLines = filtered.lines.filter((l) => l.ms > post.startMs && l.ms <= post.endMs);
  const knownLines = filtered.lines.filter((l) => l.ms > base.startMs && l.ms <= base.endMs);
  const grouped = grouping.groupErrorsDetailed(postLines, knownLines, { noise });
  const newFingerprint = assessNewFingerprints(grouped.groups, cfg);
  const hints = computeCauseHints({
    cfg,
    post: postWin,
    baseline: baseWin,
    postStartOffsetSeconds: 0,
    releaseCorrelation: { kind: 'RELEASE', releaseId: scenario.id, minutesSinceDeploy: 2 },
    releaseChangedFiles: null,
    newFingerprint,
    oom: null,
    dependency: null,
    resource: null,
    errorsByVersion: null,
    currentVersionHints: [],
    errorsByRoute: null,
    postErrorEvents: grouped.considered,
  });
  return { verdict: hints.verdict, errors: grouped.considered, newFingerprintNew: newFingerprint.newEvents ?? null, features: hints.features };
}

function main(): number {
  const argv = process.argv.slice(2);
  const pi = argv.indexOf('--pattern');
  const which = pi >= 0 ? argv[pi + 1] : 'new';
  const dirs = argv.filter((a, i) => a !== '--pattern' && (pi < 0 || i !== pi + 1));
  if (!dirs.length) {
    console.error('usage: cause-replay.cli.ts --pattern old|new <scenario-dir>...');
    return 2;
  }
  const pattern = toJs(which === 'old' ? OLD_ERROR_LINE_PATTERN : ERROR_LINE_PATTERN);
  for (const dir of dirs) {
    const scenario = loadScenario(dir);
    if (!scenario) {
      console.log(`${dir}: missing files`);
      continue;
    }
    const out = replayCauseHints(scenario, pattern);
    console.log(`${scenario.id}\tpattern=${which}\tverdict=${out.verdict}\terrors=${out.errors}`);
  }
  return 0;
}

process.exitCode = main();
