import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { ErrorGroupingService } from '../analyzer/error-grouping.service';
import { ErrorGroupSummary } from '../entities/incident.entity';
import { NoiseFilter } from '../fingerprint/noise-filter';
import { LokiClientService, LokiLogEntry } from '../telemetry/loki-client.service';
import { PrometheusClientService } from '../telemetry/prometheus-client.service';
import { TelemetryNotConfiguredError, resolveTelemetryScope } from '../telemetry/telemetry-scope';
import { MatrixSeries, sumIntoBuckets } from '../telemetry/series';
import { CountPair, computeCauseHints } from './cause-hints';
import { assessNewFingerprints, decide } from './decision-engine';
import { DetectorConfig } from './detector-config';
import { DetectorConfigService } from './detector-config.service';
import {
  CrashReference,
  DetectionMode,
  DetectionRecord,
  HistogramBucketSeries,
  QueryRecord,
  ReleaseCorrelation,
  SignalName,
  WindowData,
} from './detection.types';
import { QueryContext, QueryKey, renderQuery } from './signal-queries';

export interface DetectionRequest {
  project: {
    id: string;
    githubRepoFullName?: string;
    lokiLabels: Record<string, string> | null;
    prometheusJob: string | null;
  };
  release: {
    id: string;
    sha: string;
    ref: string | null;
    description: string | null;
    deployedAt: Date;
  } | null;
  releaseChangedFiles?: string[] | null;
  mode: DetectionMode;
  postStart: Date;
  postEnd: Date;
  previousPending: SignalName[];
  /** End time (ms) of the window where previousPending first appeared (monitor). */
  previousPendingSinceMs?: number | null;
  releaseCorrelation: ReleaseCorrelation;
}

export interface DetectionOutcome {
  record: DetectionRecord;
  errorGroups: ErrorGroupSummary[];
  config: DetectorConfig;
  /** Flat numbers kept in IncidentCheck.summary for older readers. */
  legacy: {
    baselineErrorLogs: number;
    postErrorLogs: number;
    baseline5xxShare: number | null;
    post5xxShare: number | null;
    traffic: number | null;
  };
}

/** A required telemetry query failed; the check cannot say anything. */
export class TelemetryUnavailableError extends Error { }

const sum = (v: number[] | null): number => (v ? v.reduce((s, x) => s + x, 0) : 0);

function histogramBucketsOf(
  series: MatrixSeries[],
  startSeconds: number,
  endSeconds: number,
  stepSeconds: number,
): HistogramBucketSeries[] {
  return series
    .filter((bucket) => typeof bucket.metric.le === 'string')
    .map((bucket) => ({
      upperBound: bucket.metric.le,
      counts: sumIntoBuckets([bucket], startSeconds, endSeconds, stepSeconds),
    }));
}

/**
 * Fetches telemetry for the post-deploy window and its baselines, runs the
 * fingerprinting and the statistical decision, and returns the full,
 * explainable record. It never writes to the database.
 */
@Injectable()
export class DetectionOrchestratorService {
  private readonly logger = new Logger(DetectionOrchestratorService.name);

  constructor(
    private readonly loki: LokiClientService,
    private readonly prometheus: PrometheusClientService,
    private readonly grouping: ErrorGroupingService,
    private readonly configs: DetectorConfigService,
  ) { }

