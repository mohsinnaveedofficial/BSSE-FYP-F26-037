import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { INCIDENT_DETECTION_QUEUE } from '../incidents/incidents.constants';
import { LokiClientService } from '../incidents/telemetry/loki-client.service';
import { PrometheusClientService } from '../incidents/telemetry/prometheus-client.service';

export const SYSTEM_CHECK_TIMEOUT_MS = 2_000;

export type SystemCheckName =
  'postgres' | 'redis' | 'prometheus' | 'loki' | 'queue';

export interface SystemCheck {
  name: SystemCheckName;
  label: string;
  status: 'ok' | 'down';
  /** Time the check took, including a failed one. */
  latencyMs: number;
  /** ISO time the check started. */
  checkedAt: string;
  /** Outcome class only. Error text is not returned, because it can contain hosts or credentials. */
  error: 'timeout' | 'unreachable' | null;
  /** Job counts for the queue check. Null for the other checks. */
  queueCounts: { waiting: number; active: number; failed: number } | null;
}

export interface SystemStatusResponse {
  checkedAt: string;
  overall: 'ok' | 'degraded';
  checks: SystemCheck[];
}

class CheckTimeoutError extends Error {
  constructor() {
    super('check timed out');
    this.name = 'CheckTimeoutError';
  }
}

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CheckTimeoutError()), timeoutMs);
  });
  return Promise.race([work, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Health of the platform's own dependencies, for the super-admin status page.
 * Each check runs in parallel with its own timeout. Responses contain status,
 * latency and time only, never connection strings, URLs or error messages.
 */
@Injectable()
export class SystemStatusService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly prometheus: PrometheusClientService,
    private readonly loki: LokiClientService,
    @InjectQueue(INCIDENT_DETECTION_QUEUE) private readonly queue: Queue,
  ) { }

  async check(): Promise<SystemStatusResponse> {
    const checks = await Promise.all([
      this.run('postgres', 'Postgres', async () => {
        await this.dataSource.query('SELECT 1');
        return null;
      }),
      this.run('redis', 'Redis', async () => {
        // BullMQ's IRedisClient type does not declare PING, so narrow through unknown
        // to the one command this check uses. The runtime client is ioredis, which has it.
        const client = (await this.queue.client) as unknown as { ping(): Promise<string> };
        await client.ping();
        return null;
      }),
      this.run('prometheus', 'Prometheus', () =>
        this.prometheus.ping().then(() => null),
      ),
      this.run('loki', 'Loki', () => this.loki.ping().then(() => null)),
      this.run('queue', 'Job queue', async () => {
        const counts = await this.queue.getJobCounts(
          'waiting',
          'active',
          'failed',
        );
        return {
          waiting: counts.waiting ?? 0,
          active: counts.active ?? 0,
          failed: counts.failed ?? 0,
        };
      }),
    ]);

    return {
      checkedAt: new Date().toISOString(),
      overall: checks.every((check) => check.status === 'ok')
        ? 'ok'
        : 'degraded',
      checks,
    };
  }

  private async run(
    name: SystemCheckName,
    label: string,
    work: () => Promise<{
      waiting: number;
      active: number;
      failed: number;
    } | null>,
  ): Promise<SystemCheck> {
    const started = Date.now();
    const checkedAt = new Date(started).toISOString();
    try {
      const counts = await withTimeout(work(), SYSTEM_CHECK_TIMEOUT_MS);
      return {
        name,
        label,
        status: 'ok',
        latencyMs: Date.now() - started,
        checkedAt,
        error: null,
        queueCounts: counts,
      };
    } catch (error) {
      return {
        name,
        label,
        status: 'down',
        latencyMs: Date.now() - started,
        checkedAt,
        error: error instanceof CheckTimeoutError ? 'timeout' : 'unreachable',
        queueCounts: null,
      };
    }
  }
}
