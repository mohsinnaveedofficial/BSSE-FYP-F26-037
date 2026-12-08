import { DEFAULT_DETECTOR_CONFIG } from './detector-config';
import { WindowData } from './detection.types';
import { evaluateCrashes } from './signal-evaluators';
import { ReplayScenario } from './replay/snapshot-adapter';
import { replayScenario } from './replay/replay';

const cfg = DEFAULT_DETECTOR_CONFIG;
const DEPLOY = Date.parse('2026-02-01T10:00:00Z');

function postWindow(overrides: Partial<WindowData>): WindowData {
  return {
    label: 'post-deploy',
    startMs: DEPLOY,
    endMs: DEPLOY + 120_000,
    stepSeconds: 5,
    errorLogs: [],
    requests: null,
    errors5xx: null,
    latencyBuckets: null,
    crashes: 0,
    crashSeconds: 90,
    targetDownSeconds: 0,
    ...overrides,
  };
}

// One restart in the window, against a reference of about one restart per day.
const reference = { count: 1, seconds: 6 * 3600 };

describe('crash evaluation with target-down evidence', () => {
  it('a normal deploy restart alone does not fire', () => {
    // The deploy restarts the process before the post window starts, so the
    // window itself sees at most one restart and no downtime.
    const ev = evaluateCrashes(postWindow({ crashes: 1, targetDownSeconds: 0 }), reference, cfg);
    expect(ev.comparison?.guardsPassed).toBe(false);
    expect(ev.comparison?.observed.postCrashes).toBe(1);
  });

  it('a target that stays down past the grace period fires, without HTTP data', () => {
    const ev = evaluateCrashes(
      postWindow({ crashes: null, targetDownSeconds: 90, requests: null, errors5xx: null }),
      null,
      cfg,
    );
    expect(ev.unavailableReason).toBeUndefined();
    expect(ev.comparison?.test).toBe('sustained-target-down-rule');
    expect(ev.comparison?.guardsPassed).toBe(true);
    expect(ev.comparison?.pValue).toBeLessThan(cfg.stats.crashAlpha);
  });

  it('a short outage below the sustained threshold does not fire', () => {
    const ev = evaluateCrashes(postWindow({ crashes: 0, targetDownSeconds: 10 }), reference, cfg);
    expect(ev.comparison?.test).not.toBe('sustained-target-down-rule');
    expect(ev.comparison?.guardsPassed).toBe(false);
  });
});

describe('replay of target-down evidence', () => {
  const scenarioWith = (upValues: Array<[number, number]>): ReplayScenario => {
    const result = {
      scenario_id: 'synthetic-kill',
      app: 'nest-demo',
      fault_type: 'infrastructure',
      scenario_type: 'infrastructure',
      expected_detection: true,
      detected: false,
      detection_latency_s: null,
      deploy_at: new Date(DEPLOY).toISOString(),
      completed_at: new Date(DEPLOY + 240_000).toISOString(),
    };
    return {
      id: 'synthetic-kill',
      result,
      deployMs: DEPLOY,
      startMs: DEPLOY - 180_000,
      endMs: DEPLOY + 240_000,
      lines: [],
      requestDeltas: [],
      counterResets: [],
      latency: [],
      latencyBuckets: [],
      upSamples: upValues.map(([ms, value]) => ({ ms, value })),
    };
  };

  it('fires on a saved scrape series that reads down after the deploy', () => {
    // Healthy before the deploy, down from the deploy onward (step 5 s).
    const samples: Array<[number, number]> = [];
    for (let ms = DEPLOY - 180_000; ms <= DEPLOY + 240_000; ms += 5_000) {
      samples.push([ms, ms <= DEPLOY ? 1 : 0]);
    }
    const outcome = replayScenario(scenarioWith(samples), cfg);
    expect(outcome.detected).toBe(true);
    expect(outcome.checks.some((c) => c.path === 'CRASH_FAST_PATH')).toBe(true);
  });

  it('does not fire on a scrape series that stays up', () => {
    const samples: Array<[number, number]> = [];
    for (let ms = DEPLOY - 180_000; ms <= DEPLOY + 240_000; ms += 5_000) {
      samples.push([ms, 1]);
    }
    const outcome = replayScenario(scenarioWith(samples), cfg);
    expect(outcome.detected).toBe(false);
  });

  it('a snapshot without up series has no target-down evidence', () => {
    const scenario = scenarioWith([]);
    scenario.upSamples = null;
    const outcome = replayScenario(scenario, cfg);
    expect(outcome.detected).toBe(false);
  });
});
