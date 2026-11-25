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
  };
  sampleStackTrace?: string;
  isNew: boolean;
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
}

@Entity()
@Index('IDX_incident_projectId', ['projectId'])
@Index('IDX_incident_releaseId', ['releaseId'])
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
