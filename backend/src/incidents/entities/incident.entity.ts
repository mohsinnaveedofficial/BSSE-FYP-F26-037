import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Project } from '../../projects/entities/project.entity';
import { Release } from '../../github/entities/release.entity';
import type {
  CauseHints,
  DetectionRecord,
  ReleaseCorrelation,
} from '../detection/detection.types';
import type { IncidentExplanation } from '../explanation/explanation.types';
import { IncidentSeverity } from '../enums/incident-severity.enum';
import { IncidentState } from '../enums/incident-state.enum';
import { IncidentTimelineEvent } from './incident-timeline-event.entity';

export interface ErrorGroupSummary {
  fingerprint: string;
  count: number;
  message: string;
  topFrame?: {
    file: string;
    function: string;
    line?: number;
    repoPath?: string;
  };
  sampleStackTrace?: string;
  isNew: boolean;
  /** Normalized error type that went into the fingerprint. */
  errorType?: string;
  /** Recipe version of `fingerprint`; see FINGERPRINT_VERSION. */
  fingerprintVersion?: number;
  /** Leading frames of the sample trace, innermost first. */
  frames?: Array<{
    file: string;
    function: string;
    line?: number;
    column?: number;
    isApp: boolean;
    /** Path comparable with commit diff filenames. */
    repoPath?: string;
  }>;
}

export interface RankedSuspect {
  sha: string;
  message: string;
  author?: string | null;
  score: number;
  reason: string;
  matchedFiles: string[];
}

export interface IncidentEvidence {
  /** Signals firing when the incident was created; used to match a recurring problem. */
  firingSignals?: string[];
  signals: {
    errorLogs: {
      baselineCount: number;
      postDeployCount: number;
      ratio: number;
    };
    metrics5xx: {
      baselineRate: number;
      postDeployRate: number;
      totalTraffic: number;
    };
  };
  windows: {
    baseline: { start: string; end: string };
    postDeploy: { start: string; end: string };
  };
  queries: {
    loki?: string;
    prometheus?: string;
  };
  pValue?: number;
  confidence?: number;
  reason: string;
  /** Full explainable record of the detection run that created the incident. */
  detection?: DetectionRecord;
  /** Structured evidence for the later code-change vs not-code decision. */
  causeHints?: CauseHints;
  releaseCorrelation?: ReleaseCorrelation;
}

@Entity()
@Index('IDX_incident_projectId', ['projectId'])
@Index('IDX_incident_releaseId', ['releaseId'])
// At most one open incident per project. Concurrent checks cannot both create one.
@Index('UQ_incident_one_open_per_project', ['projectId'], {
  unique: true,
  where: `"state" NOT IN ('RESOLVED', 'DISMISSED')`,
})
export class Incident {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project: Project;

  @Column({ type: 'uuid' })
  releaseId: string;

  @ManyToOne(() => Release, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'releaseId' })
  release: Release;

  @Column()
  title: string;

  @Column({
    type: 'varchar',
    default: IncidentState.DETECTED,
  })
  state: IncidentState;

  @Column({
    type: 'varchar',
    default: IncidentSeverity.MEDIUM,
  })
  severity: IncidentSeverity;

  @Column({ type: 'jsonb', default: [] })
  fingerprints: string[];

  @Column({ type: 'jsonb', default: [] })
  errorGroups: ErrorGroupSummary[];

  @Column({ type: 'jsonb', default: [] })
  suspects: RankedSuspect[];

  @Column({ type: 'jsonb' })
  evidence: IncidentEvidence;

  /**
   * Plain-language probable cause, written after the incident reaches SUSPECT_FOUND.
   * Null until then. Never read by detection or by recommendations.
   */
  @Column({ type: 'jsonb', nullable: true, default: null })
  explanation?: IncidentExplanation | null;

  @Column({ type: 'timestamp' })
  detectedAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  resolvedAt: Date | null;

  @OneToMany(() => IncidentTimelineEvent, (event) => event.incident, {
    cascade: true,
  })
  timeline: IncidentTimelineEvent[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
