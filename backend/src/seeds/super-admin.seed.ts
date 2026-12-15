import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';

/**
 * Seeds a SUPER_ADMIN user if configured via env vars.
 * Used for initial setup without manual DB access.
 */
@Injectable()
export class SuperAdminSeed {
  private readonly logger = new Logger(SuperAdminSeed.name);

  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly configService: ConfigService,
  ) { }

  async run(): Promise<void> {
    // Platform owners have no workspace. Detach any super admin that still has a team
    // from before this rule existed. Runs on every start and does nothing when none exist.
    const detached = await this.usersRepository.update(
      { role: Role.SUPER_ADMIN, teamId: Not(IsNull()) },
      { teamId: null },
    );
    if (detached.affected) {
      this.logger.log(`Detached ${detached.affected} super admin(s) from their team`);
    }

    const email = this.configService.get<string>('SEED_SUPER_ADMIN_EMAIL');
    const password = this.configService.get<string>('SEED_SUPER_ADMIN_PASSWORD');

    if (!email || !password) {
      this.logger.debug('SEED_SUPER_ADMIN_EMAIL or SEED_SUPER_ADMIN_PASSWORD not set, skipping seed');
      return;
    }

    const existing = await this.usersRepository.findOne({ where: { email } });
    if (existing) {
      if (existing.role === Role.SUPER_ADMIN) {
        this.logger.log(`SUPER_ADMIN already exists: ${email}`);
        return;
      }
      this.logger.warn(`User ${email} exists but is not SUPER_ADMIN, skipping seed`);
      return;
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = this.usersRepository.create({
      email,
      name: 'Super Admin',
      password: hashedPassword,
      role: Role.SUPER_ADMIN,
      isEmailVerified: true,
    });

    await this.usersRepository.save(user);
    this.logger.log(`SUPER_ADMIN created: ${email}`);
  }
}
