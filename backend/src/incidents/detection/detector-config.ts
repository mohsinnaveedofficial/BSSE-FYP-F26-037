import { NoiseConfig } from '../fingerprint/noise-filter';
import { ParserOptions } from '../stack-trace/stack-trace.types';
import { validatePathMapping } from '../stack-trace/frame-resolver';

/**
 * Every tunable of the detection layer, with its default. The values here are
 * the single source of truth; docs/DETECTION.md mirrors them.
 */
export interface DetectorConfig {
  windows: {
    /** Fast post-deploy check (minutes after the deploy). */
    fastMinutes: number;
    /** Slow post-deploy check (minutes after the deploy). */
    slowMinutes: number;
    /** Baseline length = post window length x this factor. */
    baselineMultiplier: number;
    /** Width of one count bucket and one latency sample, in seconds. */
    stepSeconds: number;
    /** Also compare with the same clock window on previous days. */
    seasonalBaselines: boolean;
    /** How many hours back each seasonal baseline sits (default: 24 h). */
    seasonalOffsetHours: number[];
    /** Look-back used as the reference crash rate. */
    crashLookbackHours: number;
    /** Look-back for the set of known fingerprints. */
    fingerprintLookbackMinutes: number;
    /** Crashes in the first seconds after a deploy are rollout noise. */
    crashGraceSeconds: number;
    /** Max Loki lines fetched per window for fingerprinting. */
    maxLogLines: number;
    /** Telemetry arrives late; windows end this many seconds before "now". */
    ingestionLagSeconds: number;
  };
  monitor: {
    /** Run the ongoing monitor (not tied to a release). */
    enabled: boolean;
    intervalMinutes: number;
    windowMinutes: number;
    /** A release deployed within this many minutes counts as correlated. */
    correlationLookbackMinutes: number;
  };
  stats: {
    /** Family-wise significance per check, after Holm correction. */
    alpha: number;
    /** Adjusted p-value that counts as strong evidence on its own. */
    strongAlpha: number;
    /** Checks with raw p below this but not firing are stored as near misses. */
    nearMissAlpha: number;
    /** Significance for ongoing monitor ticks (many looks per day). */
    monitorAlpha: number;
    /** Significance of the crash fast path. */
    crashAlpha: number;
    /** Raw p-value that suffices for a rate signal when a new fingerprint exists. */
    newFingerprintAlpha: number;
    dispersion: {
      /** Buckets needed to estimate overdispersion from the baseline. */
      minBuckets: number;
      /** Dispersion used when it cannot be estimated. */
      fallback: number;
      max: number;
    };
  };
  guards: {
    /** Minimum requests in the post window (rate signals). */
    minRequests: number;
    /** Minimum events above the expected count. */
    minAbsoluteIncrease: number;
    /** Minimum rate ratio post/baseline. */
    minRelativeIncrease: number;
    /** Minimum increase of the 5xx share, as a fraction (0.005 = 0.5 pp). */
    minShareIncrease: number;
    /** Rate ratio that, with strongAlpha, fires without confirmation. */
    strongRatio: number;
    latency: {
      /** Fixed histogram boundary in seconds; null selects the baseline p99 boundary. */
      thresholdSeconds: number | null;
      /** Minimum rate ratio of requests slower than the selected boundary. */
      minRelativeIncrease: number;
      strongRatio: number;
      /** Rolling window for each histogram bucket sample, in seconds. */
      rangeSeconds: number;
    };
    crash: {
      /** Crashes in the post window needed for the fast path. */
      minCrashes: number;
      /**
       * Seconds the scrape target must be down (up == 0) after the grace period
       * before it counts as a crash, without any restart count or HTTP data.
       */
      minDownSeconds: number;
    };
    newFingerprint: {
      /** Events in baseline-absent fingerprints needed to count. */
      minEvents: number;
      /** Share of the post-window error events they must make up. */
      minShare: number;
    };
  };
  confirmation: {
    /** LOW severity candidates need a second signal or a second window. */
    requireForLowSeverity: boolean;
    /** Consecutive monitor ticks required (monitor mode). */
    monitorConsecutiveTicks: number;
    /**
     * Monitor mode: largest share of a window that may overlap the window in
     * which the candidate first appeared. Confirmation needs evidence outside
     * that overlap, so one anomalous bucket cannot confirm itself. 0 means
     * windows must not overlap at all.
     */
    monitorMaxOverlapFraction: number;
  };
  severity: {
    critical: { crashes: number; affectedShare: number; sustainedShare: number };
    high: {
      crashes: number;
      affectedShare: number;
      sustainedShare: number;
      latencyRatio: number;
    };
    medium: {
      crashes: number;
      affectedShare: number;
      latencyRatio: number;
      errorsPerRequest: number;
    };
    /** Duration at which the "sustained" thresholds apply. */
    sustainedMinutes: number;
  };
  cause: {
    /** Onset within this many seconds of the deploy counts as "at deploy". */
    onsetToleranceSeconds: number;
    /** Share of errors on one route that counts as a specific endpoint. */
    endpointConcentrationShare: number;
    /** Spearman correlation at which the ramp is called gradual. */
    gradualCorrelation: number;
    /** Share of post errors from other versions that counts as "not the new code". */
    crossVersionShare: number;
    /** Minimum events of a category (OOM, dependency, resource) to report it. */
    minCategoryEvents: number;
    /** Share of errors a category must explain to weigh against the code. */
    dominantCategoryShare: number;
  };
  /** Number of application frames hashed into a fingerprint. */
  fingerprintFrames: number;
  parser: ParserOptions;
  noise: NoiseConfig;
  queries: QueryTemplates;
}

