import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditLog } from '../audit/entities/audit-log.entity';
import { GithubInstallation } from '../github/entities/github-installation.entity';
import { Incident } from '../incidents/entities/incident.entity';
import { Project } from '../projects/entities/project.entity';
import { Remediation } from '../remediations/entities/remediation.entity';
import { Team } from '../teams/entities/team.entity';
import { User } from '../users/entities/user.entity';
import { AuditModule } from '../audit/audit.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

@Module({
  imports: [
    AuditModule,
    TypeOrmModule.forFeature([
      User,
      Team,
      Project,
      Incident,
      Remediation,
      AuditLog,
      GithubInstallation,
    ]),
  ],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule { }
