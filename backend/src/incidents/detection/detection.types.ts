import { IncidentSeverity } from '../enums/incident-severity.enum';

export type SignalName = 'errorLogs' | 'http5xx' | 'latencyTail' | 'crashes';

export interface HistogramBucketSeries {
  /** Prometheus histogram upper-bound label, including "+Inf". */
  upperBound: string;
  /** Incremental bucket counts per query step. */
  counts: number[];
}

export type SignalStatus = 'FIRING' | 'NEAR_MISS' | 'OK' | 'INSUFFICIENT_DATA';

export type DetectionMode =
  | 'RELEASE_FAST'
  | 'RELEASE_SLOW'
  | 'RELEASE_CUSTOM'
  | 'MONITOR';

/** Raw telemetry for one time window, independent of where it came from. */
export interface WindowData {
  label: string;
  startMs: number;
  endMs: number;
  stepSeconds: number;
  /** Error events per bucket, null when the query was unavailable. */
  errorLogs: number[] | null;
  /** All HTTP responses per bucket. */
  requests: number[] | null;
  /** 5xx responses per bucket. */
  errors5xx: number[] | null;
  /** Cumulative histogram bucket increments, sampled at the query step. */
  latencyBuckets: HistogramBucketSeries[] | null;
  /** Crash or restart events in the window, null when unavailable. */
  crashes: number | null;
  /** Seconds over which `crashes` was counted (window minus grace period). */
  crashSeconds: number;
  /**
   * Seconds the scrape target reported up == 0 in the counted part of the post
   * window. Absent in older stored windows; null when the query is unavailable.
   */
  targetDownSeconds?: number | null;
}

/** Long look-back used as the reference rate for rare crash events. */
export interface CrashReference {
  count: number;
  seconds: number;
}

export type Scalar = number | string | boolean | null;

export interface GuardResult {
  name: string;
  passed: boolean;
  value: Scalar;
  threshold: Scalar;
  description: string;
}

export interface SignalComparison {
  baseline: string;
  valid: boolean;
  note?: string;
  test: string;
  observed: Record<string, Scalar>;
  statistic: Record<string, Scalar>;
  guards: GuardResult[];
  guardsPassed: boolean;
  pValue: number | null;
  /** Point estimate of the effect (rate ratio). */
  ratio: number | null;
}

/** Output of one per-signal test, before multiple-testing correction. */
export interface SignalEvaluation {
  signal: SignalName;
  /** Null when the signal could not be evaluated. */
  comparison: SignalComparison | null;
  comparisons: SignalComparison[];
  unavailableReason?: string;
}

export interface SignalResult {
  signal: SignalName;
  status: SignalStatus;
  reason: string;
  pValue: number | null;
  adjustedPValue: number | null;
  /** Significance level the adjusted p-value was compared with. */
  alpha: number | null;
  ratio: number | null;
  guardsPassed: boolean;
  /** The first guard that failed, if any. */
  blockedBy: string | null;
  chosenBaseline: string | null;
  comparisons: SignalComparison[];
}

export interface NewFingerprintEvidence {
  status: SignalStatus;
  /** Events in fingerprints absent from every baseline. */
  newEvents: number;
  totalEvents: number;
  share: number;
  newFingerprints: Array<{
    fingerprint: string;
    count: number;
    message: string;
    topFrame?: string;
  }>;
  thresholds: { minEvents: number; minShare: number };
  reason: string;
}

export interface ImpactMetrics {
  /** Share of requests that failed with 5xx in the post window, if known. */
  affectedShare: number | null;
  /** Error log events per request in the post window, if known. */
  errorsPerRequest: number | null;
  durationMinutes: number;
  crashCount: number;
  latencyRatio: number | null;
}

export interface SeverityAssessment {
  severity: IncidentSeverity;
  impact: ImpactMetrics;
  /** Which rule produced the level, e.g. "HIGH: affectedShare 0.12 >= 0.10". */
  rule: string;
  sustainedBump: boolean;
}

