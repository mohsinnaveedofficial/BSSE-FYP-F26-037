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
import { User } from '../../users/entities/user.entity';
import { ProjectStack } from '../enums/project-stack.enum';

/**
 * ProjectMember (projectId, userId, role) will be added later for approval RBAC.
 * Access checks live in ProjectsService so membership can be included there
 * without changing controllers.
 */
@Entity()
@Unique('UQ_project_owner_githubRepoId', ['ownerId', 'githubRepoId'])
@Index('IDX_project_ownerId', ['ownerId'])
export class Project {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({ type: 'bigint' })
  githubRepoId: string;

  @Column()
  githubRepoFullName: string;

  @Column()
  defaultBranch: string;

  @Column({ type: 'boolean' })
  isPrivate: boolean;

  @Column({ type: 'varchar', default: ProjectStack.UNKNOWN })
  stack: ProjectStack;

  @Column({ type: 'jsonb', nullable: true })
  lokiLabels: Record<string, string> | null;

  @Column({ type: 'varchar', nullable: true })
  prometheusJob: string | null;

  @Column({ type: 'uuid' })
  ownerId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'ownerId' })
  owner: User;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