export interface QueryTemplates {
  errorLogs: {
    /** Loki: error events per bucket. */
    count: string;
    /** Loki: the error lines themselves (fingerprinting). */
    lines: string;
    /** Loki line-filter regex that defines "an error log line". */
    errorFilter: string;
  };
  http: {
    /** Prometheus: 5xx responses per bucket. */
    errors5xx: string;
    /** Prometheus: all responses per bucket. */
    requests: string;
  };
  latency: {
    /** Prometheus: cumulative latency histogram bucket increments. */
    p95: string;
  };
  crashes: {
    processRestarts: string;
    /** Scrape target down: number of `step`-sized samples with up == 0 in the window. */
    targetDown: string;
    /** Kubernetes restart counter. Disabled: the bench and production stacks run without it. */
    containerRestarts: string;
    /** Loki: process exit lines. Crash count = max of the three sources. */
    logExits: string;
  };
  hints: {
    oomLogs: string;
    dependencyLogs: string;
    resourceLogs: string;
    errorsByVersion: string;
    errors5xxByRoute: string;
  };
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
  ? U[]
  : T[K] extends object
  ? DeepPartial<T[K]>
  : T[K];
};

/**
 * Query templates. Placeholders:
 *  {{selector}}     Loki stream selector from the project labels
 *  {{jobMatcher}}   Prometheus `job="x", ` (empty when no job is set)
 *  {{job}}          raw (escaped) job name
 *  {{step}}         bucket width, e.g. 30s
 *  {{range}}        rate()/increase() range, e.g. 1m
 *  {{window}}       full evaluation window, e.g. 180s
 *  {{errorFilter}}  line filter that selects error lines
 *  {{noise}}        `!~` line filters generated from the ignore list
 * An empty template disables that query.
 */
/**
 * RE2 source for "this log line is an error". JSON loggers differ in spacing:
 * Pino writes `"level":50`, Python's json.dumps writes `"level": "error"`. Both
 * forms are accepted, so error lines from either stack reach the error count.
 */
export const ERROR_LINE_PATTERN =
  '^\\s*\\{.*("level(?:name)?"\\s*:\\s*("(error|fatal|ERROR|FATAL|CRITICAL|critical)"|50|60)|"statusCode"\\s*:\\s*5\\d\\d)|^\\s*[^{\\s].*(?i:\\b(error|exception|fatal|traceback)\\b)';

