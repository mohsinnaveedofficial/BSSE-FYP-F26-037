import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_LOKI_URL,
  DEFAULT_TELEMETRY_TIMEOUT_MS,
} from '../incidents.constants';

import {
  MatrixSeries,
  VectorSample,
  parseMatrix,
  parseVector,
} from './series';
import { TelemetryScopeError, lokiSelector } from './telemetry-scope';

export interface LokiLogEntry {
  timestamp: string;
  line: string;
  stream: Record<string, string>;
}

export interface LokiQueryRangeResult {
  status: string;
  data: {
    resultType: string;
    result: Array<{
      stream: Record<string, string>;
      values: Array<[string, string]>; // [nanoseconds_str, log_line]
    }>;
  };
}

@Injectable()
export class LokiClientService {
  private readonly logger = new Logger(LokiClientService.name);
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(private readonly configService: ConfigService) {
    this.baseUrl = (
      this.configService.get<string>('LOKI_URL') ?? DEFAULT_LOKI_URL
    ).replace(/\/+$/, '');
    this.timeoutMs =
      this.configService.get<number>('TELEMETRY_TIMEOUT_MS') ??
      DEFAULT_TELEMETRY_TIMEOUT_MS;
  }

  async queryRange(
    query: string,
    start: Date,
    end: Date,
    limit = 1000,
    direction: 'FORWARD' | 'BACKWARD' = 'FORWARD',
  ): Promise<LokiLogEntry[]> {
    const startNs = BigInt(start.getTime()) * BigInt(1_000_000);
    const endNs = BigInt(end.getTime()) * BigInt(1_000_000);

    const params = new URLSearchParams({
      query,
      start: startNs.toString(),
      end: endNs.toString(),
      limit: String(limit),
      direction,
    });

    const url = `${this.baseUrl}/loki/api/v1/query_range?${params.toString()}`;

    let response: Response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: { Accept: 'application/json' },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Loki request failed for ${query}: ${msg}`);
      throw new Error(`Loki request failed: ${msg}`);
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      this.logger.warn(`Loki HTTP ${response.status} for ${query}: ${text}`);
      throw new Error(`Loki returned HTTP ${response.status}`);
    }

    const payload = (await response.json()) as LokiQueryRangeResult;
    const entries: LokiLogEntry[] = [];

    for (const streamObj of payload?.data?.result ?? []) {
      for (const [timestampNs, line] of streamObj.values ?? []) {
        entries.push({
          timestamp: timestampNs,
          line,
          stream: streamObj.stream,
        });
      }
    }

    return entries;
  }

  /** Metric query (count_over_time, rate, ...) over a range, one sample per step. */
  async queryMetricRange(
    query: string,
    start: Date,
    end: Date,
    stepSeconds: number,
  ): Promise<MatrixSeries[]> {
    const params = new URLSearchParams({
      query,
      start: String(Math.floor(start.getTime() / 1000)),
      end: String(Math.floor(end.getTime() / 1000)),
      step: String(stepSeconds),
    });
    const payload = await this.getJson<{ data?: { result?: unknown } }>(
      `${this.baseUrl}/loki/api/v1/query_range?${params.toString()}`,
      query,
    );
    return parseMatrix(payload?.data?.result);
  }

  /** Instant metric query evaluated at `time`. */
  async queryInstant(query: string, time: Date): Promise<VectorSample[]> {
    const params = new URLSearchParams({
      query,
      time: String(Math.floor(time.getTime() / 1000)),
    });
    const payload = await this.getJson<{ data?: { result?: unknown } }>(
      `${this.baseUrl}/loki/api/v1/query?${params.toString()}`,
      query,
    );
    return parseVector(payload?.data?.result);
  }

  /** Instant metric query summed over all returned series (0 when empty). */
  async queryScalar(query: string, time: Date): Promise<number> {
    const samples = await this.queryInstant(query, time);
    return samples.reduce((s, v) => s + (Number.isFinite(v.value) ? v.value : 0), 0);
  }

  /** Readiness probe for the system status page. Same error policy as {@link PrometheusClientService.ping}. */
  async ping(): Promise<void> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/ready`, {
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new Error('Loki is unreachable');
    }
    if (!response.ok) {
      throw new Error(`Loki returned HTTP ${response.status}`);
    }
  }

  private async getJson<T>(url: string, query: string): Promise<T> {
    let response: Response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: { Accept: 'application/json' },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Loki request failed for ${query}: ${msg}`);
      throw new Error(`Loki request failed: ${msg}`);
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      this.logger.warn(`Loki HTTP ${response.status} for ${query}: ${text}`);
      throw new Error(`Loki returned HTTP ${response.status}`);
    }
    return (await response.json()) as T;
  }

  /**
   * Stream selector for a project's Loki labels. Throws when the labels are
   * missing or unsafe. There is no fallback label, so the query can only
   * select the project's own streams.
   */
  buildLogQuery(
    lokiLabels: Record<string, string> | null,
    filterError = true,
  ): string {
    const selector = lokiSelector(lokiLabels);
    if (!selector) {
      throw new TelemetryScopeError(
        'Loki labels are not configured for this project; the query was refused',
      );
    }
    if (filterError) {
      // Look for error level or 5xx in json or plain text
      return `${selector} | json | level="error" or statusCode >= 500`;
    }
    return selector;
  }
}