  async run(req: DetectionRequest): Promise<DetectionOutcome> {
    // Refuse before the first query. A project without a scope is never
    // queried, so no fallback label or unfiltered query can run.
    const scope = resolveTelemetryScope(req.project);
    if (!scope.ok) throw new TelemetryNotConfiguredError(scope);
    const { config: cfg, warnings } = this.configs.forProject(req.project);
    const noise = new NoiseFilter(cfg.noise);
    const queries: QueryRecord[] = [];

    const postMs = req.postEnd.getTime() - req.postStart.getTime();
    const baselineMs = Math.round(postMs * cfg.windows.baselineMultiplier);
    const windows: Array<{ label: string; start: Date; end: Date }> = [
      {
        label: 'pre-deploy',
        start: new Date(req.postStart.getTime() - baselineMs),
        end: req.postStart,
      },
    ];
    if (cfg.windows.seasonalBaselines) {
      for (const hours of cfg.windows.seasonalOffsetHours) {
        windows.push({
          label: `seasonal-${hours}h`,
          start: new Date(req.postStart.getTime() - hours * 3600_000),
          end: new Date(req.postEnd.getTime() - hours * 3600_000),
        });
      }
    }

    const collect = (
      label: string,
      start: Date,
      end: Date,
      required: boolean,
    ) => this.collectWindow({ req, cfg, noise, queries, label, start, end, required });

    const [post, ...baselines] = await Promise.all([
      collect('post-deploy', req.postStart, req.postEnd, true),
      ...windows.map((w, i) => collect(w.label, w.start, w.end, i === 0)),
    ]);

    const crashReference = await this.collectCrashReference(req, cfg, noise, queries);

    // Fingerprints: post-window lines vs everything seen before the window.
    const lookbackStart = new Date(
      req.postStart.getTime() - cfg.windows.fingerprintLookbackMinutes * 60_000,
    );
    const linesQuery = this.render(cfg, 'errorLogs.lines', req, noise, postMs / 1000);
    const [postLines, knownLines] = await Promise.all([
      this.fetchLines(queries, 'errorLines', 'post-deploy', linesQuery, req.postStart, req.postEnd, cfg.windows.maxLogLines, 'FORWARD', true),
      this.collectKnownLines(queries, linesQuery, lookbackStart, req, windows, cfg),
    ]);
    const grouped = this.grouping.groupErrorsDetailed(postLines, knownLines, {
      noise,
      parser: cfg.parser,
      fingerprintFrames: cfg.fingerprintFrames,
    });
    const newFingerprint = assessNewFingerprints(grouped.groups, cfg);

    const decision = decide({
      cfg,
      mode: req.mode,
      post,
      baselines,
      crashReference,
      newFingerprint,
      previousPending: req.previousPending,
      previousPendingSinceMs: req.previousPendingSinceMs ?? null,
    });

    const causeHints = await this.collectCauseHints({
      req,
      cfg,
      noise,
      queries,
      post,
      baseline: baselines[0] ?? null,
      newFingerprint,
      postErrorEvents: grouped.considered,
      releaseChangedFiles: req.releaseChangedFiles,
    });

    const record: DetectionRecord = {
      schemaVersion: 1,
      mode: req.mode,
      releaseCorrelation: req.releaseCorrelation,
      windows: {
        post: {
          start: req.postStart.toISOString(),
          end: req.postEnd.toISOString(),
          minutes: round(postMs / 60000, 2),
        },
        baselines: baselines.map((b) => ({
          label: b.label,
          start: new Date(b.startMs).toISOString(),
          end: new Date(b.endMs).toISOString(),
        })),
        stepSeconds: cfg.windows.stepSeconds,
      },
      decision,
      causeHints,
      queries,
      noise: {
        ignored: grouped.ignored,
        rules: noise.rules.map((r) => r.id),
      },
      grouping: {
        considered: grouped.considered,
        unparsed: grouped.unparsed,
        groups: grouped.groups.length,
      },
      config: {
        ...snapshotConfig(cfg),
        warnings,
        configHash: hashConfig(cfg),
      },
      evaluatedAt: new Date().toISOString(),
    };

    const http = decision.signals.find((s) => s.signal === 'http5xx');
    const httpCmp = http?.comparisons.find((c) => c.baseline === http.chosenBaseline);
    const share = (k: string) =>
      typeof httpCmp?.observed[k] === 'number' ? (httpCmp.observed[k] as number) : null;

    return {
      record,
      errorGroups: grouped.groups,
      config: cfg,
      legacy: {
        baselineErrorLogs: sum(baselines[0]?.errorLogs ?? null),
        postErrorLogs: sum(post.errorLogs),
        baseline5xxShare: share('baselineShare'),
        post5xxShare: share('postShare'),
        traffic: post.requests ? sum(post.requests) : null,
      },
    };
  }

  /* ------------------------------------------------------------------------ */

  private ctx(
    cfg: DetectorConfig,
    req: DetectionRequest,
    noise: NoiseFilter,
    windowSeconds: number,
  ): QueryContext {
    return {
      lokiLabels: req.project.lokiLabels,
      prometheusJob: req.project.prometheusJob,
      stepSeconds: cfg.windows.stepSeconds,
      rangeSeconds: cfg.guards.latency.rangeSeconds,
      windowSeconds: Math.max(1, Math.round(windowSeconds)),
      noise,
    };
  }

  private render(
    cfg: DetectorConfig,
    key: QueryKey,
    req: DetectionRequest,
    noise: NoiseFilter,
    windowSeconds: number,
  ): string | null {
    return renderQuery(cfg.queries, key, this.ctx(cfg, req, noise, windowSeconds));
  }

