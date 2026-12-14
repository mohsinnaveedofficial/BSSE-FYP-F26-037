import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrometheusClientService } from '../incidents/telemetry/prometheus-client.service';
import { LokiClientService } from '../incidents/telemetry/loki-client.service';
import { Incident } from '../incidents/entities/incident.entity';
import { Project } from '../projects/entities/project.entity';
import { REMEDIATION_CONFIG } from './remediations.constants';
import type { RemediationConfig } from './remediation-config';

export interface HealthResult {
  ok: boolean;
  attempts: number;
  lastStatus: number | null;
  error: string | null;
}

export interface RecoveryResult {
  recovered: boolean;
  reasons: string[];
  measurements: Record<string, unknown>;
}

function minutesBetween(window: { start: string; end: string } | undefined): number | null {
  if (!window) return null;
  const minutes = (Date.parse(window.end) - Date.parse(window.start)) / 60_000;
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
}

const pct = (value: number) => `${(value * 100).toFixed(2)}%`;

/**
 * Post-rollback checks: an HTTP health probe, then a recovery comparison
 * against the pre-incident baseline recorded in the incident's evidence.
 */
@Injectable()
export class RollbackVerifierService {
  private readonly logger = new Logger(RollbackVerifierService.name);

  constructor(
    private readonly prometheus: PrometheusClientService,
    private readonly loki: LokiClientService,
    @Inject(REMEDIATION_CONFIG)
    private readonly config: RemediationConfig,
  ) {}

  /** Retries a GET until it returns 2xx, with a per-attempt timeout. */
  async checkHealth(url: string): Promise<HealthResult> {
    const { retries, retryDelayMs, timeoutMs } = this.config.health;
    let lastStatus: number | null = null;
    let error: string | null = null;
    const attempts = retries + 1;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const response = await fetch(url, {
          method: 'GET',
          signal: AbortSignal.timeout(timeoutMs),
          headers: { Accept: 'application/json, text/plain, */*' },
        });
        lastStatus = response.status;
        error = null;
        if (response.ok) {
          return { ok: true, attempts: attempt, lastStatus, error: null };
        }
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
        lastStatus = null;
      }
      if (attempt < attempts) {
        await this.sleep(retryDelayMs);
      }
    }
    return { ok: false, attempts, lastStatus, error };
  }

  /**
   * Compares the window after the rollback with the baseline in the incident
   * evidence. Recovery needs the 5xx share and the error-log rate to be within
   * the configured limits. Missing telemetry or missing traffic is not recovery.
   */
  async checkRecovery(params: {
    project: Project;
    incident: Incident;
    now: Date;
  }): Promise<RecoveryResult> {
    const { project, incident, now } = params;
    const { windowMinutes, maxRatio, shareSlack, errorSlackPerMinute } = this.config.recovery;
    const hasProm = Boolean(project.prometheusJob);
    const hasLoki = Boolean(project.lokiLabels);
    const measurements: Record<string, unknown> = {};
    const reasons: string[] = [];

    if (!hasProm && !hasLoki) {
      return {
        recovered: false,
        reasons: ['Project has no Prometheus job or Loki labels, so recovery cannot be measured'],
        measurements,
      };
    }

    const evidence = incident.evidence;

    if (hasProm) {
      const job = project.prometheusJob;
      const errors =
        (await this.prometheus.queryScalar(
          this.prometheus.build5xxIncreaseQuery(job, windowMinutes),
          now,
        )) ?? 0;
      const total =
        (await this.prometheus.queryScalar(
          this.prometheus.buildTotalIncreaseQuery(job, windowMinutes),
          now,
        )) ?? 0;
      const baseline = evidence?.signals?.metrics5xx?.baselineRate ?? 0;
      const limit = baseline * maxRatio + shareSlack;
      const share = total > 0 ? errors / total : null;
      measurements.fiveXxShare = { current: share, baseline, limit, requests: total };
      if (share === null) {
        reasons.push(`No request traffic in the last ${windowMinutes} minutes`);
      } else if (share > limit) {
        reasons.push(`5xx share ${pct(share)} is above the limit ${pct(limit)}`);
      }
    }

    if (hasLoki) {
      const query = `count_over_time(${this.loki.buildLogQuery(project.lokiLabels)}[${windowMinutes}m])`;
      const count = await this.loki.queryScalar(query, now);
      const baselineMinutes = minutesBetween(evidence?.windows?.baseline) ?? windowMinutes;
      const baselinePerMinute = (evidence?.signals?.errorLogs?.baselineCount ?? 0) / baselineMinutes;
      const perMinute = count / windowMinutes;
      const limit = baselinePerMinute * maxRatio + errorSlackPerMinute;
      measurements.errorLogs = { perMinute, baselinePerMinute, limit };
      if (perMinute > limit) {
        reasons.push(
          `Error logs at ${perMinute.toFixed(2)} per minute are above the limit ${limit.toFixed(2)}`,
        );
      }
    }

    this.logger.log(
      `Recovery check for incident ${incident.id}: ${reasons.length === 0 ? 'recovered' : 'not recovered'}`,
    );
    return { recovered: reasons.length === 0, reasons, measurements };
  }

  /** Overridden in tests so retries do not wait in real time. */
  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
