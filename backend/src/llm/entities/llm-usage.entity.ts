import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Calls the gateway made for one project on one UTC day. The row is the daily
 * budget counter: it holds a number, never a prompt or a reply.
 */
@Entity({ name: 'llm_usage' })
export class LlmUsage {
  @PrimaryColumn({ type: 'uuid' })
  projectId: string;

  /** UTC calendar day, yyyy-mm-dd. */
  @PrimaryColumn({ type: 'varchar', length: 10 })
  day: string;

  @Column({ type: 'int', default: 0 })
  calls: number;

  @UpdateDateColumn()
  updatedAt: Date;
}
