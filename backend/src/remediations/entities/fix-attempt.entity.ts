import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Incident } from '../../incidents/entities/incident.entity';
import { Project } from '../../projects/entities/project.entity';
import { FixAttemptStatus, OPEN_FIX_ATTEMPT_STATUSES } from '../enums/fix-attempt.enums';
import { Remediation } from './remediation.entity';

/** One test run's result. Output is redacted and capped before it is stored. */
export interface FixTestRunRecord {
  framework: 'jest' | 'pytest' | 'unknown';
  command: string;
  exitCode: number | null;
  timedOut: boolean;
  reportedTests: boolean;
  total: number;
  passed: number;
  failed: number;
  failingTests: string[];
  durationMs: number;
  /** Redacted and truncated. */
  output: string;
  outputTruncated: boolean;
}

export interface FixRegressionRecord {
  /** NOT_REQUIRED when the draft had no regression test. */
  status:
    | 'NOT_REQUIRED'
    | 'PASSED'
    | 'NOT_FAILING_BEFORE'
    | 'NOT_PASSING_AFTER'
    | 'NOT_RUN'
    | 'UNSUPPORTED_FRAMEWORK';
  path: string | null;
  before: FixTestRunRecord | null;
  after: FixTestRunRecord | null;
}

export interface FixValidationRecord {
  /** Errors from the last validation of the patch. Empty when it passed. */
  errors: string[];
  files: Array<{ path: string; added: number; removed: number; isNew: boolean }>;
  changedLines: number;
}

/**
 * One attempt to produce a fix PR for an incident. The patch, the test results and
 * the reason for any failure are kept so a reviewer can see what happened. No
 * prompt or model reply is stored; the model name and prompt version are.
 */
@Entity()
@Index('IDX_fix_attempt_incidentId', ['incidentId'])
@Index('IDX_fix_attempt_projectId_createdAt', ['projectId', 'createdAt'])
// At most one open attempt per incident.
@Index('UQ_fix_attempt_one_open_per_incident', ['incidentId'], {
  unique: true,
  where: `"status" IN (${OPEN_FIX_ATTEMPT_STATUSES.map((s) => `'${s}'`).join(', ')})`,
})
export class FixAttempt {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  incidentId: string;

  @ManyToOne(() => Incident, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'incidentId' })
  incident: Incident;

  @Column({ type: 'uuid' })
  remediationId: string;

  @ManyToOne(() => Remediation, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'remediationId' })
  remediation: Remediation;

  @Column({ type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project: Project;

  @Column({ type: 'varchar', default: FixAttemptStatus.QUEUED })
  status: FixAttemptStatus;

  /** 1 for the first attempt on the incident, 2 for the next, and so on. */
  @Column({ type: 'int', default: 1 })
  attemptNumber: number;

  /** Drafting calls made so far. At most 2 per attempt. */
  @Column({ type: 'int', default: 0 })
  iterations: number;

  /** Unified diff that was validated and tested. Null until one exists. */
  @Column({ type: 'text', nullable: true, default: null })
  patch: string | null;

  /** The model's rationale for the patch. Redacted. */
  @Column({ type: 'text', nullable: true, default: null })
  rationale: string | null;

  @Column({ type: 'jsonb', nullable: true, default: null })
  validation: FixValidationRecord | null;

  @Column({ type: 'jsonb', nullable: true, default: null })
  baselineTest: FixTestRunRecord | null;

  @Column({ type: 'jsonb', nullable: true, default: null })
  patchedTest: FixTestRunRecord | null;

  @Column({ type: 'jsonb', nullable: true, default: null })
  regressionCheck: FixRegressionRecord | null;

  @Column({ type: 'varchar', nullable: true, default: null })
  branch: string | null;

  @Column({ type: 'int', nullable: true, default: null })
  prNumber: number | null;

  @Column({ type: 'varchar', nullable: true, default: null })
  prUrl: string | null;

  @Column({ type: 'text', nullable: true, default: null })
  failureReason: string | null;

  /** Model name and prompt version of the drafting calls. Null when no call was made. */
  @Column({ type: 'varchar', nullable: true, default: null })
  model: string | null;

  @Column({ type: 'varchar', nullable: true, default: null })
  promptVersion: string | null;

  @Column({ type: 'timestamp', nullable: true, default: null })
  startedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true, default: null })
  finishedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
