import { normalizeApiError } from "./api/client";

/** Labels and rules for remediations. Mirrors backend/src/remediations/enums. */

export const REMEDIATION_TYPE_LABELS = {
  ROLLBACK: "Rollback",
  PROPOSE_PR: "Propose PR",
  NOTIFY_ONLY: "Notify only",
};

export const REMEDIATION_STATUS_LABELS = {
  PENDING: "Pending approval",
  APPROVED: "Approved, queued",
  REJECTED: "Rejected",
  EXECUTING: "Executing",
  SUCCEEDED: "Succeeded",
  FAILED: "Failed",
  REFUSED: "Refused",
  EXPIRED: "Expired",
};

/** Tailwind-free tone keys, mapped to colours in the UI components. */
export const REMEDIATION_STATUS_TONE = {
  PENDING: "warn",
  APPROVED: "warn",
  EXECUTING: "warn",
  SUCCEEDED: "good",
  FAILED: "bad",
  REFUSED: "bad",
  REJECTED: "muted",
  EXPIRED: "muted",
};

/** Statuses where a decision is still open, so a second request of the same type is refused. */
export const OPEN_REMEDIATION_STATUSES = ["PENDING", "APPROVED", "EXECUTING"];

/** Statuses the execution poll watches. APPROVED is queued and becomes EXECUTING when the job starts. */
export const IN_FLIGHT_REMEDIATION_STATUSES = ["APPROVED", "EXECUTING"];

export const EXECUTION_POLL_INTERVAL_MS = 5000;

export function isInFlight(remediation) {
  return IN_FLIGHT_REMEDIATION_STATUSES.includes(remediation?.status);
}

export function isOpen(remediation) {
  return OPEN_REMEDIATION_STATUSES.includes(remediation?.status);
}

/** Refetch interval for TanStack Query: poll while any remediation is in flight. */
export function executionPollInterval(items) {
  return (items ?? []).some(isInFlight) ? EXECUTION_POLL_INTERVAL_MS : false;
}

/**
 * The confidence is a rule-based score. It is shown as an uncalibrated score,
 * never as a probability.
 */
export function formatUncalibratedScore(confidence) {
  if (typeof confidence !== "number") return "No score recorded";
  return `Uncalibrated score ${confidence.toFixed(2)} (not a probability)`;
}

/** Who created a remediation, as far as the API tells us. User names are not exposed to this view. */
export function requestedByLabel(remediation) {
  if (remediation?.recommendedBy === "system") return "OpsIntel rules";
  if (remediation?.requestedByMember) return "Member request";
  return "Admin request";
}

/**
 * Short release reference such as "release 8f31c2a". Falls back to the id when
 * the SHA is not in the loaded release list, because remediation responses
 * carry only release ids.
 */
export function releaseRef(releaseId, releasesById) {
  if (!releaseId) return null;
  const release = releasesById?.[releaseId];
  return release?.sha
    ? `release ${release.sha.slice(0, 7)}`
    : `release ${releaseId.slice(0, 8)}`;
}

export function newIdempotencyKey() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Maps a remediation API error to a sentence for the user. Non-remediation
 * errors fall back to the generic API message.
 */
export function remediationErrorMessage(error) {
  const status = error?.response?.status;
  const data = error?.response?.data;
  if (status === 403) {
    return "Only admins and super admins can approve or reject. Ask an admin to review this request.";
  }
  if (status === 404) {
    return "This remediation was not found, or it belongs to another team.";
  }
  if (status === 501) {
    return "This action is not available yet.";
  }
  if (status === 409) {
    if (data?.code === "SAFETY_REFUSED") {
      const reasons = (data.safetyBlocks ?? []).map((b) => b.message).filter(Boolean);
      return reasons.length
        ? `Refused by safety rules: ${reasons.join(" ")}`
        : "Refused by safety rules.";
    }
    return normalizeApiError(error).message || "This remediation was already decided or has expired.";
  }
  return normalizeApiError(error).message;
}

/** Plain-language list of what a rollback does, used in the confirmation dialog. */
export function rollbackConsequences({ badRef, previousRef, projectName }) {
  return [
    `Redeploys ${previousRef} (the previous release) to production${projectName ? ` for ${projectName}` : ""}.`,
    badRef ? `Replaces the current ${badRef}.` : null,
    "The rollback cannot be undone automatically. Reversing it needs a new deploy.",
    "Health and recovery are checked after the deploy. If either fails, the incident stays open.",
  ].filter(Boolean);
}