export type FirePath =
  | 'CRASH_FAST_PATH'
  | 'NEW_FINGERPRINT'
  | 'MULTI_SIGNAL'
  | 'STRONG_SINGLE_SIGNAL'
  | 'IMPACT_SEVERITY'
  | 'CONSECUTIVE_WINDOW';

export interface ConfirmationState {
  required: boolean;
  /** Signals that were significant but are waiting for confirmation. */
  pending: SignalName[];
  /** Signals pending in the previous window. */
  previousPending: SignalName[];
  /**
   * Monitor mode: end time (ms) of the first window in which the pending signals
   * appeared. A confirming window must not overlap it by more than the configured
   * fraction. Null when nothing is pending.
   */
  pendingSinceMs?: number | null;
  confirmedBy: 'NONE' | 'MULTI_SIGNAL' | 'NEW_FINGERPRINT' | 'CONSECUTIVE_WINDOW';
  note: string;
}

export interface DecisionRecord {
  fired: boolean;
  path: FirePath | null;
  severity: IncidentSeverity;
  reason: string;
  signals: SignalResult[];
  newFingerprint: NewFingerprintEvidence;
  confirmation: ConfirmationState;
  severityDetail: SeverityAssessment;
  /** Signals that did not fire but were close, kept for threshold tuning. */
  nearMisses: Array<{
    signal: SignalName | 'newFingerprint';
    pValue: number | null;
    ratio: number | null;
    blockedBy: string | null;
    reason: string;
  }>;
  /** The correction applied: m tests, Holm. */
  correction: { method: 'holm'; tests: number; alpha: number };
}

export interface CauseFeature {
  /** Which way this feature pushes the code-change hypothesis. */
  direction: 'CODE' | 'NOT_CODE' | 'NEUTRAL' | 'UNKNOWN';
  weight: number;
  detail: Record<string, Scalar>;
  note: string;
}

export interface CauseHints {
  verdict: 'LIKELY_CODE_CHANGE' | 'LIKELY_NOT_CODE' | 'UNCERTAIN';
  /** Sum of signed feature weights, in [-1, 1]. */
  codeScore: number;
  features: {
    onsetAtDeploy: CauseFeature;
    gradualOnset: CauseFeature;
    endpointConcentration: CauseFeature;
    newFingerprint: CauseFeature;
    noApplicationSourceChanges: CauseFeature;
    dependencyTimeouts: CauseFeature;
    hostResourceErrors: CauseFeature;
    oomKills: CauseFeature;
    crossVersionSpread: CauseFeature;
  };
  evidenceFor: string[];
  evidenceAgainst: string[];
}

export interface QueryRecord {
  name: string;
  source: 'loki' | 'prometheus';
  window: string;
  query: string;
  start: string;
  end: string;
  ok: boolean;
  error?: string;
}

export type ReleaseCorrelation =
  | {
    kind: 'RELEASE';
    releaseId: string;
    minutesSinceDeploy: number;
  }
  | {
    kind: 'RECENT_RELEASE';
    releaseId: string;
    minutesSinceDeploy: number;
  }
  | { kind: 'NONE'; lastReleaseId: string | null; minutesSinceDeploy: number | null };

/** Everything stored for one detection run: why it fired or did not. */
export interface DetectionRecord {
  schemaVersion: 1;
  mode: DetectionMode;
  releaseCorrelation: ReleaseCorrelation;
  windows: {
    post: { start: string; end: string; minutes: number };
    baselines: Array<{ label: string; start: string; end: string }>;
    stepSeconds: number;
  };
  decision: DecisionRecord;
  causeHints: CauseHints;
  /** Queries issued, with their outcome. */
  queries: QueryRecord[];
  noise: { ignored: Record<string, number>; rules: string[] };
  grouping: { considered: number; unparsed: number; groups: number };
  /** Effective thresholds, so a stored decision can be re-read later. */
  config: Record<string, unknown>;
  evaluatedAt: string;
}