  /** Run one query, recording it. Required failures throw, others return null. */
  private async tracked<T>(
    queries: QueryRecord[],
    meta: Pick<QueryRecord, 'name' | 'source' | 'window' | 'query'> & {
      start: Date;
      end: Date;
    },
    required: boolean,
    fn: () => Promise<T>,
  ): Promise<T | null> {
    const base = {
      name: meta.name,
      source: meta.source,
      window: meta.window,
      query: meta.query,
      start: meta.start.toISOString(),
      end: meta.end.toISOString(),
    };
    try {
      const value = await fn();
      queries.push({ ...base, ok: true });
      return value;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      queries.push({ ...base, ok: false, error: msg });
      if (required) throw new TelemetryUnavailableError(msg);
      this.logger.warn(`Optional query ${meta.name} (${meta.window}) failed: ${msg}`);
      return null;
    }
  }

  private async collectWindow(args: {
    req: DetectionRequest;
    cfg: DetectorConfig;
    noise: NoiseFilter;
    queries: QueryRecord[];
    label: string;
    start: Date;
    end: Date;
    required: boolean;
  }): Promise<WindowData> {
    const { req, cfg, noise, queries, label, start, end, required } = args;
    const step = cfg.windows.stepSeconds;
    const seconds = (end.getTime() - start.getTime()) / 1000;
    const bucketStart = new Date(start.getTime() + step * 1000);
    const startSec = start.getTime() / 1000;
    const endSec = end.getTime() / 1000;
    const graceMs = label === 'post-deploy' ? cfg.windows.crashGraceSeconds * 1000 : 0;
    const crashStart = new Date(Math.min(end.getTime(), start.getTime() + graceMs));
    const crashSeconds = (end.getTime() - crashStart.getTime()) / 1000;

    const render = (key: QueryKey, windowSeconds = seconds) =>
      this.render(cfg, key, req, noise, windowSeconds);

    const lokiBuckets = async (name: string, key: QueryKey, req_: boolean) => {
      const q = render(key);
      if (!q || seconds < step) return null;
      const result = await this.tracked(
        queries,
        { name, source: 'loki', window: label, query: q, start: bucketStart, end },
        req_,
        () => this.loki.queryMetricRange(q, bucketStart, end, step),
      );
      return result ? sumIntoBuckets(result, startSec, endSec, step) : null;
    };
    const promBuckets = async (name: string, key: QueryKey) => {
      const q = render(key);
      if (!q || seconds < step) return null;
      const result = await this.tracked(
        queries,
        { name, source: 'prometheus', window: label, query: q, start: bucketStart, end },
        false,
        () => this.prometheus.queryRange(q, bucketStart, end, step),
      );
      return result ? sumIntoBuckets(result, startSec, endSec, step) : null;
    };

    const latencyQuery = render('latency.p95');
    const [errorLogs, requests, errors5xx, latencySeries, crashes, targetDownSteps] = await Promise.all([
      lokiBuckets('errorLogs.count', 'errorLogs.count', required),
      promBuckets('http.requests', 'http.requests'),
      promBuckets('http.errors5xx', 'http.errors5xx'),
      latencyQuery && seconds >= step
        ? this.tracked<MatrixSeries[]>(
          queries,
          {
            name: 'latency.histogramBuckets',
            source: 'prometheus',
            window: label,
            query: latencyQuery,
            start: bucketStart,
            end,
          },
          false,
          () => this.prometheus.queryRange(latencyQuery, bucketStart, end, step),
        )
        : Promise.resolve(null),
      label === 'post-deploy'
        ? this.countCrashes(queries, cfg, req, noise, label, crashStart, end, crashSeconds)
        : Promise.resolve(null),
      label === 'post-deploy' && crashSeconds > 0
        ? this.crashCount(queries, cfg, req, noise, 'crashes.targetDown', 'prometheus', label, crashStart, end, crashSeconds)
        : Promise.resolve(null),
    ]);

    return {
      label,
      startMs: start.getTime(),
      endMs: end.getTime(),
      stepSeconds: step,
      errorLogs,
      requests,
      errors5xx,
      latencyBuckets: latencySeries
        ? histogramBucketsOf(latencySeries, startSec, endSec, step)
        : null,
      crashes,
      crashSeconds,
      targetDownSeconds: targetDownSteps === null ? null : targetDownSteps * step,
    };
  }

