import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { IncidentState } from '../enums/incident-state.enum';
import { Incident } from './incident.entity';

@Entity()
@Index('IDX_timeline_incidentId', ['incidentId'])
export class IncidentTimelineEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  incidentId: string;

  @ManyToOne(() => Incident, (incident) => incident.timeline, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'incidentId' })
  incident: Incident;

  @Column({ type: 'varchar', nullable: true })
  fromState: IncidentState | null;

  @Column({ type: 'varchar' })
  toState: IncidentState;

  @Column({ type: 'varchar', nullable: true })
  reason: string | null;

  @Column({ type: 'varchar', default: 'system' })
  actor: string;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt: Date;
}
