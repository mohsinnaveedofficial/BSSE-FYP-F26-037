import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_PROMETHEUS_URL,
  DEFAULT_TELEMETRY_TIMEOUT_MS,
} from '../incidents.constants';

import {
  MatrixSeries,
  VectorSample,
  parseMatrix,
  parseVector,
} from './series';
import {
  TelemetryScopeError,
  isValidPrometheusJob,
  escapeLabelValue,
} from './telemetry-scope';

/**
 * `job="x", ` for the project's Prometheus job. Throws when the job is not set,
 * so no query can run across every job on the server.
 */
function jobFilterFor(job: string | null): string {
  if (!isValidPrometheusJob(job)) {
    throw new TelemetryScopeError(
      'Prometheus job is not configured for this project; the query was refused',
    );
  }
  return `job="${escapeLabelValue(job)}", `;
}

export interface PrometheusMetricResult {
  metric: Record<string, string>;
  value: [number, string]; // [timestamp, valueString]
}

export interface PrometheusQueryResponse {
  status: string;
  data: {
    resultType: string;
    result: PrometheusMetricResult[];
  };
}

@Injectable()
export class PrometheusClientService {
  private readonly logger = new Logger(PrometheusClientService.name);
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly configService: ConfigService) {
    this.baseUrl = (
      this.configService.get<string>('PROMETHEUS_URL') ?? DEFAULT_PROMETHEUS_URL
    ).replace(/\/+$/, '');
    this.timeoutMs =
      this.configService.get<number>('TELEMETRY_TIMEOUT_MS') ??
      DEFAULT_TELEMETRY_TIMEOUT_MS;
  }

  async query(query: string, time?: Date): Promise<PrometheusMetricResult[]> {
    const params = new URLSearchParams({ query });
    if (time) {
      params.set('time', (time.getTime() / 1000).toString());
    }

    const url = `${this.baseUrl}/api/v1/query?${params.toString()}`;

    let response: Response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: { Accept: 'application/json' },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Prometheus request failed for ${query}: ${msg}`);
      throw new Error(`Prometheus request failed: ${msg}`);
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      this.logger.warn(`Prometheus HTTP ${response.status} for ${query}: ${text}`);
      throw new Error(`Prometheus returned HTTP ${response.status}`);
    }

    const payload = (await response.json()) as PrometheusQueryResponse;
    return payload?.data?.result ?? [];
  }

  async queryScalar(query: string, time?: Date): Promise<number | null> {
    const results = await this.query(query, time);
    if (!results.length) {
      return null;
    }
    // Sum across all series in the result
    let sum = 0;
    for (const r of results) {
      const val = parseFloat(r.value[1]);
      if (!isNaN(val)) {
        sum += val;
      }
    }
    return sum;
  }

  build5xxRateQuery(job: string | null, windowMinutes: number): string {
    const jobFilter = jobFilterFor(job);
    return `sum(rate(http_requests_total{${jobFilter}status_code=~"5.."}[${windowMinutes}m])) or vector(0)`;
  }

  buildTotalRateQuery(job: string | null, windowMinutes: number): string {
    const jobFilter = jobFilterFor(job);
    return `sum(rate(http_requests_total{${jobFilter}}[${windowMinutes}m])) or vector(0)`;
  }

  build5xxIncreaseQuery(job: string | null, windowMinutes: number): string {
    const jobFilter = jobFilterFor(job);
    return `sum(increase(http_requests_total{${jobFilter}status_code=~"5.."}[${windowMinutes}m])) or vector(0)`;
  }

  /** Range query, one sample per step. */
  async queryRange(
    query: string,
    start: Date,
    end: Date,
    stepSeconds: number,
  ): Promise<MatrixSeries[]> {
    const params = new URLSearchParams({
      query,
      start: String(start.getTime() / 1000),
      end: String(end.getTime() / 1000),
      step: String(stepSeconds),
    });
    const url = `${this.baseUrl}/api/v1/query_range?${params.toString()}`;
    let response: Response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: { Accept: 'application/json' },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Prometheus request failed for ${query}: ${msg}`);
      throw new Error(`Prometheus request failed: ${msg}`);
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      this.logger.warn(`Prometheus HTTP ${response.status} for ${query}: ${text}`);
      throw new Error(`Prometheus returned HTTP ${response.status}`);
    }
    const payload = (await response.json()) as {
      data?: { result?: unknown };
    };
    return parseMatrix(payload?.data?.result);
  }

  /** Instant vector query with parsed numeric values (keeps label sets). */
  async queryVector(query: string, time?: Date): Promise<VectorSample[]> {
    const results = await this.query(query, time);
    return parseVector(results);
  }

  /**
   * Readiness probe for the system status page. Throws without the URL or the
   * response body, so a failure message never carries a configured address.
   */
  async ping(): Promise<void> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/-/ready`, {
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new Error('Prometheus is unreachable');
    }
    if (!response.ok) {
      throw new Error(`Prometheus returned HTTP ${response.status}`);
    }
  }

  buildTotalIncreaseQuery(job: string | null, windowMinutes: number): string {
    const jobFilter = jobFilterFor(job);
    return `sum(increase(http_requests_total{${jobFilter}}[${windowMinutes}m])) or vector(0)`;
  }
}
