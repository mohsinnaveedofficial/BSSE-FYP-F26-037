import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import { Between, In, Repository } from 'typeorm';
import { ErrorGroupingService } from '../incidents/analyzer/error-grouping.service';
import { Incident } from '../incidents/entities/incident.entity';
import {
  LokiClientService,
  LokiLogEntry,
} from '../incidents/telemetry/loki-client.service';
import { PrometheusClientService } from '../incidents/telemetry/prometheus-client.service';
import { ReleaseKind } from '../github/enums/release-kind.enum';
import { Release } from '../github/entities/release.entity';
import { collectEnvSecrets } from '../llm/redaction/env-secrets';
import { Redactor } from '../llm/redaction/redactor';
import { Project } from '../projects/entities/project.entity';
import { ProjectsService } from '../projects/projects.service';
import {
  DEFAULT_METRIC_RANGE,
  METRIC_RANGE_VALUES,
  PrometheusQueryName,
  RangePlan,
  TimeGrid,
  buildErrorCountQuery,
  buildErrorLogQuery,
  buildPrometheusQueries,
  clampLimit,
  gridFor,
  isValidPrometheusJob,
  lokiSelector,
  planRange,
  seriesOnGrid,
  serverErrorShare,
  timeAt,
} from './telemetry-queries';

export type TelemetryStatus =
  'ok' | 'no_data' | 'unavailable' | 'not_configured';

export interface TelemetrySourceStatus {
  status: TelemetryStatus;
  /** Plain sentence for the page. Null when there is nothing to say. */
  message: string | null;
}

export interface MetricPoint {
  /** ISO time of the grid point. */
  t: string;
  /** Requests per second over the rate window. */
  requestRate: number | null;
  /** Share of responses with a 5xx status, from 0 to 1. */
  serverErrorShare: number | null;
  p95Ms: number | null;
  /** 1 when the scrape target is up, 0 when down, null when there is no sample. */
  targetUp: 0 | 1 | null;
  /** Error log lines in the step. */
  errorLogs: number | null;
}

export interface DeployMarker {
  id: string;
  sha: string;
  environment: string | null;
  /** ISO time the deploy status was recorded. */
  at: string;
  status: string;
  hasMigration: boolean;
  kind: ReleaseKind;
  incidentIds: string[];
}

export interface MetricsResponse {
  range: RangePlan['range'];
  stepSeconds: number;
  start: string;
  end: string;
  generatedAt: string;
  prometheus: TelemetrySourceStatus;
  loki: TelemetrySourceStatus;
  points: MetricPoint[];
  deployMarkers: DeployMarker[];
}

export interface ErrorLogGroup {
  /** Grouping fingerprint from the incident analyzer. */
  fingerprint: string;
  message: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
  /** One redacted line, plain text, shortened. */
  sample: string;
}

export interface ErrorLogsResponse {
  status: TelemetryStatus;
  message: string | null;
  windowStart: string;
  windowEnd: string;
  linesRead: number;
  groups: ErrorLogGroup[];
}

const CACHE_TTL_MS = 5_000;
const CACHE_MAX_ENTRIES = 200;
const MAX_DEPLOY_MARKERS = 200;
const MAX_MARKER_INCIDENT_ROWS = 500;
const ERROR_LOG_WINDOW_MS = 60 * 60 * 1000;
const DEFAULT_ERROR_LOG_LIMIT = 50;
const MAX_ERROR_LOG_LIMIT = 200;
const MESSAGE_MAX_CHARS = 300;
const SAMPLE_MAX_CHARS = 500;

/** Fixed sentences. Telemetry error text is never shown, because it can name hosts or credentials. */
const MESSAGES = {
  promNotConfigured:
    'Add the Prometheus job name in repository settings to see request and latency charts.',
  promInvalid:
    'The Prometheus job name is not valid. Fix it in repository settings.',
  promUnavailable:
    'Prometheus could not be reached. Telemetry is unavailable right now.',
  promPartial: 'Some Prometheus queries failed. Charts may be incomplete.',
  promNoData: 'Prometheus returned no samples for this range.',
  lokiNotConfigured:
    'Add Loki labels in repository settings to see error logs.',
  lokiInvalid:
    'The Loki labels are not valid. Fix them in repository settings.',
  lokiUnavailable:
    'Loki could not be reached. Telemetry is unavailable right now.',
  lokiNoData: 'Loki returned no error lines for this range.',
  logsNotConfigured:
    'Add Loki labels in repository settings to see error logs.',
  logsInvalid:
    'The Loki labels are not valid. Fix them in repository settings.',
  logsUnavailable:
    'Loki could not be reached. Telemetry is unavailable right now.',
  logsNoData: 'No error lines in the last hour.',
};

