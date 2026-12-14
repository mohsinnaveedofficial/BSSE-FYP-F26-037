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

// ─── Fix attempts (backend: remediations/fix-pr) ────────────────────────────

export const FIX_ATTEMPT_STATUS_LABELS = {
  QUEUED: "Queued",
  PREPARING: "Preparing",
  DRAFTING: "Drafting",
  VALIDATING_PATCH: "Validating patch",
  TESTING: "Testing",
  TESTS_PASSED: "Tests passed",
  TESTS_FAILED: "Tests failed",
  PR_OPENED: "PR opened",
  FAILED: "Failed",
  ABANDONED: "Abandoned",
  EXPIRED: "Expired",
};

export const FIX_ATTEMPT_TONE = {
  QUEUED: "warn",
  PREPARING: "warn",
  DRAFTING: "warn",
  VALIDATING_PATCH: "warn",
  TESTING: "warn",
  TESTS_PASSED: "warn",
  PR_OPENED: "good",
  TESTS_FAILED: "bad",
  FAILED: "bad",
  ABANDONED: "muted",
  EXPIRED: "muted",
};

/** Attempts the job is still working on. The panel polls while any is listed here. */
export const FIX_ATTEMPT_RUNNING_STATUSES = [
  "QUEUED",
  "PREPARING",
  "DRAFTING",
  "VALIDATING_PATCH",
  "TESTING",
  "TESTS_PASSED",
];

/** Ordered steps for the tracker. Each key is a status the job writes. */
export const FIX_ATTEMPT_STEPS = [
  { key: "PREPARING", label: "Preparing" },
  { key: "DRAFTING", label: "Drafting" },
  { key: "VALIDATING_PATCH", label: "Validating patch" },
  { key: "TESTING", label: "Testing" },
  { key: "TESTS_PASSED", label: "Tests passed" },
  { key: "PR_OPENED", label: "PR opened" },
];

export function isFixAttemptRunning(attempt) {
  return FIX_ATTEMPT_RUNNING_STATUSES.includes(attempt?.status);
}

/** Refetch interval for a list or a single attempt: poll every 5 seconds while any attempt is running. */
export function fixAttemptPollInterval(data) {
  const items = Array.isArray(data) ? data : data ? [data] : [];
  return items.some(isFixAttemptRunning) ? EXECUTION_POLL_INTERVAL_MS : false;
}

/**
 * Index of the furthest step the attempt reached, read from the stored records
 * (not from invented progress). -1 when nothing was recorded.
 */
export function furthestFixStep(attempt) {
  if (!attempt) return -1;
  if (attempt.status === "PR_OPENED") return FIX_ATTEMPT_STEPS.length - 1;
  if (attempt.status === "TESTS_PASSED") return 4;
  if (attempt.patchedTest) return 3;
  if (attempt.validation || attempt.patch) return 2;
  if ((attempt.iterations ?? 0) > 0) return 1;
  if (attempt.baselineTest) return 0;
  return -1;
}

/** One plain sentence about what happened to the repository. */
export function fixAttemptOutcomeText(attempt) {
  switch (attempt?.status) {
    case "PR_OPENED":
      return "A pull request is open. A person must review and merge it. OpsIntel never merges.";
    case "TESTS_FAILED":
      return "The tests did not pass, so no pull request was opened. Nothing was changed in your repository.";
    case "FAILED":
      return "The attempt stopped before a pull request was opened. Nothing was changed in your repository.";
    case "ABANDONED":
      return "The attempt was stopped before a pull request was opened. Nothing was changed in your repository.";
    case "EXPIRED":
      return "The attempt was queued but never started, so it expired. Nothing was changed in your repository.";
    default:
      return null;
  }
}

export function fixAttemptStatusLabel(status) {
  return FIX_ATTEMPT_STATUS_LABELS[status] ?? status ?? "Unknown";
}

// ─── LLM explanation (backend: incidents/explanation) ───────────────────────

/** Where the stored explanation came from, in words. Never implies a model was used when it was not. */
export function explanationSourceLabel(explanation) {
  if (!explanation) return null;
  if (explanation.source === "llm") {
    return explanation.model ? `Written by ${explanation.model}` : "Written by an AI model";
  }
  return "Rule-based summary (no AI model used)";
}

const FALLBACK_REASON_TEXT = {
  unconfigured: "No AI model is configured on this server.",
  limit_reached: "The daily AI call limit for this project was reached.",
  timeout: "The AI model did not answer in time.",
  provider_error: "The AI model returned an error.",
  invalid_output: "The AI model's answer did not match the required format.",
  rejected_output: "The AI model's answer was rejected by the safety checks.",
  input_too_large: "The evidence was too large to send to the AI model.",
  internal_error: "An internal error stopped the AI summary.",
};

/** Why a rule-based summary was stored instead of a model-written one. */
export function explanationFallbackText(reason) {
  if (!reason) return null;
  return FALLBACK_REASON_TEXT[reason] ?? "The AI summary could not be used.";
}

// ─── Confidence and copy ────────────────────────────────────────────────────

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

export const FIX_PRS_OFF_PROJECT_MESSAGE =
  "Fix pull requests are switched off for this project. An admin can turn them on in this repository's Settings tab.";

export const FIX_PRS_OFF_SERVER_MESSAGE =
  "Fix pull requests are switched off on this OpsIntel server (FIXPR_ENABLED). Ask the server operator to enable them.";

/**
 * Maps a remediation API error to a sentence for the user. Non-remediation
 * errors fall back to the generic API message. 422 and 409 are checked for the
 * fix-PR "switched off" messages first, so that case gets a pointer to the setting.
 */
export function remediationErrorMessage(error) {
  const status = error?.response?.status;
  const data = error?.response?.data;
  const message = normalizeApiError(error).message;

  if (status === 422 || status === 409) {
    if (/switched off for this project|turned off for this project/i.test(message)) {
      return FIX_PRS_OFF_PROJECT_MESSAGE;
    }
    if (/FIXPR_ENABLED|turned off on this deployment/i.test(message)) {
      return FIX_PRS_OFF_SERVER_MESSAGE;
    }
  }
  if (status === 403) {
    return "Only admins and super admins can approve or reject. Ask an admin to review this request.";
  }
  if (status === 404) {
    return "This remediation was not found, or it belongs to another team.";
  }
  if (status === 501) {
    return "This action is not available on this server.";
  }
  if (status === 409) {
    if (data?.code === "SAFETY_REFUSED") {
      const reasons = (data.safetyBlocks ?? []).map((b) => b.message).filter(Boolean);
      return reasons.length
        ? `Refused by safety rules: ${reasons.join(" ")}`
        : "Refused by safety rules.";
    }
    return message || "This remediation was already decided or has expired.";
  }
  if (status === 422) {
    return message || "The server could not start this request.";
  }
  return message;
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

/**
 * What approving a fix pull request does. The four points are the ones the
 * approval must state: sandbox tests, a new branch, no automatic merge, and what
 * the AI model receives.
 */
export function fixPrConsequences() {
  return [
    "The repository's own tests run in an isolated sandbox with no network access. Installing dependencies is the only step that uses the network.",
    "If the tests pass, a pull request is opened on a new branch.",
    "Nothing is merged automatically. A person must review and merge the pull request.",
    "The AI model receives redacted evidence: the incident, its error and stack trace, the earlier explanation, the suspect commit's diff, and the current source of the files the fix may change.",
  ];
}
