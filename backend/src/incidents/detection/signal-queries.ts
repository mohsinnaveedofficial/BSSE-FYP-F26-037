import { NoiseFilter } from '../fingerprint/noise-filter';
import {
  TelemetryScopeError,
  escapeLabelValue,
  isValidPrometheusJob,
  lokiSelector,
} from '../telemetry/telemetry-scope';
import { QueryTemplates } from './detector-config';

export { escapeLabelValue };

export interface QueryContext {
  lokiLabels: Record<string, string> | null;
  prometheusJob: string | null;
  stepSeconds: number;
  /** rate()/increase() range for latency, seconds. */
  rangeSeconds: number;
  /** Length of the window the query is evaluated over, seconds. */
  windowSeconds: number;
  noise: NoiseFilter;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(1, Math.round(seconds));
  if (s % 3600 === 0) return `${s / 3600}h`;
  if (s % 60 === 0) return `${s / 60}m`;
  return `${s}s`;
}

/**
 * Loki stream selector for a project's labels. Throws when the labels are not a
 * valid scope, so a query for another app's labels can never be built.
 */
export function buildSelector(labels: Record<string, string> | null): string {
  const selector = lokiSelector(labels);
  if (!selector) {
    throw new TelemetryScopeError(
      'Loki labels are not configured for this project; the query was refused',
    );
  }
  return selector;
}

/** `!~` line filters for every ignore rule that can be expressed in LogQL. */
export function buildNoiseFilters(noise: NoiseFilter): string {
  return noise
    .logQlExclusions()
    .map(({ pattern }) => `!~ \`(?i)${pattern}\``)
    .join(' ');
}

const PLACEHOLDER = /\{\{(\w+)\}\}/g;

export function renderTemplate(
  template: string,
  vars: Record<string, string>,
): string {
  const rendered = template.replace(PLACEHOLDER, (_m, name: string) => {
    if (!(name in vars)) {
      throw new Error(`Unknown query placeholder {{${name}}} in "${template}"`);
    }
    return vars[name];
  });
  return rendered.replace(/\s+/g, ' ').replace(/\s+\]/g, ']').trim();
}

export function templateVars(
  ctx: QueryContext,
  errorFilter: string,
): Record<string, string> {
  if (!isValidPrometheusJob(ctx.prometheusJob)) {
    throw new TelemetryScopeError(
      'Prometheus job is not configured for this project; the query was refused',
    );
  }
  const job = escapeLabelValue(ctx.prometheusJob);
  return {
    selector: buildSelector(ctx.lokiLabels),
    job,
    jobMatcher: `job="${job}", `,
    step: formatDuration(ctx.stepSeconds),
    range: formatDuration(ctx.rangeSeconds),
    window: formatDuration(ctx.windowSeconds),
    errorFilter,
    noise: buildNoiseFilters(ctx.noise),
  };
}

export type QueryKey =
  | 'errorLogs.count'
  | 'errorLogs.lines'
  | 'http.errors5xx'
  | 'http.requests'
  | 'latency.p95'
  | 'crashes.processRestarts'
  | 'crashes.targetDown'
  | 'crashes.containerRestarts'
  | 'crashes.logExits'
  | 'hints.oomLogs'
  | 'hints.dependencyLogs'
  | 'hints.resourceLogs'
  | 'hints.errorsByVersion'
  | 'hints.errors5xxByRoute';

/** Render one named query. Returns null when the template is empty (disabled). */
export function renderQuery(
  templates: QueryTemplates,
  key: QueryKey,
  ctx: QueryContext,
): string | null {
  const [group, name] = key.split('.') as [
    keyof QueryTemplates,
    string,
  ];
  const template = (templates[group] as Record<string, string>)[name];
  if (!template || !template.trim()) return null;
  return renderTemplate(
    template,
    templateVars(ctx, templates.errorLogs.errorFilter),
  );
}

/** Check that every template renders; used to reject bad project config early. */
export function validateTemplates(templates: QueryTemplates): string[] {
  const problems: string[] = [];
  const ctx: QueryContext = {
    lokiLabels: { app: 'x' },
    prometheusJob: 'x',
    stepSeconds: 30,
    rangeSeconds: 60,
    windowSeconds: 180,
    noise: new NoiseFilter(),
  };
  for (const [group, entries] of Object.entries(templates)) {
    for (const name of Object.keys(entries as Record<string, string>)) {
      if (name === 'errorFilter') continue;
      try {
        renderQuery(templates, `${group}.${name}` as QueryKey, ctx);
      } catch (error) {
        problems.push(error instanceof Error ? error.message : String(error));
      }
    }
  }
  return problems;
}
