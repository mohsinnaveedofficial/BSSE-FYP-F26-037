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
import { Incident } from '../../incidents/entities/incident.entity';
import { Project } from '../../projects/entities/project.entity';
import {
  NotificationChannelType,
  NotificationDeliveryStatus,
  NotificationType,
} from '../enums/notification.enums';

@Entity()
@Index('IDX_notification_delivery_project_created', ['projectId', 'createdAt'])
@Index('IDX_notification_delivery_cooldown', [
  'projectId',
  'fingerprint',
  'type',
  'status',
  'sentAt',
])
@Unique('UQ_notification_delivery_idempotency', [
  'incidentId',
  'type',
  'channel',
  'recipient',
])
@Unique('UQ_notification_delivery_remediation', [
  'remediationId',
  'type',
  'channel',
  'recipient',
])
export class NotificationDelivery {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project: Project;

  @Column({ type: 'uuid', nullable: true, default: null })
  incidentId: string | null;

  @ManyToOne(() => Incident, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'incidentId' })
  incident: Incident | null;

  @Column({ type: 'varchar', nullable: true, default: null })
  fingerprint: string | null;

  /** Set for APPROVAL_NEEDED and REMEDIATION_RESULT. Those rows keep incidentId null. */
  @Column({ type: 'uuid', nullable: true, default: null })
  remediationId: string | null;

  @Column({ type: 'varchar' })
  channel: NotificationChannelType;

  @Column({ type: 'varchar' })
  recipient: string;

  @Column({ type: 'varchar' })
  type: NotificationType;

  @Column({ type: 'varchar', default: NotificationDeliveryStatus.PENDING })
  status: NotificationDeliveryStatus;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ type: 'text', nullable: true, default: null })
  error: string | null;

  @Column({ type: 'timestamp', nullable: true, default: null })
  sentAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
