import { EMPTY_VALUE } from "./format";

/** Labels and formatting for the monitoring pages. Every value comes from the API. Nothing is filled in here. */

export const MONITORING_RANGES = [
  { value: "15m", label: "15 min" },
  { value: "1h", label: "1 hour" },
  { value: "6h", label: "6 hours" },
  { value: "24h", label: "24 hours" },
];

export const DEFAULT_MONITORING_RANGE = "1h";

/** Both monitoring pages refresh on this interval. */
export const MONITORING_REFRESH_MS = 30_000;

/** Label and tone for one telemetry source: "ok", "no_data", "unavailable" or "not_configured". */
export function telemetryStatusLabel(source) {
  switch (source?.status) {
    case "ok":
      return { tone: "good", label: "Connected" };
    case "no_data":
      return { tone: "muted", label: "No data in this range" };
    case "unavailable":
      return { tone: "bad", label: "Telemetry unavailable" };
    case "not_configured":
      return { tone: "muted", label: "Not configured" };
    default:
      return { tone: "muted", label: EMPTY_VALUE };
  }
}

export function formatRequestRate(value) {
  if (typeof value !== "number") return EMPTY_VALUE;
  return `${value.toFixed(value < 10 ? 2 : 1)} req/s`;
}

/** 5xx share as a percentage. The API sends a fraction from 0 to 1. */
export function formatServerErrorShare(value) {
  if (typeof value !== "number") return EMPTY_VALUE;
  return `${(value * 100).toFixed(2)}%`;
}

export function formatLatency(ms) {
  if (typeof ms !== "number") return EMPTY_VALUE;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatCount(value) {
  return typeof value === "number" ? String(Math.round(value)) : EMPTY_VALUE;
}

export function formatTargetState(value) {
  if (value === 1) return "Up";
  if (value === 0) return "Down";
  return EMPTY_VALUE;
}

/** Links from a deploy marker: the repository's deployments tab, and the first linked incident if any. */
export function deployMarkerLinks(projectId, marker) {
  const incidentId = marker?.incidentIds?.[0] ?? null;
  return {
    releaseHref: `/repositories/${projectId}?tab=deployments`,
    incidentHref: incidentId ? `/incidents/${incidentId}` : null,
  };
}

const CHECK_LABELS = {
  postgres: "Postgres",
  redis: "Redis",
  prometheus: "Prometheus",
  loki: "Loki",
  queue: "Job queue",
};

export function systemCheckLabel(check) {
  return CHECK_LABELS[check?.name] ?? check?.label ?? EMPTY_VALUE;
}

export function systemCheckStateLabel(check) {
  if (check?.status === "ok") return "Reachable";
  if (check?.error === "timeout") return "Timed out";
  if (check?.error === "unreachable") return "Unreachable";
  return "Down";
}

export function formatTimeOfDay(value) {
  if (!value) return EMPTY_VALUE;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return EMPTY_VALUE;
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/**
 * Share of requests that failed with a 5xx over the range, across several projects'
 * metrics responses. Each point is weighted by its request rate. Returns null when no
 * point has requests, so the UI shows "no data" instead of a false 0%.
 */
export function fleetServerErrorRate(responses) {
  let errors = 0;
  let requests = 0;
  for (const response of responses) {
    for (const point of response?.points ?? []) {
      if (point.requestRate == null || point.serverErrorShare == null) continue;
      errors += point.requestRate * point.serverErrorShare;
      requests += point.requestRate;
    }
  }
  return requests > 0 ? errors / requests : null;
}