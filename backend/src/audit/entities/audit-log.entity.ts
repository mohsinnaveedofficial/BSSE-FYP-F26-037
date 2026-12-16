import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { AuditActorType } from '../../remediations/enums/remediation.enums';

/**
 * Append-only record of security- and remediation-relevant actions. Rows are
 * never updated or deleted by application code.
 */
@Entity()
@Index('IDX_audit_log_project_created', ['projectId', 'createdAt'])
@Index('IDX_audit_log_entity', ['entityType', 'entityId'])
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Project the entry belongs to. Null for platform-level events. */
  @Column({ type: 'uuid', nullable: true, default: null })
  projectId: string | null;

  @Column({ type: 'varchar' })
  actorType: AuditActorType;

  /** User id for user actions. Null for system actions. */
  @Column({ type: 'varchar', nullable: true, default: null })
  actorId: string | null;

  @Column({ type: 'varchar' })
  action: string;

  @Column({ type: 'varchar' })
  entityType: string;

  @Column({ type: 'varchar' })
  entityId: string;

  @Column({ type: 'jsonb', nullable: true, default: null })
  before: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true, default: null })
  after: Record<string, unknown> | null;

  @Column({ type: 'varchar', nullable: true, default: null })
  ip: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
