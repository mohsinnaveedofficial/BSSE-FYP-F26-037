import { Exclude } from 'class-transformer';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Role } from '../enums/role.enum';

@Entity()
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  email: string;

  /** bcrypt hash. Not selected by default; only the login lookup asks for it. */
  @Exclude()
  @Column({ select: false })
  password: string;

  @Column()
  name: string;

  @Column({ type: 'varchar', default: Role.TEAM_MEMBER })
  role: Role;

  @Column({ type: 'boolean', default: false })
  isEmailVerified: boolean;

  @Index('IDX_user_teamId')
  @Column({ type: 'uuid', nullable: true, default: null })
  teamId: string | null;

  @Index('UQ_user_githubId', { unique: true, where: '"githubId" IS NOT NULL' })
  @Column({ type: 'varchar', nullable: true, default: null })
  githubId: string | null;

  @Column({ type: 'varchar', nullable: true, default: null })
  githubLogin: string | null;

  /** SHA-256 then bcrypt of the refresh token. Selected only by the refresh check. */
  @Exclude()
  @Column({ type: 'varchar', nullable: true, default: null, select: false })
  hashedRefreshToken: string | null;

  @Exclude()
  @Column({ type: 'varchar', nullable: true, default: null, select: false })
  githubAccessTokenEncrypted: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
