import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { Release } from '../../github/entities/release.entity';
import { Incident } from '../../incidents/entities/incident.entity';
import { Project } from '../../projects/entities/project.entity';
import {
  RemediationStatus,
  RemediationType,
  OPEN_REMEDIATION_STATUSES,
} from '../enums/remediation.enums';
import type { RemediationReason, SafetyBlock } from '../rules/types';

/**
 * A proposed or executed response to an incident.
 *
 * `confidence` is a rule-based score, not a probability. `confidenceUncalibrated`
 * stays true until the scores are calibrated against labelled incidents.
 *
 * `targetReleaseId` is the release that is suspected (the one that went bad).
 * `rollbackToReleaseId` is the earlier release a rollback would restore.
 */
@Entity()
@Index('IDX_remediation_projectId_createdAt', ['projectId', 'createdAt'])
@Index('IDX_remediation_incidentId', ['incidentId'])
@Index(
  'UQ_remediation_open_per_incident_type',
  ['incidentId', 'type'],
  {
    unique: true,
    where: `"status" IN (${OPEN_REMEDIATION_STATUSES.map((s) => `'${s}'`).join(', ')})`,
  },
)
@Unique('UQ_remediation_idempotencyKey', ['idempotencyKey'])
export class Remediation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  incidentId: string;

  @ManyToOne(() => Incident, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'incidentId' })
  incident: Incident;

  @Column({ type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project: Project;

  @Column({ type: 'varchar' })
  type: RemediationType;

  @Column({ type: 'varchar', default: RemediationStatus.PENDING })
  status: RemediationStatus;

  @Column({ type: 'uuid', nullable: true, default: null })
  targetReleaseId: string | null;

  @ManyToOne(() => Release, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'targetReleaseId' })
  targetRelease: Release | null;

  @Column({ type: 'uuid', nullable: true, default: null })
  rollbackToReleaseId: string | null;

  @ManyToOne(() => Release, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'rollbackToReleaseId' })
  rollbackToRelease: Release | null;

  /** `system` for rule-based recommendations, otherwise the requesting user's id. */
  @Column({ type: 'varchar' })
  recommendedBy: string;

  @Column({ type: 'boolean', default: false })
  requestedByMember: boolean;

  @Column({ type: 'varchar', nullable: true, default: null })
  decidedBy: string | null;

  @Column({ type: 'timestamp', nullable: true, default: null })
  decidedAt: Date | null;

  @Column({ type: 'text', nullable: true, default: null })
  decisionComment: string | null;

  /** Uncalibrated rule score in [0, 1]. Null when the incident has no cause analysis. */
  @Column({ type: 'double precision', nullable: true, default: null })
  confidence: number | null;

  @Column({ type: 'boolean', default: true })
  confidenceUncalibrated: boolean;

  @Column({ type: 'jsonb', default: [] })
  reasons: RemediationReason[];

  @Column({ type: 'jsonb', default: [] })
  safetyBlocks: SafetyBlock[];

  /**
   * Makes a recommendation or request idempotent. System recommendations use
   * `system:<incident>:<type>:<rollbackTo>`. Requests use the Idempotency-Key
   * header when present, otherwise a random id.
   */
  @Column({ type: 'varchar', length: 255 })
  idempotencyKey: string;

  @Column({ type: 'timestamp' })
  expiresAt: Date;

  @Column({ type: 'timestamp', nullable: true, default: null })
  executionStartedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true, default: null })
  executionFinishedAt: Date | null;

  @Column({ type: 'text', nullable: true, default: null })
  failureReason: string | null;

  /** Health and recovery results, written when execution ends. */
  @Column({ type: 'jsonb', nullable: true, default: null })
  verification: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
