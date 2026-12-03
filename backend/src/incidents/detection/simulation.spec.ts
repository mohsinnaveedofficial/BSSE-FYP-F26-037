import { assessNewFingerprints, decide } from './decision-engine';
import { resolveDetectorConfig } from './detector-config';
import { SignalName, WindowData } from './detection.types';
import { histogramFromLatencySamples } from './test-utils';
import {
  Rng,
  createRng,
  sampleNegativeBinomial,
  sampleNormal,
  samplePoisson,
} from './stats/random';

/**
 * A simulated week of clean operation for several services, and a replay of
 * the whole detection procedure over it (ongoing monitor every 5 minutes plus
 * the fast and slow checks of three deploys per day). Nothing is wrong in this
 * data, so every alert is a false alarm.
 *
 * The streams include what makes real traffic hard: a day/night cycle,
 * overdispersed errors, a slowly drifting error level, autocorrelated latency
 * and the occasional single process restart.
 */
const STEP = 30;
const DAY_BUCKETS = (24 * 3600) / STEP;
const WEEK_BUCKETS = 7 * DAY_BUCKETS;
const T0 = Date.UTC(2026, 0, 5, 0, 0, 0);

interface Stream {
  requests: number[];
  errorLogs: number[];
  errors5xx: number[];
  latency: number[];
  crashAt: Set<number>;
}

interface ServiceProfile {
  baseRps: number;
  errorRate: number;
  share5xx: number;
  dispersion: number;
  latency: number;
}

function simulate(
  rng: Rng,
  profile: ServiceProfile,
  buckets: number,
  faults: Array<{
    startBucket: number;
    errorFactor?: number;
    latencyFactor?: number;
    crashes?: number;
  }> = [],
): Stream {
  const s: Stream = { requests: [], errorLogs: [], errors5xx: [], latency: [], crashAt: new Set() };
  let drift = 0;
  let ar = 0;
  for (let i = 0; i < buckets; i++) {
    const hour = ((i * STEP) / 3600) % 24;
    const diurnal = 1 + 0.6 * Math.sin((2 * Math.PI * (hour - 6)) / 24);
    if (i % 120 === 0) drift = 0.8 * drift + 0.25 * sampleNormal(rng);
    let errFactor = Math.exp(drift);
    let latFactor = 1;
    for (const f of faults) {
      if (i >= f.startBucket) {
        errFactor *= f.errorFactor ?? 1;
        latFactor *= f.latencyFactor ?? 1;
      }
    }
    const req = samplePoisson(rng, profile.baseRps * diurnal * STEP);
    s.requests.push(req);
    s.errorLogs.push(sampleNegativeBinomial(rng, req * profile.errorRate * errFactor, profile.dispersion));
    s.errors5xx.push(
      Math.min(req, sampleNegativeBinomial(rng, req * profile.share5xx * errFactor, profile.dispersion)),
    );
    ar = 0.5 * ar + Math.sqrt(0.75) * sampleNormal(rng);
    s.latency.push(profile.latency * latFactor * Math.exp(0.12 * ar + 0.03 * Math.sin(hour)));
  }
  // about one isolated restart a day
  for (let d = 0; d < buckets / DAY_BUCKETS; d++) {
    s.crashAt.add(d * DAY_BUCKETS + Math.floor(rng() * DAY_BUCKETS));
  }
  for (const f of faults) {
    for (let c = 0; c < (f.crashes ?? 0); c++) s.crashAt.add(f.startBucket + 1 + c * 2);
  }
  return s;
}

function slice(s: Stream, from: number, count: number, label: string): WindowData {
  const to = from + count;
  let crashes = 0;
  for (const c of s.crashAt) if (c >= from && c < to) crashes++;
  return {
    label,
    startMs: T0 + from * STEP * 1000,
    endMs: T0 + to * STEP * 1000,
    stepSeconds: STEP,
    errorLogs: s.errorLogs.slice(from, to),
    requests: s.requests.slice(from, to),
    errors5xx: s.errors5xx.slice(from, to),
    latencyBuckets: histogramFromLatencySamples(
      s.latency.slice(from, to),
      s.requests.slice(from, to),
    ),
    crashes,
    crashSeconds: Math.max(0, count * STEP - 30),
  };
}

