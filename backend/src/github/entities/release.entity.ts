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
import { Project } from '../../projects/entities/project.entity';

@Entity()
@Unique('UQ_release_project_deployment', ['projectId', 'githubDeploymentId'])
@Index('IDX_release_projectId', ['projectId'])
export class Release {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project: Project;

  @Column({ type: 'bigint' })
  githubDeploymentId: string;

  @Column({ type: 'bigint', nullable: true })
  githubStatusId: string | null;

  @Column({ type: 'varchar', nullable: true })
  environment: string | null;

  @Column()
  sha: string;

  @Column({ type: 'varchar', nullable: true })
  ref: string | null;

  @Column({ type: 'varchar', default: 'pending' })
  status: string;

  @Column({ type: 'timestamp' })
  statusOccurredAt: Date;

  @Column({ type: 'uuid', nullable: true })
  previousReleaseId: string | null;

  @ManyToOne(() => Release, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'previousReleaseId' })
  previousRelease: Release | null;

  @Column({ type: 'boolean', default: false })
  hasMigration: boolean;

  @Column({ type: 'varchar', nullable: true })
  description: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
