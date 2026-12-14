import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Fix-PR attempts started for one project on one UTC day. The row is the daily
 * budget counter, so it holds a number and nothing about the repository.
 */
@Entity({ name: 'fix_pr_usage' })
export class FixPrUsage {
  @PrimaryColumn({ type: 'uuid' })
  projectId: string;

  /** UTC calendar day, yyyy-mm-dd. */
  @PrimaryColumn({ type: 'varchar', length: 10 })
  day: string;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @UpdateDateColumn()
  updatedAt: Date;
}