export const DEFAULT_QUERIES: QueryTemplates = {
  errorLogs: {
    errorFilter: `|~ \`${ERROR_LINE_PATTERN}\``,
    count:
      'sum(count_over_time({{selector}} {{errorFilter}} {{noise}} [{{step}}]))',
    lines: '{{selector}} {{errorFilter}} {{noise}}',
  },
  http: {
    errors5xx:
      'sum(increase(http_requests_total{{{jobMatcher}}status_code=~"5.."}[{{step}}]))',
    requests: 'sum(increase(http_requests_total{{{jobMatcher}}}[{{step}}]))',
  },
  latency: {
    p95: 'sum by (le) (increase(http_request_duration_seconds_bucket{{{jobMatcher}}}[{{range}}]))',
  },
  crashes: {
    processRestarts:
      'sum(changes(process_start_time_seconds{{{jobMatcher}}}[{{window}}])) or vector(0)',
    targetDown:
      'sum(count_over_time((up{{{jobMatcher}}} == 0)[{{window}}:{{step}}])) or vector(0)',
    // Empty: disabled. kube_pod_container_status_restarts_total is not exported by this stack,
    // so the old query always returned 0 and could never fire.
    containerRestarts: '',
    logExits:
      'sum(count_over_time({{selector}} |~ `(?i)(uncaughtException|unhandledRejection|FATAL ERROR|heap out of memory|OOMKilled|Segmentation fault|SIGSEGV|SIGKILL|exited with code [1-9]|exit code [1-9]|process exited|worker died|Killed process)` [{{window}}])) or vector(0)',
  },
  hints: {
    oomLogs:
      'sum(count_over_time({{selector}} |~ `(?i)(OOMKilled|heap out of memory|MemoryError|Cannot allocate memory|out of memory|Killed process)` [{{window}}])) or vector(0)',
    dependencyLogs:
      'sum(count_over_time({{selector}} |~ `(?i)(ETIMEDOUT|ECONNREFUSED|ESOCKETTIMEDOUT|EAI_AGAIN|ENOTFOUND|ReadTimeout|ConnectTimeout|upstream (request )?timeout|connection timed out|503 Service Unavailable|circuit breaker)` [{{window}}])) or vector(0)',
    resourceLogs:
      'sum(count_over_time({{selector}} |~ `(?i)(ENOSPC|EMFILE|ENFILE|ENOMEM|no space left on device|too many open files|disk quota|cannot allocate|connection pool (exhausted|timeout)|too many connections)` [{{window}}])) or vector(0)',
    errorsByVersion:
      'sum by (version) (count_over_time({{selector}} {{errorFilter}} {{noise}} [{{window}}]))',
    errors5xxByRoute:
      'sum by (route) (increase(http_requests_total{{{jobMatcher}}status_code=~"5.."}[{{window}}]))',
  },
};

export const DEFAULT_DETECTOR_CONFIG: DetectorConfig = {
  windows: {
    fastMinutes: 3,
    slowMinutes: 15,
    baselineMultiplier: 1,
    stepSeconds: 30,
    seasonalBaselines: true,
    seasonalOffsetHours: [24],
    crashLookbackHours: 6,
    fingerprintLookbackMinutes: 60,
    crashGraceSeconds: 30,
    maxLogLines: 1000,
    ingestionLagSeconds: 15,
  },
  monitor: {
    enabled: false,
    intervalMinutes: 5,
    windowMinutes: 15,
    correlationLookbackMinutes: 120,
  },
  stats: {
    alpha: 0.01,
    strongAlpha: 1e-4,
    nearMissAlpha: 0.1,
    monitorAlpha: 0.0001,
    crashAlpha: 1e-3,
    newFingerprintAlpha: 0.05,
    dispersion: { minBuckets: 6, fallback: 1.5, max: 10 },
  },
  guards: {
    minRequests: 20,
    minAbsoluteIncrease: 5,
    minRelativeIncrease: 2.0,
    minShareIncrease: 0.005,
    strongRatio: 3,
    latency: {
      thresholdSeconds: null,
      minRelativeIncrease: 1.5,
      strongRatio: 2,
      rangeSeconds: 60,
    },
    crash: { minCrashes: 2, minDownSeconds: 30 },
    newFingerprint: { minEvents: 5, minShare: 0.2 },
  },
  confirmation: {
    requireForLowSeverity: true,
    monitorConsecutiveTicks: 2,
    monitorMaxOverlapFraction: 0.1,
  },
  severity: {
    critical: { crashes: 3, affectedShare: 0.25, sustainedShare: 0.1 },
    high: {
      crashes: 2,
      affectedShare: 0.1,
      sustainedShare: 0.05,
      latencyRatio: 4,
    },
    medium: {
      crashes: 1,
      affectedShare: 0.02,
      latencyRatio: 2,
      errorsPerRequest: 0.05,
    },
    sustainedMinutes: 10,
  },
  cause: {
    onsetToleranceSeconds: 90,
    endpointConcentrationShare: 0.6,
    gradualCorrelation: 0.7,
    crossVersionShare: 0.35,
    minCategoryEvents: 3,
    dominantCategoryShare: 0.3,
  },
  fingerprintFrames: 3,
  parser: {},
  noise: {},
  queries: DEFAULT_QUERIES,
};

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function merge<T>(base: T, override: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return (override === undefined ? base : override) as T;
  }
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    out[key] = merge((base as Record<string, unknown>)[key], value);
  }
  return out as T;
}