function crashReference(s: Stream, at: number): { count: number; seconds: number } {
  const from = Math.max(0, at - 6 * 120);
  let n = 0;
  for (const c of s.crashAt) if (c >= from && c < at) n++;
  return { count: n, seconds: (at - from) * STEP };
}

const cfg = resolveDetectorConfig();
const NO_FP = assessNewFingerprints([], cfg);

function check(
  s: Stream,
  postFrom: number,
  minutes: number,
  mode: 'RELEASE_FAST' | 'RELEASE_SLOW' | 'MONITOR',
  previousPending: SignalName[],
) {
  const n = Math.floor((minutes * 60) / STEP);
  const post = slice(s, postFrom, n, 'post-deploy');
  const baselines = [slice(s, postFrom - n, n, 'pre-deploy')];
  if (postFrom - DAY_BUCKETS >= 0) {
    baselines.push(slice(s, postFrom - DAY_BUCKETS, n, 'seasonal-24h'));
  }
  return decide({
    cfg,
    mode,
    post,
    baselines,
    crashReference: crashReference(s, postFrom),
    newFingerprint: NO_FP,
    previousPending,
  });
}

const PROFILES: ServiceProfile[] = [
  { baseRps: 3, errorRate: 0.004, share5xx: 0.003, dispersion: 1, latency: 0.04 },
  { baseRps: 12, errorRate: 0.002, share5xx: 0.0015, dispersion: 2, latency: 0.09 },
  { baseRps: 30, errorRate: 0.008, share5xx: 0.006, dispersion: 4, latency: 0.2 },
  { baseRps: 60, errorRate: 0.001, share5xx: 0.0008, dispersion: 1.5, latency: 0.03 },
  { baseRps: 8, errorRate: 0.015, share5xx: 0.01, dispersion: 3, latency: 0.12 },
];

describe('clean week simulation', () => {
  const week = PROFILES.map((p, i) => simulate(createRng(100 + i), p, WEEK_BUCKETS));

  it('raises no false alarms from the ongoing monitor (2,016 ticks per service)', () => {
    let fired = 0;
    let checks = 0;
    let candidates = 0;
    const alerts: string[] = [];
    week.forEach((s, svc) => {
      let pending: SignalName[] = [];
      const windowBuckets = (cfg.monitor.windowMinutes * 60) / STEP;
      // every 5 minutes = 10 buckets, starting after one day of history
      for (let end = DAY_BUCKETS + windowBuckets; end <= WEEK_BUCKETS; end += 10) {
        const d = check(s, end - windowBuckets, cfg.monitor.windowMinutes, 'MONITOR', pending);
        pending = d.confirmation.pending;
        checks++;
        if (d.confirmation.required) candidates++;
        if (d.fired) {
          fired++;
          alerts.push(`svc${svc}@${end}: ${d.reason.slice(0, 120)}`);
        }
      }
    });
    expect(checks).toBeGreaterThan(5 * 1700);
    // Target: at most one false alarm per service per day = 35 for the week.
    // The design aims far below that.
    expect({ fired, alerts }).toEqual({ fired: 0, alerts: [] });
    expect(candidates).toBeLessThan(checks * 0.05);
  });

  it('raises no false alarms on the fast and slow checks of three deploys per day', () => {
    let fired = 0;
    const alerts: string[] = [];
    let releases = 0;
    week.forEach((s, svc) => {
      const rng = createRng(500 + svc);
      for (let day = 1; day < 7; day++) {
        for (let k = 0; k < 3; k++) {
          const deploy = day * DAY_BUCKETS + Math.floor(rng() * (DAY_BUCKETS - 40));
          releases++;
          const fast = check(s, deploy, 3, 'RELEASE_FAST', []);
          const slow = check(s, deploy, 15, 'RELEASE_SLOW', fast.confirmation.pending);
          if (fast.fired || slow.fired) {
            fired++;
            alerts.push(`svc${svc}@${deploy}: ${(fast.fired ? fast : slow).reason.slice(0, 120)}`);
          }
        }
      }
    });
    expect(releases).toBe(90);
    expect({ fired, alerts }).toEqual({ fired: 0, alerts: [] });
  });

  it('keeps the false-alarm rate low across a range of seeds', () => {
    // 12 more clean service-weeks with fresh randomness
    let fired = 0;
    let checks = 0;
    for (let seed = 0; seed < 12; seed++) {
      const profile = PROFILES[seed % PROFILES.length];
      const s = simulate(createRng(9000 + seed), profile, 3 * DAY_BUCKETS);
      let pending: SignalName[] = [];
      for (let end = DAY_BUCKETS + 30; end <= 3 * DAY_BUCKETS; end += 10) {
        const d = check(s, end - 30, 15, 'MONITOR', pending);
        pending = d.confirmation.pending;
        checks++;
        if (d.fired) fired++;
      }
    }
    expect(checks).toBeGreaterThan(2000);
    expect(fired / checks).toBeLessThan(1 / 1000);
  });
});

