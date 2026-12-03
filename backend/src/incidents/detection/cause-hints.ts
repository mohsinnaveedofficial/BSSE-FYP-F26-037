import { DetectorConfig } from './detector-config';
import {
  CauseFeature,
  CauseHints,
  NewFingerprintEvidence,
  ReleaseCorrelation,
  WindowData,
} from './detection.types';

export interface CountPair {
  post: number;
  baseline: number;
}

export interface CauseInput {
  cfg: DetectorConfig;
  post: WindowData;
  baseline: WindowData | null;
  /** Seconds between the deploy and the start of the post window; null if no release. */
  postStartOffsetSeconds: number | null;
  releaseCorrelation: ReleaseCorrelation;
  /** Files changed by commits belonging to this release; null when unknown. */
  releaseChangedFiles?: string[] | null;
  newFingerprint: NewFingerprintEvidence;
  oom: CountPair | null;
  dependency: CountPair | null;
  resource: CountPair | null;
  /** Post-window error events per `version` label value. */
  errorsByVersion: Record<string, number> | null;
  /** Strings that identify the new release in the `version` label (sha, tag). */
  currentVersionHints: string[];
  /** 5xx responses per route. */
  errorsByRoute: { post: Record<string, number>; baseline: Record<string, number> } | null;
  /** Error events in the post window (after noise filtering). */
  postErrorEvents: number;
}

const unknown = (note: string): CauseFeature => ({
  direction: 'UNKNOWN',
  weight: 0,
  detail: {},
  note,
});

/** Weights of the code-change score. Positive favours a code change. */
export const CAUSE_WEIGHTS = {
  onsetAtDeploy: 0.25,
  onsetLate: -0.15,
  gradualOnset: -0.25,
  endpointConcentrated: 0.2,
  endpointSpread: -0.1,
  newFingerprintFiring: 0.35,
  newFingerprintPresent: 0.1,
  noNewFingerprint: -0.15,
  noApplicationSourceChanges: -0.8,
  dependencyTimeouts: -0.3,
  hostResourceErrors: -0.3,
  oomKills: -0.25,
  crossVersion: -0.4,
  spreadVersions: -0.2,
} as const;

export function spearman(values: number[]): number {
  const n = values.length;
  if (n < 3) return 0;
  const ranks = rank(values);
  const idx = values.map((_, i) => i + 1);
  return pearson(idx, ranks);
}

