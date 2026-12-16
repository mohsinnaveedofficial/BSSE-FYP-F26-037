import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LlmUsage } from './entities/llm-usage.entity';

export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * The per-project daily call budget. One statement both checks and increments, so
 * two workers cannot both take the last slot. When the project is already at the
 * limit the conditional update matches no row and nothing is returned.
 */
@Injectable()
export class LlmUsageService {
  constructor(
    @InjectRepository(LlmUsage)
    private readonly usage: Repository<LlmUsage>,
  ) { }

  /** True when a call slot was taken. False when today's limit is already used. Throws on a database error. */
  async tryReserve(projectId: string, limit: number, now: Date = new Date()): Promise<boolean> {
    if (limit <= 0) return false;
    const rows: unknown = await this.usage.query(
      `INSERT INTO "llm_usage" ("projectId", "day", "calls", "updatedAt")
       VALUES ($1, $2, 1, now())
       ON CONFLICT ("projectId", "day")
       DO UPDATE SET "calls" = "llm_usage"."calls" + 1, "updatedAt" = now()
       WHERE "llm_usage"."calls" < $3
       RETURNING "calls"`,
      [projectId, utcDay(now), limit],
    );
    return Array.isArray(rows) && rows.length > 0;
  }
}