  /** Crashes = the largest of process restarts, container restarts and exit log lines. */
  private async countCrashes(
    queries: QueryRecord[],
    cfg: DetectorConfig,
    req: DetectionRequest,
    noise: NoiseFilter,
    label: string,
    start: Date,
    at: Date,
    windowSeconds: number,
  ): Promise<number | null> {
    if (windowSeconds <= 0) return 0;
    const parts: Array<number | null> = await Promise.all([
      this.crashCount(queries, cfg, req, noise, 'crashes.processRestarts', 'prometheus', label, start, at, windowSeconds),
      this.crashCount(queries, cfg, req, noise, 'crashes.containerRestarts', 'prometheus', label, start, at, windowSeconds),
      this.crashCount(queries, cfg, req, noise, 'crashes.logExits', 'loki', label, start, at, windowSeconds),
    ]);
    const known = parts.filter((p): p is number => p !== null);
    return known.length ? Math.round(Math.max(...known)) : null;
  }

  private async crashCount(
    queries: QueryRecord[],
    cfg: DetectorConfig,
    req: DetectionRequest,
    noise: NoiseFilter,
    key: QueryKey,
    source: 'loki' | 'prometheus',
    label: string,
    start: Date,
    at: Date,
    windowSeconds: number,
  ): Promise<number | null> {
    const q = this.render(cfg, key, req, noise, windowSeconds);
    if (!q) return null;
    return this.tracked(
      queries,
      { name: key, source, window: label, query: q, start, end: at },
      false,
      async () =>
        source === 'loki'
          ? this.loki.queryScalar(q, at)
          : ((await this.prometheus.queryScalar(q, at)) ?? 0),
    );
  }

  private async collectCrashReference(
    req: DetectionRequest,
    cfg: DetectorConfig,
    noise: NoiseFilter,
    queries: QueryRecord[],
  ): Promise<CrashReference | null> {
    const seconds = cfg.windows.crashLookbackHours * 3600;
    const at = req.postStart;
    const start = new Date(at.getTime() - seconds * 1000);
    const count = await this.countCrashes(
      queries,
      cfg,
      req,
      noise,
      'crash-reference',
      start,
      at,
      seconds,
    );
    return count === null ? null : { count, seconds };
  }

  private async fetchLines(
    queries: QueryRecord[],
    name: string,
    window: string,
    query: string | null,
    start: Date,
    end: Date,
    limit: number,
    direction: 'FORWARD' | 'BACKWARD',
    required: boolean,
  ): Promise<LokiLogEntry[]> {
    if (!query) return [];
    const result = await this.tracked(
      queries,
      { name, source: 'loki', window, query, start, end },
      required,
      () => this.loki.queryRange(query, start, end, limit, direction),
    );
    // Keep chronological order so multi-line stack traces re-join correctly.
    return (result ?? []).sort((a, b) => (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0));
  }

  private async collectKnownLines(
    queries: QueryRecord[],
    query: string | null,
    lookbackStart: Date,
    req: DetectionRequest,
    windows: Array<{ label: string; start: Date; end: Date }>,
    cfg: DetectorConfig,
  ): Promise<LokiLogEntry[]> {
    const jobs = [
      this.fetchLines(queries, 'errorLines', 'fingerprint-lookback', query, lookbackStart, req.postStart, cfg.windows.maxLogLines, 'BACKWARD', false),
      ...windows
        .filter((w) => w.label.startsWith('seasonal'))
        .map((w) =>
          this.fetchLines(queries, 'errorLines', w.label, query, w.start, w.end, cfg.windows.maxLogLines, 'BACKWARD', false),
        ),
    ];
    return (await Promise.all(jobs)).flat();
  }