describe('ongoing monitor power', () => {
  it('flags a sustained problem that is not tied to any release within 30 minutes', () => {
    let detected = 0;
    const trials = 10;
    const windowBuckets = (cfg.monitor.windowMinutes * 60) / STEP;
    for (let i = 0; i < trials; i++) {
      const onset = 2 * DAY_BUCKETS + 100;
      const s = simulate(createRng(8000 + i), PROFILES[i % PROFILES.length], 3 * DAY_BUCKETS, [
        { startBucket: onset, errorFactor: 8 },
      ]);
      let pending: SignalName[] = [];
      let firedAt: number | null = null;
      // ticks every 5 minutes starting 5 minutes before the onset
      for (let end = onset - 10 + windowBuckets; end <= onset + 60; end += 10) {
        const d = check(s, end - windowBuckets, cfg.monitor.windowMinutes, 'MONITOR', pending);
        pending = d.confirmation.pending;
        if (d.fired) {
          firedAt = end;
          break;
        }
      }
      if (firedAt !== null && ((firedAt - onset) * STEP) / 60 <= 30) detected++;
    }
    expect(detected / trials).toBeGreaterThanOrEqual(0.9);
  });
});

describe('detection power in the same simulation', () => {
  const faults: Array<{
    name: string;
    fault: { errorFactor?: number; latencyFactor?: number; crashes?: number };
    withinFast: boolean;
  }> = [
    { name: 'crash loop', fault: { crashes: 3 }, withinFast: true },
    { name: 'error surge x30', fault: { errorFactor: 30 }, withinFast: true },
    { name: 'error step x8', fault: { errorFactor: 8 }, withinFast: false },
    { name: 'latency x3', fault: { latencyFactor: 3 }, withinFast: false },
  ];

  it.each(faults)('detects $name by the slow check, and the fast check where expected', ({ fault, withinFast }) => {
    let detected = 0;
    let detectedFast = 0;
    const trials = PROFILES.length * 2;
    for (let i = 0; i < trials; i++) {
      const deploy = 2 * DAY_BUCKETS + 100;
      const s = simulate(createRng(7000 + i), PROFILES[i % PROFILES.length], 3 * DAY_BUCKETS, [
        { startBucket: deploy, ...fault },
      ]);
      const fast = check(s, deploy, 3, 'RELEASE_FAST', []);
      const slow = check(s, deploy, 15, 'RELEASE_SLOW', fast.confirmation.pending);
      if (fast.fired) detectedFast++;
      if (fast.fired || slow.fired) detected++;
    }
    expect(detected / trials).toBeGreaterThanOrEqual(0.9);
    if (withinFast) expect(detectedFast / trials).toBeGreaterThanOrEqual(0.8);
  });
});