function rank(values: number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
    for (let k = i; k <= j; k++) ranks[order[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return ranks;
}

function pearson(a: number[], b: number[]): number {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

interface Onset {
  /** Seconds after the start of the post window, null if never elevated. */
  seconds: number | null;
  threshold: number;
  rampCorrelation: number;
  firstThirdMean: number;
  lastThirdMean: number;
}

/**
 * First post bucket that exceeds baseline mean + 3 sd (floored) and is
 * followed by another elevated bucket, plus how the post series trends.
 */
export function analyzeOnset(
  baseline: number[] | null,
  post: number[] | null,
  stepSeconds: number,
): Onset | null {
  if (!post || post.length < 3) return null;
  const base = baseline && baseline.length ? baseline : [0];
  const mean = base.reduce((s, v) => s + v, 0) / base.length;
  const variance =
    base.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, base.length - 1);
  const sd = Math.max(Math.sqrt(variance), Math.sqrt(mean) + 0.5);
  const threshold = mean + Math.max(3 * sd, 2);

  let onsetIdx: number | null = null;
  for (let i = 0; i < post.length; i++) {
    if (post[i] > threshold && (i === post.length - 1 || post[i + 1] > threshold)) {
      onsetIdx = i;
      break;
    }
  }
  const third = Math.max(1, Math.floor(post.length / 3));
  const avg = (xs: number[]) =>
    xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : 0;
  return {
    seconds: onsetIdx === null ? null : onsetIdx * stepSeconds,
    threshold,
    rampCorrelation: spearman(post),
    firstThirdMean: avg(post.slice(0, third)),
    lastThirdMean: avg(post.slice(-third)),
  };
}

/**
 * Structured evidence on whether the problem looks like a code change. Every
 * feature carries a signed weight; the decision layer can use the score or
 * the individual features.
 */
export function computeCauseHints(input: CauseInput): CauseHints {
  const c = input.cfg.cause;
  const features = {
    onsetAtDeploy: unknown('onset could not be located'),
    gradualOnset: unknown('post-window series too short'),
    endpointConcentration: unknown('per-route metrics unavailable'),
    newFingerprint: unknown('no fingerprint data'),
    noApplicationSourceChanges: unknown('release file changes unavailable'),
    dependencyTimeouts: unknown('dependency log counts unavailable'),
    hostResourceErrors: unknown('resource log counts unavailable'),
    oomKills: unknown('OOM log counts unavailable'),
    crossVersionSpread: unknown('per-version counts unavailable'),
  };

  /* changed files -------------------------------------------------------- */
  if (input.releaseChangedFiles !== undefined && input.releaseChangedFiles !== null) {
    const sourceFiles = input.releaseChangedFiles.filter(isApplicationSourceFile);
    features.noApplicationSourceChanges = sourceFiles.length === 0
      ? {
          direction: 'NOT_CODE',
          weight: CAUSE_WEIGHTS.noApplicationSourceChanges,
          detail: { changedFiles: input.releaseChangedFiles.length, sourceFiles: 0 },
          note: input.releaseChangedFiles.length
            ? 'release changed configuration or non-source files only'
            : 'release contains no new commits or changed files',
        }
      : {
          direction: 'NEUTRAL',
          weight: 0,
          detail: { changedFiles: input.releaseChangedFiles.length, sourceFiles: sourceFiles.length },
          note: 'release changed application source files',
        };
  }

  /* onset and ramp ------------------------------------------------------- */
  const series = input.post.errorLogs ?? input.post.errors5xx;
  const baseSeries = input.baseline?.errorLogs ?? input.baseline?.errors5xx ?? null;
  const onset = analyzeOnset(baseSeries, series, input.post.stepSeconds);
  if (onset) {
    const sinceDeploy =
      onset.seconds === null || input.postStartOffsetSeconds === null
        ? null
        : input.postStartOffsetSeconds + onset.seconds;
    const detail = {
      onsetSecondsAfterDeploy: sinceDeploy,
      elevatedThreshold: round(onset.threshold),
      toleranceSeconds: c.onsetToleranceSeconds,
    };
    if (sinceDeploy !== null && input.releaseCorrelation.kind !== 'NONE') {
      if (sinceDeploy <= c.onsetToleranceSeconds) {
        features.onsetAtDeploy = {
          direction: 'CODE',
          weight: CAUSE_WEIGHTS.onsetAtDeploy,
          detail,
          note: `errors rose ${sinceDeploy}s after the deploy`,
        };
      } else {
        features.onsetAtDeploy = {
          direction: 'NOT_CODE',
          weight: CAUSE_WEIGHTS.onsetLate,
          detail,
          note: `errors rose ${sinceDeploy}s after the deploy, outside the ${c.onsetToleranceSeconds}s tolerance`,
        };
      }
    } else if (onset.seconds === null) {
      features.onsetAtDeploy = {
        direction: 'UNKNOWN',
        weight: 0,
        detail,
        note: 'no bucket exceeded the baseline noise band',
      };
    } else {
      features.onsetAtDeploy = {
        direction: 'UNKNOWN',
        weight: 0,
        detail,
        note: 'no release to anchor the onset to',
      };
    }

    const gradual =
      onset.rampCorrelation >= c.gradualCorrelation &&
      onset.lastThirdMean > 0 &&
      onset.firstThirdMean < 0.5 * onset.lastThirdMean;
    features.gradualOnset = gradual
      ? {
          direction: 'NOT_CODE',
          weight: CAUSE_WEIGHTS.gradualOnset,
          detail: {
            spearman: round(onset.rampCorrelation),
            firstThirdMean: round(onset.firstThirdMean),
            lastThirdMean: round(onset.lastThirdMean),
          },
          note: 'errors ramp up steadily instead of stepping up',
        }
      : {
          direction: 'NEUTRAL',
          weight: 0,
          detail: {
            spearman: round(onset.rampCorrelation),
            firstThirdMean: round(onset.firstThirdMean),
            lastThirdMean: round(onset.lastThirdMean),
          },
          note: 'no steady ramp',
        };
  }

  /* endpoint concentration ---------------------------------------------- */
  if (input.errorsByRoute) {
    const increases: Array<[string, number]> = [];
    const routes = new Set([
      ...Object.keys(input.errorsByRoute.post),
      ...Object.keys(input.errorsByRoute.baseline),
    ]);
    for (const route of routes) {
      const delta =
        (input.errorsByRoute.post[route] ?? 0) -
        (input.errorsByRoute.baseline[route] ?? 0);
      if (delta > 0) increases.push([route, delta]);
    }
    const total = increases.reduce((s, [, v]) => s + v, 0);
    if (total >= c.minCategoryEvents && increases.length) {
      increases.sort((a, b) => b[1] - a[1]);
      const [topRoute, topValue] = increases[0];
      const share = topValue / total;
      const detail = {
        topRoute,
        topShare: round(share),
        routesWithIncrease: increases.length,
        increaseTotal: round(total),
      };
      if (share >= c.endpointConcentrationShare) {
        features.endpointConcentration = {
          direction: 'CODE',
          weight: CAUSE_WEIGHTS.endpointConcentrated,
          detail,
          note: `${Math.round(share * 100)}% of the 5xx increase is on ${topRoute}`,
        };
      } else if (increases.length >= 3 && share < 0.35) {
        features.endpointConcentration = {
          direction: 'NOT_CODE',
          weight: CAUSE_WEIGHTS.endpointSpread,
          detail,
          note: `5xx increase is spread over ${increases.length} routes`,
        };
      } else {
        features.endpointConcentration = {
          direction: 'NEUTRAL',
          weight: 0,
          detail,
          note: 'increase is on a few routes without clear concentration',
        };
      }
    } else {
      features.endpointConcentration = {
        direction: 'NEUTRAL',
        weight: 0,
        detail: { increaseTotal: round(total) },
        note: 'no meaningful per-route 5xx increase',
      };
    }
  }

  /* new fingerprints ------------------------------------------------------ */
  const nf = input.newFingerprint;
  if (nf.totalEvents > 0) {
    const detail = {
      newEvents: nf.newEvents,
      totalEvents: nf.totalEvents,
      share: round(nf.share),
    };
    if (nf.status === 'FIRING') {
      features.newFingerprint = {
        direction: 'CODE',
        weight: CAUSE_WEIGHTS.newFingerprintFiring,
        detail,
        note: `${nf.newEvents} of ${nf.totalEvents} errors have a fingerprint never seen in the baseline`,
      };
    } else if (nf.newEvents > 0) {
      features.newFingerprint = {
        direction: 'CODE',
        weight: CAUSE_WEIGHTS.newFingerprintPresent,
        detail,
        note: 'a few errors have a fingerprint absent from the baseline',
      };
    } else if (nf.totalEvents >= c.minCategoryEvents) {
      features.newFingerprint = {
        direction: 'NOT_CODE',
        weight: CAUSE_WEIGHTS.noNewFingerprint,
        detail,
        note: 'every error fingerprint also appeared in the baseline',
      };
    }
  }

  /* log categories --------------------------------------------------------- */
  const category = (
    pair: CountPair | null,
    weight: number,
    label: string,
  ): CauseFeature => {
    if (!pair) return unknown(`${label} counts unavailable`);
    const increase = pair.post - pair.baseline;
    const share = input.postErrorEvents > 0 ? increase / input.postErrorEvents : 0;
    const detail = {
      post: pair.post,
      baseline: pair.baseline,
      increase,
      shareOfErrors: round(Math.max(0, share)),
    };
    if (increase >= c.minCategoryEvents && share >= c.dominantCategoryShare) {
      return {
        direction: 'NOT_CODE',
        weight,
        detail,
        note: `${label} increased by ${increase} and explain ${Math.round(share * 100)}% of the errors`,
      };
    }
    return {
      direction: 'NEUTRAL',
      weight: 0,
      detail,
      note: `${label} did not increase materially`,
    };
  };
  features.dependencyTimeouts = category(
    input.dependency,
    CAUSE_WEIGHTS.dependencyTimeouts,
    'dependency timeouts/refusals',
  );
  features.hostResourceErrors = category(
    input.resource,
    CAUSE_WEIGHTS.hostResourceErrors,
    'host or resource errors',
  );
  if (input.oom) {
    const increase = input.oom.post - input.oom.baseline;
    features.oomKills =
      increase >= 1
        ? {
            direction: 'NOT_CODE',
            weight: CAUSE_WEIGHTS.oomKills,
            detail: { post: input.oom.post, baseline: input.oom.baseline },
            note: `${increase} out-of-memory event(s); resource exhaustion rather than a logic error`,
          }
        : {
            direction: 'NEUTRAL',
            weight: 0,
            detail: { post: input.oom.post, baseline: input.oom.baseline },
            note: 'no OOM events',
          };
  }

  /* spread across versions -------------------------------------------------- */
  if (input.errorsByVersion) {
    const entries = Object.entries(input.errorsByVersion).filter(([, n]) => n > 0);
    const total = entries.reduce((s, [, n]) => s + n, 0);
    if (total >= c.minCategoryEvents && entries.length >= 1) {
      const current = entries.filter(([v]) =>
        input.currentVersionHints.some(
          (h) => h && (v === h || v.includes(h) || h.includes(v)),
        ),
      );
      const currentCount = current.reduce((s, [, n]) => s + n, 0);
      const otherShare = current.length ? 1 - currentCount / total : null;
      const top = Math.max(...entries.map(([, n]) => n)) / total;
      const detail = {
        versions: entries.length,
        totalEvents: total,
        otherVersionShare: otherShare === null ? null : round(otherShare),
        topVersionShare: round(top),
      };
      if (otherShare !== null && otherShare >= c.crossVersionShare) {
        features.crossVersionSpread = {
          direction: 'NOT_CODE',
          weight: CAUSE_WEIGHTS.crossVersion,
          detail,
          note: `${Math.round(otherShare * 100)}% of errors come from versions other than the new release`,
        };
      } else if (otherShare === null && entries.length >= 2 && top < 0.65) {
        features.crossVersionSpread = {
          direction: 'NOT_CODE',
          weight: CAUSE_WEIGHTS.spreadVersions,
          detail,
          note: 'errors are spread across several versions',
        };
      } else {
        features.crossVersionSpread = {
          direction: 'NEUTRAL',
          weight: 0,
          detail,
          note: 'errors are concentrated in one version',
        };
      }
    }
  }

  /* verdict ------------------------------------------------------------------ */
  const all = Object.values(features);
  const codeScore = clamp(all.reduce((s, f) => s + f.weight, 0), -1, 1);
  const evidenceFor = all.filter((f) => f.weight > 0).map((f) => f.note);
  const evidenceAgainst = all.filter((f) => f.weight < 0).map((f) => f.note);
  const verdict =
    codeScore >= 0.4
      ? 'LIKELY_CODE_CHANGE'
      : codeScore <= -0.25
        ? 'LIKELY_NOT_CODE'
        : 'UNCERTAIN';
  return {
    verdict,
    codeScore: round(codeScore),
    features,
    evidenceFor,
    evidenceAgainst,
  };
}

function round(v: number, digits = 4): number {
  return Number(v.toFixed(digits));
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function isApplicationSourceFile(file: string): boolean {
  const normalized = file.replace(/\\/g, '/');
  if (/(^|\/)(__tests__|tests?|spec)(\/|\.|$)/i.test(normalized)) return false;
  if (/(^|\/)[^/]+\.(config|conf)\.[^/]+$/i.test(normalized)) return false;
  return /\.(c|cc|cpp|cs|go|java|js|jsx|mjs|php|py|rb|rs|ts|tsx)$/i.test(normalized);
}
