/**
 * The telemetry scope of a project: its Prometheus job and its Loki labels.
 *
 * Detection and monitoring may only query data that this scope selects. A
 * project without a scope is never queried. There is no fallback label such as
 * `app="nest-demo"` and no query without a job filter.
 */

/** Skip reason when the project has no Prometheus job or no Loki labels. */
export const TELEMETRY_NOT_CONFIGURED = 'NOT_CONFIGURED';
/** Skip reason when a stored job or label value is not safe to put in a query. */
export const TELEMETRY_INVALID_CONFIGURATION = 'INVALID_CONFIGURATION';

export type TelemetrySkipReason =
  typeof TELEMETRY_NOT_CONFIGURED | typeof TELEMETRY_INVALID_CONFIGURATION;

export type TelemetryField = 'prometheusJob' | 'lokiLabels';

export const PROMETHEUS_JOB_PATTERN = /^[A-Za-z0-9_.:/-]{1,128}$/;
const LOKI_LABEL_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
export const MAX_LOKI_LABELS = 8;
export const MAX_LOKI_LABEL_VALUE_LENGTH = 200;

/** Thrown when a query builder is asked for a project without a valid scope. */
export class TelemetryScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TelemetryScopeError';
  }
}

/** True when the string contains an ASCII control character (code 0-31 or 127). */
export function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

/** Escapes a value for a double-quoted PromQL or LogQL string. */
export function escapeLabelValue(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n');
}

export function isValidPrometheusJob(job: unknown): job is string {
  return typeof job === 'string' && PROMETHEUS_JOB_PATTERN.test(job);
}

/** Returns a copy of valid Loki labels, or null when the labels are missing, empty or unsafe. */
export function validLokiLabels(
  labels: unknown,
): Record<string, string> | null {
  if (!labels || typeof labels !== 'object' || Array.isArray(labels))
    return null;
  const entries = Object.entries(labels);
  if (entries.length === 0 || entries.length > MAX_LOKI_LABELS) return null;
  const out: Record<string, string> = {};
  for (const [name, value] of entries) {
    if (!LOKI_LABEL_NAME_PATTERN.test(name)) return null;
    if (typeof value !== 'string' || value.length === 0) return null;
    if (
      value.length > MAX_LOKI_LABEL_VALUE_LENGTH ||
      hasControlCharacter(value)
    )
      return null;
    out[name] = value;
  }
  return out;
}

/** LogQL stream selector from valid labels, or null. */
export function lokiSelector(labels: unknown): string | null {
  const valid = validLokiLabels(labels);
  if (!valid) return null;
  const pairs = Object.entries(valid).map(
    ([name, value]) => `${name}="${escapeLabelValue(value)}"`,
  );
  return `{${pairs.join(', ')}}`;
}

export interface TelemetryScope {
  prometheusJob: string;
  lokiLabels: Record<string, string>;
  lokiSelector: string;
}

export type TelemetryScopeResult =
  | { ok: true; scope: TelemetryScope }
  | {
      ok: false;
      reason: TelemetrySkipReason;
      missing: TelemetryField[];
      message: string;
    };

/**
 * The scope of a project, or the reason it cannot be queried. `missing` lists
 * the fields that are not set. `invalid` values are set but unsafe.
 */
export function resolveTelemetryScope(project: {
  prometheusJob: string | null;
  lokiLabels: Record<string, string> | null;
}): TelemetryScopeResult {
  const missing: TelemetryField[] = [];
  if (!project.prometheusJob) missing.push('prometheusJob');
  if (!project.lokiLabels || Object.keys(project.lokiLabels).length === 0) {
    missing.push('lokiLabels');
  }
  if (missing.length > 0) {
    return {
      ok: false,
      reason: TELEMETRY_NOT_CONFIGURED,
      missing,
      message: `Telemetry is not configured: ${missing.join(' and ')} not set. Detection was skipped.`,
    };
  }

  const invalid: TelemetryField[] = [];
  if (!isValidPrometheusJob(project.prometheusJob))
    invalid.push('prometheusJob');
  const labels = validLokiLabels(project.lokiLabels);
  if (!labels) invalid.push('lokiLabels');
  if (
    invalid.length > 0 ||
    !labels ||
    !isValidPrometheusJob(project.prometheusJob)
  ) {
    return {
      ok: false,
      reason: TELEMETRY_INVALID_CONFIGURATION,
      missing: invalid,
      message: `Telemetry configuration is not valid: ${invalid.join(' and ')}. Detection was skipped.`,
    };
  }

  return {
    ok: true,
    scope: {
      prometheusJob: project.prometheusJob,
      lokiLabels: labels,
      lokiSelector: lokiSelector(labels) as string,
    },
  };
}

/** Thrown by the detector before any query when the project has no valid scope. */
export class TelemetryNotConfiguredError extends Error {
  constructor(readonly result: Extract<TelemetryScopeResult, { ok: false }>) {
    super(result.message);
    this.name = 'TelemetryNotConfiguredError';
  }
}
