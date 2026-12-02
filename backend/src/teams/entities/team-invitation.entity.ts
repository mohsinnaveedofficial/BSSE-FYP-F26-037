import { Exclude } from 'class-transformer';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Role } from '../../users/enums/role.enum';

@Entity()
@Index('IDX_team_invitation_teamId', ['teamId'])
export class TeamInvitation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  teamId: string;

  @Column()
  email: string;

  @Column({ type: 'varchar', default: Role.TEAM_MEMBER })
  role: Role;

  /** SHA-256 of the raw token that is emailed. The raw token is never stored. */
  @Exclude()
  @Index('UQ_team_invitation_tokenHash', { unique: true })
  @Column()
  tokenHash: string;

  @Column({ type: 'uuid' })
  invitedById: string;

  @Column({ type: 'timestamp' })
  expiresAt: Date;

  @Column({ type: 'timestamp', nullable: true, default: null })
  acceptedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
