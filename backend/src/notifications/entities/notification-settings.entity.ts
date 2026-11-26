import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { IncidentSeverity } from '../../incidents/enums/incident-severity.enum';
import { Project } from '../../projects/entities/project.entity';
import { DEFAULT_COOLDOWN_MINUTES } from '../notifications.constants';

@Entity()
@Index('IDX_notification_settings_projectId', ['projectId'], { unique: true })
export class NotificationSettings {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  projectId: string;

  @OneToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project: Project;

  @Column({ type: 'boolean', default: false })
  telegramEnabled: boolean;

  @Column({ type: 'varchar', nullable: true, default: null })
  telegramChatId: string | null;

  @Column({ type: 'boolean', default: true })
  emailEnabled: boolean;

  @Column({ type: 'jsonb', default: [] })
  extraEmailRecipients: string[];

  @Column({ type: 'int', default: DEFAULT_COOLDOWN_MINUTES })
  cooldownMinutes: number;

  @Column({ type: 'varchar', default: IncidentSeverity.LOW })
  minSeverity: IncidentSeverity;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
