import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * One row per project while a rollout runs. Rows expire, so a crashed worker
 * cannot hold the lock forever. Acquired and released with raw SQL in
 * RolloutLockService.
 */
@Entity('project_rollout_lock')
export class ProjectRolloutLock {
  @PrimaryColumn({ type: 'uuid' })
  projectId: string;

  @Column({ type: 'varchar' })
  token: string;

  @Column({ type: 'varchar' })
  remediationId: string;

  @Column({ type: 'timestamp' })
  expiresAt: Date;
}
