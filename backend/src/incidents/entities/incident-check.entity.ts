import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

@Entity()
@Unique('UQ_incident_check_release_window', ['releaseId', 'windowMinutes'])
@Index('IDX_incident_check_releaseId', ['releaseId'])
export class IncidentCheck {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  releaseId: string;

  @Column({ type: 'int' })
  windowMinutes: number;

  @Column({ type: 'varchar', default: 'PENDING' })
  status: 'PENDING' | 'SUCCESS' | 'ERROR' | 'SKIPPED';

  @Column({ type: 'boolean', default: false })
  incidentCreated: boolean;

  @Column({ type: 'uuid', nullable: true })
  incidentId: string | null;

  @Column({ type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ type: 'jsonb', nullable: true })
  summary: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt: Date;
}
