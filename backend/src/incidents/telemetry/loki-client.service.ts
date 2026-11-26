import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_LOKI_URL,
  DEFAULT_TELEMETRY_TIMEOUT_MS,
} from '../incidents.constants';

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
  ): Promise<LokiLogEntry[]> {
    const startNs = BigInt(start.getTime()) * BigInt(1_000_000);
    const endNs = BigInt(end.getTime()) * BigInt(1_000_000);

    const params = new URLSearchParams({
      query,
      start: startNs.toString(),
      end: endNs.toString(),
      limit: String(limit),
      direction: 'FORWARD',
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

  buildLogQuery(
    lokiLabels: Record<string, string> | null,
    filterError = true,
  ): string {
    const labelMatchers = Object.entries(lokiLabels ?? { app: 'nest-demo' })
      .map(([k, v]) => `${k}="${v}"`)
      .join(', ');

    const selector = `{${labelMatchers}}`;
    if (filterError) {
      // Look for error level or 5xx in json or plain text
      return `${selector} | json | level="error" or statusCode >= 500`;
    }
    return selector;
  }
}