  private async collectCauseHints(args: {
    req: DetectionRequest;
    cfg: DetectorConfig;
    noise: NoiseFilter;
    queries: QueryRecord[];
    post: WindowData;
    baseline: WindowData | null;
    newFingerprint: ReturnType<typeof assessNewFingerprints>;
    postErrorEvents: number;
    releaseChangedFiles?: string[] | null;
  }) {
    const { req, cfg, noise, queries, post, baseline } = args;
    const postSeconds = (post.endMs - post.startMs) / 1000;
    const baseSeconds = baseline ? (baseline.endMs - baseline.startMs) / 1000 : 0;
    const postEnd = new Date(post.endMs);
    const baseEnd = baseline ? new Date(baseline.endMs) : null;

    const pair = async (key: QueryKey): Promise<CountPair | null> => {
      const postQ = this.render(cfg, key, req, noise, postSeconds);
      if (!postQ || !baseline || !baseEnd) return null;
      const baseQ = this.render(cfg, key, req, noise, baseSeconds)!;
      const [p, b] = await Promise.all([
        this.tracked(queries, { name: key, source: 'loki', window: 'post-deploy', query: postQ, start: new Date(post.startMs), end: postEnd }, false, () => this.loki.queryScalar(postQ, postEnd)),
        this.tracked(queries, { name: key, source: 'loki', window: baseline.label, query: baseQ, start: new Date(baseline.startMs), end: baseEnd }, false, () => this.loki.queryScalar(baseQ, baseEnd)),
      ]);
      return p === null || b === null ? null : { post: p, baseline: b };
    };

    const versionQ = this.render(cfg, 'hints.errorsByVersion', req, noise, postSeconds);
    const routePostQ = this.render(cfg, 'hints.errors5xxByRoute', req, noise, postSeconds);
    const routeBaseQ = baseline
      ? this.render(cfg, 'hints.errors5xxByRoute', req, noise, baseSeconds)
      : null;

    const [oom, dependency, resource, versions, routePost, routeBase] = await Promise.all([
      pair('hints.oomLogs'),
      pair('hints.dependencyLogs'),
      pair('hints.resourceLogs'),
      versionQ
        ? this.tracked(queries, { name: 'hints.errorsByVersion', source: 'loki', window: 'post-deploy', query: versionQ, start: new Date(post.startMs), end: postEnd }, false, () => this.loki.queryInstant(versionQ, postEnd))
        : Promise.resolve(null),
      routePostQ
        ? this.tracked(queries, { name: 'hints.errors5xxByRoute', source: 'prometheus', window: 'post-deploy', query: routePostQ, start: new Date(post.startMs), end: postEnd }, false, () => this.prometheus.queryVector(routePostQ, postEnd))
        : Promise.resolve(null),
      routeBaseQ && baseEnd
        ? this.tracked(queries, { name: 'hints.errors5xxByRoute', source: 'prometheus', window: baseline!.label, query: routeBaseQ, start: new Date(baseline!.startMs), end: baseEnd }, false, () => this.prometheus.queryVector(routeBaseQ, baseEnd))
        : Promise.resolve(null),
    ]);

    const byLabel = (
      samples: Array<{ metric: Record<string, string>; value: number }> | null,
      label: string,
    ): Record<string, number> | null => {
      if (!samples) return null;
      const out: Record<string, number> = {};
      for (const s of samples) {
        const k = s.metric[label] ?? 'unknown';
        out[k] = (out[k] ?? 0) + (Number.isFinite(s.value) ? s.value : 0);
      }
      return out;
    };

    const release = req.release;
    const hints = release
      ? [release.sha, release.sha.slice(0, 7), release.ref ?? '', release.description ?? '']
        .map((h) => h.trim())
        .filter((h) => h.length >= 4)
      : [];

    const postRoutes = byLabel(routePost, 'route');
    const baseRoutes = byLabel(routeBase, 'route');

    return computeCauseHints({
      cfg,
      post,
      baseline,
      postStartOffsetSeconds: release
        ? Math.max(0, (post.startMs - release.deployedAt.getTime()) / 1000)
        : null,
      releaseCorrelation: req.releaseCorrelation,
      releaseChangedFiles: args.releaseChangedFiles,
      newFingerprint: args.newFingerprint,
      oom,
      dependency,
      resource,
      errorsByVersion: byLabel(versions, 'version'),
      currentVersionHints: hints,
      errorsByRoute: postRoutes ? { post: postRoutes, baseline: baseRoutes ?? {} } : null,
      postErrorEvents: args.postErrorEvents,
    });
  }
}

function round(v: number, digits: number): number {
  return Number(v.toFixed(digits));
}

/** Thresholds only (no query templates or rule bodies), small enough to store per check. */
function snapshotConfig(cfg: DetectorConfig): Record<string, unknown> {
  return {
    windows: cfg.windows,
    monitor: cfg.monitor,
    stats: cfg.stats,
    guards: cfg.guards,
    confirmation: cfg.confirmation,
    severity: cfg.severity,
    cause: cfg.cause,
    fingerprintFrames: cfg.fingerprintFrames,
  };
}

function hashConfig(cfg: DetectorConfig): string {
  return createHash('sha256').update(JSON.stringify(cfg)).digest('hex').slice(0, 12);
}