/** Merge overrides over the defaults (arrays are replaced, not concatenated). */
export function resolveDetectorConfig(
  ...overrides: Array<DeepPartial<DetectorConfig> | undefined>
): DetectorConfig {
  let cfg: DetectorConfig = structuredClone(DEFAULT_DETECTOR_CONFIG);
  for (const o of overrides) {
    if (o) cfg = merge(cfg, o);
  }
  return cfg;
}

/** Human-readable problems with a resolved config; empty when valid. */
export function validateDetectorConfig(cfg: DetectorConfig): string[] {
  const problems: string[] = [];
  const prob = (name: string, v: number) => {
    if (!(v > 0 && v < 1)) problems.push(`${name} must be in (0, 1), got ${v}`);
  };
  const positive = (name: string, v: number) => {
    if (!(Number.isFinite(v) && v > 0)) {
      problems.push(`${name} must be a positive number, got ${v}`);
    }
  };
  prob('stats.alpha', cfg.stats.alpha);
  prob('stats.strongAlpha', cfg.stats.strongAlpha);
  prob('stats.nearMissAlpha', cfg.stats.nearMissAlpha);
  prob('stats.monitorAlpha', cfg.stats.monitorAlpha);
  prob('stats.crashAlpha', cfg.stats.crashAlpha);
  prob('stats.newFingerprintAlpha', cfg.stats.newFingerprintAlpha);
  if (cfg.stats.strongAlpha > cfg.stats.alpha) {
    problems.push('stats.strongAlpha must not exceed stats.alpha');
  }
  positive('windows.fastMinutes', cfg.windows.fastMinutes);
  positive('windows.slowMinutes', cfg.windows.slowMinutes);
  positive('windows.stepSeconds', cfg.windows.stepSeconds);
  positive('windows.baselineMultiplier', cfg.windows.baselineMultiplier);
  if (cfg.windows.fastMinutes >= cfg.windows.slowMinutes) {
    problems.push('windows.fastMinutes must be smaller than windows.slowMinutes');
  }
  if (cfg.guards.minRelativeIncrease < 1) {
    problems.push('guards.minRelativeIncrease must be >= 1');
  }
  if (cfg.guards.latency.minRelativeIncrease < 1) {
    problems.push('guards.latency.minRelativeIncrease must be >= 1');
  }
  if (
    cfg.guards.latency.thresholdSeconds !== null &&
    (!Number.isFinite(cfg.guards.latency.thresholdSeconds) ||
      cfg.guards.latency.thresholdSeconds <= 0)
  ) {
    problems.push('guards.latency.thresholdSeconds must be null or a positive finite number');
  }
  if (cfg.stats.dispersion.fallback < 1) {
    problems.push('stats.dispersion.fallback must be >= 1');
  }
  positive('guards.crash.minCrashes', cfg.guards.crash.minCrashes);
  const overlap = cfg.confirmation.monitorMaxOverlapFraction;
  if (!(overlap >= 0 && overlap < 1)) {
    problems.push(`confirmation.monitorMaxOverlapFraction must be in [0, 1), got ${overlap}`);
  }
  problems.push(...validatePathMapping(cfg.parser.pathMapping));
  return problems;
}
