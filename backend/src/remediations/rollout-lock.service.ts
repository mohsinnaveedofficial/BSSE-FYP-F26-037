import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { Repository } from 'typeorm';
import { ProjectRolloutLock } from './entities/project-rollout-lock.entity';
import { REMEDIATION_CONFIG } from './remediations.constants';
import type { RemediationConfig } from './remediation-config';

export interface RolloutLockHandle {
  readonly token: string;
  release(): Promise<void>;
}

/**
 * One rollback at a time per project. Built on a row in project_rollout_lock:
 * an INSERT succeeds only when no row exists or the existing row has expired.
 * An expired lock is taken over, so a crashed worker cannot block the project
 * for longer than REMEDIATION_LOCK_TTL_MINUTES.
 */
@Injectable()
export class RolloutLockService {
  constructor(
    @InjectRepository(ProjectRolloutLock)
    private readonly locks: Repository<ProjectRolloutLock>,
    @Inject(REMEDIATION_CONFIG)
    private readonly config: RemediationConfig,
  ) {}

  /** Returns a handle, or null when another rollout holds the lock. */
  async acquire(
    projectId: string,
    remediationId: string,
    now: Date = new Date(),
  ): Promise<RolloutLockHandle | null> {
    const token = randomUUID();
    const expiresAt = new Date(now.getTime() + this.config.lockTtlMinutes * 60_000);
    const rows: Array<{ token: string }> = await this.locks.query(
      `INSERT INTO "project_rollout_lock" ("projectId", "token", "remediationId", "expiresAt")
       VALUES ($1, $2, $3, $4)
       ON CONFLICT ("projectId") DO UPDATE SET
         "token" = EXCLUDED."token",
         "remediationId" = EXCLUDED."remediationId",
         "expiresAt" = EXCLUDED."expiresAt"
       WHERE "project_rollout_lock"."expiresAt" < $5
       RETURNING "token"`,
      [projectId, token, remediationId, expiresAt, now],
    );
    if (!rows || rows.length === 0) {
      return null;
    }
    return {
      token,
      release: async () => {
        await this.locks.query(
          `DELETE FROM "project_rollout_lock" WHERE "projectId" = $1 AND "token" = $2`,
          [projectId, token],
        );
      },
    };
  }
}