interface PrometheusCharts {
  source: TelemetrySourceStatus;
  requestRate: Array<number | null>;
  serverErrorShare: Array<number | null>;
  p95Ms: Array<number | null>;
  targetUp: Array<0 | 1 | null>;
}

interface ErrorCounts {
  source: TelemetrySourceStatus;
  counts: Array<number | null>;
}

interface GroupAccumulator {
  fingerprint: string;
  message: string;
  count: number;
  firstMs: number;
  lastMs: number;
  sample: string;
}

/** Whitespace control characters (tab, newline and so on) become spaces. Other control characters are dropped. */
function stripControlCharacters(value: string): string {
  let out = '';
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code >= 9 && code <= 13) out += ' ';
    else if (code >= 32 && code !== 127) out += ch;
  }
  return out;
}

/** Collapses whitespace, drops control characters, and shortens text for display. */
export function plainText(value: string, maxChars: number): string {
  const cleaned = stripControlCharacters(value).replace(/\s+/g, ' ').trim();
  return cleaned.length > maxChars
    ? `${cleaned.slice(0, maxChars - 3)}...`
    : cleaned;
}

function nullSeries<T>(length: number): Array<T | null> {
  return new Array<T | null>(length).fill(null);
}

function toIso(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

function nanosecondsToMs(value: string): number {
  try {
    return Number(BigInt(value) / BigInt(1_000_000));
  } catch {
    return Date.now();
  }
}

@Injectable()
export class MonitoringService {
  private readonly cache = new Map<
    string,
    { expiresAt: number; value: MetricsResponse }
  >();

  constructor(
    private readonly projects: ProjectsService,
    private readonly prometheus: PrometheusClientService,
    private readonly loki: LokiClientService,
    private readonly grouping: ErrorGroupingService,
    @InjectRepository(Release)
    private readonly releases: Repository<Release>,
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
  ) {}

  /**
   * Time series for one project. Checks project access first, so a project the
   * caller cannot see returns 404 before any telemetry is queried. Responses
   * are cached for a few seconds per project and range.
   */
  async getMetrics(
    userId: string,
    projectId: string,
    rangeValue?: string,
  ): Promise<MetricsResponse> {
    const plan = planRange(rangeValue ?? DEFAULT_METRIC_RANGE);
    if (!plan) {
      throw new BadRequestException(
        `range must be one of: ${METRIC_RANGE_VALUES.join(', ')}`,
      );
    }
    const project = await this.projects.findOne(projectId, userId);

    const key = `${project.id}:${plan.range}`;
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const value = await this.buildMetrics(project, plan);
    this.remember(key, value);
    return value;
  }

  /**
   * Recent error-level log lines for one project, grouped by fingerprint. Every
   * line is redacted before grouping, and the response carries only the redacted
   * text.
   */
  async getErrorLogs(
    userId: string,
    projectId: string,
    limitValue?: unknown,
  ): Promise<ErrorLogsResponse> {
    const project = await this.projects.findOne(projectId, userId);
    const limit = clampLimit(
      limitValue,
      DEFAULT_ERROR_LOG_LIMIT,
      MAX_ERROR_LOG_LIMIT,
    );

    const end = new Date();
    const start = new Date(end.getTime() - ERROR_LOG_WINDOW_MS);
    const window = {
      windowStart: start.toISOString(),
      windowEnd: end.toISOString(),
    };

    const labels = project.lokiLabels;
    if (!labels || Object.keys(labels).length === 0) {
      return {
        status: 'not_configured',
        message: MESSAGES.logsNotConfigured,
        ...window,
        linesRead: 0,
        groups: [],
      };
    }
    const selector = lokiSelector(labels);
    if (!selector) {
      return {
        status: 'not_configured',
        message: MESSAGES.logsInvalid,
        ...window,
        linesRead: 0,
        groups: [],
      };
    }

    let entries: LokiLogEntry[];
    try {
      entries = await this.loki.queryRange(
        buildErrorLogQuery(selector),
        start,
        end,
        limit,
        'BACKWARD',
      );
    } catch {
      return {
        status: 'unavailable',
        message: MESSAGES.logsUnavailable,
        ...window,
        linesRead: 0,
        groups: [],
      };
    }

    if (entries.length === 0) {
      return {
        status: 'no_data',
        message: MESSAGES.logsNoData,
        ...window,
        linesRead: 0,
        groups: [],
      };
    }

    return {
      status: 'ok',
      message: null,
      ...window,
      linesRead: entries.length,
      groups: this.groupLines(entries),
    };
  }

  private async buildMetrics(
    project: Project,
    plan: RangePlan,
  ): Promise<MetricsResponse> {
    const nowMs = Date.now();
    const grid = gridFor(nowMs, plan);

    const [prometheus, loki, deployMarkers] = await Promise.all([
      this.collectPrometheus(project.prometheusJob, plan, grid),
      this.collectErrorCounts(project.lokiLabels, grid),
      this.loadDeployMarkers(project.id, grid),
    ]);

    const points: MetricPoint[] = [];
    for (let i = 0; i < grid.length; i += 1) {
      points.push({
        t: toIso(timeAt(grid, i)),
        requestRate: prometheus.requestRate[i],
        serverErrorShare: prometheus.serverErrorShare[i],
        p95Ms: prometheus.p95Ms[i],
        targetUp: prometheus.targetUp[i],
        errorLogs: loki.counts[i],
      });
    }

    return {
      range: plan.range,
      stepSeconds: grid.stepSeconds,
      start: toIso(grid.startSec),
      end: toIso(grid.endSec),
      generatedAt: new Date(nowMs).toISOString(),
      prometheus: prometheus.source,
      loki: loki.source,
      points,
      deployMarkers,
    };
  }

  private async collectPrometheus(
    job: string | null,
    plan: RangePlan,
    grid: TimeGrid,
  ): Promise<PrometheusCharts> {
    const empty = (
      status: TelemetryStatus,
      message: string | null,
    ): PrometheusCharts => ({
      source: { status, message },
      requestRate: nullSeries(grid.length),
      serverErrorShare: nullSeries(grid.length),
      p95Ms: nullSeries(grid.length),
      targetUp: nullSeries(grid.length),
    });

    if (!job) return empty('not_configured', MESSAGES.promNotConfigured);
    if (!isValidPrometheusJob(job))
      return empty('not_configured', MESSAGES.promInvalid);

    const queries = buildPrometheusQueries(job, plan.windowSeconds);
    const names: PrometheusQueryName[] = [
      'requestRate',
      'serverErrorRate',
      'p95Seconds',
      'targetUp',
    ];
    const from = new Date(grid.startSec * 1000);
    const to = new Date(grid.endSec * 1000);

    const settled = await Promise.allSettled(
      names.map((name) =>
        this.prometheus.queryRange(queries[name], from, to, grid.stepSeconds),
      ),
    );
    const failed = new Set<PrometheusQueryName>();
    const onGrid = new Map<PrometheusQueryName, Array<number | null>>();
    settled.forEach((result, i) => {
      if (result.status === 'fulfilled') {
        onGrid.set(names[i], seriesOnGrid(result.value, grid));
      } else {
        failed.add(names[i]);
      }
    });

    if (failed.size === names.length)
      return empty('unavailable', MESSAGES.promUnavailable);

    const requestRate = onGrid.get('requestRate') ?? nullSeries(grid.length);
    const errorRate = onGrid.get('serverErrorRate') ?? nullSeries(grid.length);
    const share = failed.has('serverErrorRate')
      ? nullSeries<number>(grid.length)
      : serverErrorShare(requestRate, errorRate);
    const p95Ms = (onGrid.get('p95Seconds') ?? nullSeries(grid.length)).map(
      (seconds) =>
        seconds === null ? null : Math.round(seconds * 1000 * 10) / 10,
    );
    const targetUp = (onGrid.get('targetUp') ?? nullSeries(grid.length)).map(
      (value) => (value === 1 ? 1 : value === 0 ? 0 : null),
    ) as Array<0 | 1 | null>;

    const hasAny = [requestRate, share, p95Ms, targetUp].some((series) =>
      series.some((value) => value !== null),
    );
    let message: string | null = null;
    if (failed.size > 0) message = MESSAGES.promPartial;
    else if (!hasAny) message = MESSAGES.promNoData;

    return {
      source: { status: hasAny ? 'ok' : 'no_data', message },
      requestRate,
      serverErrorShare: share,
      p95Ms,
      targetUp,
    };
  }

  private async collectErrorCounts(
    labels: Record<string, string> | null,
    grid: TimeGrid,
  ): Promise<ErrorCounts> {
    if (!labels || Object.keys(labels).length === 0) {
      return {
        source: {
          status: 'not_configured',
          message: MESSAGES.lokiNotConfigured,
        },
        counts: nullSeries(grid.length),
      };
    }
    const selector = lokiSelector(labels);
    if (!selector) {
      return {
        source: { status: 'not_configured', message: MESSAGES.lokiInvalid },
        counts: nullSeries(grid.length),
      };
    }
    try {
      const series = await this.loki.queryMetricRange(
        buildErrorCountQuery(selector, grid.stepSeconds),
        new Date(grid.startSec * 1000),
        new Date(grid.endSec * 1000),
        grid.stepSeconds,
      );
      const counts = seriesOnGrid(series, grid);
      const hasAny = counts.some((value) => value !== null);
      return {
        source: {
          status: hasAny ? 'ok' : 'no_data',
          message: hasAny ? null : MESSAGES.lokiNoData,
        },
        counts,
      };
    } catch {
      return {
        source: { status: 'unavailable', message: MESSAGES.lokiUnavailable },
        counts: nullSeries(grid.length),
      };
    }
  }

  private async loadDeployMarkers(
    projectId: string,
    grid: TimeGrid,
  ): Promise<DeployMarker[]> {
    const releases = await this.releases.find({
      where: {
        projectId,
        statusOccurredAt: Between(
          new Date(grid.startSec * 1000),
          new Date(grid.endSec * 1000),
        ),
      },
      order: { statusOccurredAt: 'ASC' },
      take: MAX_DEPLOY_MARKERS,
      select: {
        id: true,
        sha: true,
        environment: true,
        status: true,
        statusOccurredAt: true,
        hasMigration: true,
        kind: true,
      },
    });
    if (releases.length === 0) return [];

    // Incidents tied to these releases, so a marker can link to them.
    const linked = await this.incidents.find({
      where: { releaseId: In(releases.map((release) => release.id)) },
      select: { id: true, releaseId: true },
      take: MAX_MARKER_INCIDENT_ROWS,
    });
    const incidentsByRelease = new Map<string, string[]>();
    for (const incident of linked) {
      const list = incidentsByRelease.get(incident.releaseId) ?? [];
      list.push(incident.id);
      incidentsByRelease.set(incident.releaseId, list);
    }

    return releases.map((release) => ({
      id: release.id,
      sha: release.sha,
      environment: release.environment ?? null,
      at: release.statusOccurredAt.toISOString(),
      status: release.status,
      hasMigration: release.hasMigration,
      kind: release.kind,
      incidentIds: incidentsByRelease.get(release.id) ?? [],
    }));
  }

  /**
   * Groups log lines by fingerprint. Each line is redacted first, so the message,
   * the sample and the fingerprint input contain no secret values.
   */
  private groupLines(entries: LokiLogEntry[]): ErrorLogGroup[] {
    const redactor = new Redactor(collectEnvSecrets(process.env));
    const groups = new Map<string, GroupAccumulator>();

    for (const entry of entries) {
      const redacted = redactor.redact(entry.line);
      const parsed = this.grouping.parseLogEntry(redacted);
      const fingerprint =
        parsed?.fingerprint ?? this.fallbackFingerprint(redacted);
      const ms = nanosecondsToMs(entry.timestamp);
      const existing = groups.get(fingerprint);
      if (existing) {
        existing.count += 1;
        existing.firstMs = Math.min(existing.firstMs, ms);
        existing.lastMs = Math.max(existing.lastMs, ms);
      } else {
        groups.set(fingerprint, {
          fingerprint,
          message: plainText(parsed?.message ?? redacted, MESSAGE_MAX_CHARS),
          count: 1,
          firstMs: ms,
          lastMs: ms,
          sample: plainText(redacted, SAMPLE_MAX_CHARS),
        });
      }
    }

    return [...groups.values()]
      .sort((a, b) => b.count - a.count || b.lastMs - a.lastMs)
      .map((group) => ({
        fingerprint: group.fingerprint,
        message: group.message,
        count: group.count,
        firstSeen: new Date(group.firstMs).toISOString(),
        lastSeen: new Date(group.lastMs).toISOString(),
        sample: group.sample,
      }));
  }

  private fallbackFingerprint(redactedLine: string): string {
    return createHash('sha256')
      .update(this.grouping.normalizeErrorMessage(redactedLine))
      .digest('hex')
      .slice(0, 16);
  }

  private remember(key: string, value: MetricsResponse): void {
    const now = Date.now();
    if (this.cache.size >= CACHE_MAX_ENTRIES) {
      for (const [entryKey, entry] of this.cache) {
        if (entry.expiresAt <= now) this.cache.delete(entryKey);
      }
      if (this.cache.size >= CACHE_MAX_ENTRIES) {
        const [oldest] = this.cache.keys();
        if (oldest !== undefined) this.cache.delete(oldest);
      }
    }
    this.cache.set(key, { expiresAt: now + CACHE_TTL_MS, value });
  }
}
