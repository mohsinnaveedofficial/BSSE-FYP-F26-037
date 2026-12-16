/**
 * Repository onboarding helpers. Mirrors backend/src/projects/enums/onboarding-state.enum.ts
 * and backend/src/onboarding (preview and pull-request responses).
 */

export const ONBOARDING_STATE_LABELS = {
  NOT_STARTED: "Not started",
  PREVIEWED: "Previewed",
  PR_OPENED: "Pull request open",
  VALIDATING: "Running checks",
  VALIDATED: "Validated",
  FAILED: "Failed",
};

/** States where a pull request can be opened (matches OPENABLE_STATES on the server). */
export const OPENABLE_ONBOARDING_STATES = ["NOT_STARTED", "PREVIEWED", "FAILED"];

/** States that wait for a workflow run to report back. */
export const WAITING_ONBOARDING_STATES = ["PR_OPENED", "VALIDATING"];

export const ONBOARDING_POLL_INTERVAL_MS = 10_000;

/** Client-side stop for polling. The server marks the run FAILED on its own timeout. */
export const ONBOARDING_MAX_WAIT_MS = 45 * 60 * 1000;

/**
 * TanStack Query refetch interval for the project. Polls every 10 seconds while
 * the project waits for checks, and stops on VALIDATED or FAILED or after the wait limit.
 */
export function onboardingPollInterval(project, now = Date.now()) {
  if (!project || !WAITING_ONBOARDING_STATES.includes(project.onboardingState)) return false;
  const started = project.onboardingStartedAt ? Date.parse(project.onboardingStartedAt) : now;
  if (now - started > ONBOARDING_MAX_WAIT_MS) return false;
  return ONBOARDING_POLL_INTERVAL_MS;
}

export function hasTimedOutWaiting(project, now = Date.now()) {
  if (!project || !WAITING_ONBOARDING_STATES.includes(project.onboardingState)) return false;
  const started = project.onboardingStartedAt ? Date.parse(project.onboardingStartedAt) : null;
  return started !== null && now - started > ONBOARDING_MAX_WAIT_MS;
}

/** Step list for the stepper. Each step is done, active, pending or failed. */
export function onboardingSteps(project) {
  const state = project?.onboardingState ?? "NOT_STARTED";
  const hasPr = Boolean(project?.onboardingPrUrl);
  const prOpened = ["PR_OPENED", "VALIDATING", "VALIDATED"].includes(state) || (state === "FAILED" && hasPr);
  return [
    { key: "connected", label: "Repository connected", status: "done" },
    { key: "preview", label: "Preview generated", status: project?.stackDetection ? "done" : "pending" },
    { key: "pr", label: "Pull request opened", status: prOpened ? "done" : state === "FAILED" ? "failed" : "pending" },
    {
      key: "checks",
      label: "Running checks",
      status: state === "VALIDATED" ? "done" : state === "PR_OPENED" || state === "VALIDATING" ? "active" : "pending",
    },
    {
      key: "validated",
      label: "Validated",
      status: state === "VALIDATED" ? "done" : state === "FAILED" ? "failed" : "pending",
    },
  ];
}

/** Files grouped for the tabs: Dockerfile, CI/CD workflow, and monitoring or dependency edits. */
export function groupPlannedFiles(files = []) {
  const groups = { dockerfile: [], workflow: [], monitoring: [] };
  for (const file of files) {
    if (file.path.startsWith(".github/workflows/")) groups.workflow.push(file);
    else if (/(^|\/)Dockerfile(\.|$)/.test(file.path)) groups.dockerfile.push(file);
    else groups.monitoring.push(file);
  }
  return groups;
}

export const FILE_GROUP_LABELS = {
  dockerfile: "Dockerfile",
  workflow: "CI/CD workflow",
  monitoring: "Monitoring & dependencies",
};

/** Plain wording for a planned file's action. */
export function fileActionLabel(file) {
  if (file.action === "create") return "New file";
  if (file.action === "create-alternative") return `Created alongside ${file.existingPath}. The existing file is unchanged.`;
  if (file.action === "patch") return "Existing file, lines added";
  return file.action;
}

/**
 * Maps a preview or pull-request error to what the user sees. A 422 with
 * `blockers` lists them; a 422 without them means the GitHub App is missing or
 * suspended, so the user is pointed at the install link.
 */
export function onboardingErrorInfo(error) {
  const status = error?.response?.status;
  const data = error?.response?.data;
  if (status === 409) {
    return { message: data?.message || "This project is not in a state where a pull request can be opened.", blockers: [], needsGithubApp: false };
  }
  if (status === 422) {
    if (Array.isArray(data?.blockers) && data.blockers.length > 0) {
      return { message: data.message || "Onboarding cannot open a pull request yet.", blockers: data.blockers, needsGithubApp: false };
    }
    return {
      message: typeof data?.message === "string" ? data.message : "The OpsIntel GitHub App is not installed on this account.",
      blockers: [],
      needsGithubApp: true,
    };
  }
  if (status === 404) {
    return { message: "This project was not found, or it belongs to another team.", blockers: [], needsGithubApp: false };
  }
  if (status === 502) {
    return { message: "GitHub did not respond as expected. Try again in a moment.", blockers: [], needsGithubApp: false };
  }
  const message = typeof data?.message === "string" ? data.message : Array.isArray(data?.message) ? data.message[0] : error?.message;
  return { message: message || "Something went wrong. Try again.", blockers: [], needsGithubApp: false };
}
