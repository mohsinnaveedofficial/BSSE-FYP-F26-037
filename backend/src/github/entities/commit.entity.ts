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

export type CommitFileChange = {
  filename: string;
  status: string;
  patch: string | null;
  truncated: boolean;
};

@Entity()
@Unique('UQ_commit_project_sha', ['projectId', 'sha'])
@Index('IDX_commit_projectId', ['projectId'])
export class Commit {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project: Project;

  @Column()
  sha: string;

  @Column({ type: 'text' })
  message: string;

  @Column({ type: 'varchar', nullable: true })
  authorName: string | null;

  @Column({ type: 'varchar', nullable: true })
  authorEmail: string | null;

  @Column({ type: 'timestamp', nullable: true })
  authoredAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  htmlUrl: string | null;

  @Column({ type: 'jsonb', default: [] })
  files: CommitFileChange[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
