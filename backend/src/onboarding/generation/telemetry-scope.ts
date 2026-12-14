import { sanitizeAppName } from './onboarding-plan';

/**
 * The Prometheus job and Loki labels that an onboarded app's generated code
 * emits. Every template sets `app` to the sanitized project name: the log
 * JSON (`app`), the NestJS metric default labels, the FastAPI `app_info`, and
 * the Dockerfile `LABEL app=...` that promtail reads from the container.
 * Prometheus `job` is the scrape job name, which the operator's scrape config
 * must use. The generated PR body says so.
 */
export interface OnboardingTelemetryScope {
  prometheusJob: string;
  lokiLabels: Record<string, string>;
}

export function onboardingTelemetryScope(
  projectName: string,
): OnboardingTelemetryScope {
  const app = sanitizeAppName(projectName);
  return { prometheusJob: app, lokiLabels: { app } };
}

/**
 * Fills the project's telemetry scope from the generated templates where it is
 * not set. A value an admin already set is kept. Returns true when a field
 * changed, so the caller knows whether to save.
 */
export function applyOnboardingTelemetry(project: {
  name: string;
  prometheusJob: string | null;
  lokiLabels: Record<string, string> | null;
}): boolean {
  const derived = onboardingTelemetryScope(project.name);
  let changed = false;
  if (!project.prometheusJob) {
    project.prometheusJob = derived.prometheusJob;
    changed = true;
  }
  if (!project.lokiLabels || Object.keys(project.lokiLabels).length === 0) {
    project.lokiLabels = derived.lokiLabels;
    changed = true;
  }
  return changed;
}
