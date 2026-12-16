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
import type { StackDetectionRecord } from '../../onboarding/onboarding.types';
import { User } from '../../users/entities/user.entity';
import { OnboardingState } from '../enums/onboarding-state.enum';
import { DeployTargetType } from '../enums/deploy-target-type.enum';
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

  /** Last stack detection, including the reason when the stack is UNKNOWN. */
  @Column({ type: 'jsonb', nullable: true })
  stackDetection: StackDetectionRecord | null;

  @Column({ type: 'varchar', default: OnboardingState.NOT_STARTED })
  onboardingState: OnboardingState;

  @Column({ type: 'varchar', nullable: true })
  onboardingBranch: string | null;

  @Column({ type: 'int', nullable: true })
  onboardingPrNumber: number | null;

  @Column({ type: 'varchar', nullable: true })
  onboardingPrUrl: string | null;

  /** When the onboarding PR was opened. The no-run timeout is measured from here. */
  @Column({ type: 'timestamp', nullable: true })
  onboardingStartedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  onboardingFailureReason: string | null;

  @Column({ type: 'jsonb', nullable: true })
  lokiLabels: Record<string, string> | null;

  @Column({ type: 'varchar', nullable: true })
  prometheusJob: string | null;

  /** How a rollback is executed for this project. Null means rollbacks are not possible. */
  @Column({ type: 'varchar', nullable: true, default: null })
  deployTargetType: DeployTargetType | null;

  /** Workflow file (for example `rollback.yml`) that GITHUB_WORKFLOW dispatches. */
  @Column({ type: 'varchar', nullable: true, default: null })
  rollbackWorkflowFile: string | null;

  /** Health endpoint checked after a rollback. A rollback is refused without one. */
  @Column({ type: 'varchar', nullable: true, default: null })
  healthUrl: string | null;

  /** Opt-in for fix-PR attempts. Off by default. FIXPR_ENABLED must also be true. */
  @Column({ type: 'boolean', default: false })
  fixPrEnabled?: boolean;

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
