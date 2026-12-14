import { BullModule } from '@nestjs/bullmq';
import { Module, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { GithubInstallation } from '../github/entities/github-installation.entity';
import { Release } from '../github/entities/release.entity';
import { GithubModule } from '../github/github.module';
import { Incident } from '../incidents/entities/incident.entity';
import { IncidentsModule } from '../incidents/incidents.module';
import { NOTIFICATIONS_QUEUE } from '../notifications/notifications.constants';
import { ProjectsModule } from '../projects/projects.module';
import { GitHubWorkflowDispatchTarget } from './deployment-targets/github-workflow-dispatch.target';
import { LocalComposeTarget } from './deployment-targets/local-compose.target';
import { DeploymentTargetResolver } from './deployment-targets/deployment-target-resolver.service';
import { ExecFileCommandRunner } from './deployment-targets/command-runner';
import { ProjectRolloutLock } from './entities/project-rollout-lock.entity';
import { Remediation } from './entities/remediation.entity';
import { loadRemediationConfig } from './remediation-config';
import { RemediationContextService } from './remediation-context.service';
import { RemediationNotifier } from './remediation-notifier.service';
import { RemediationsController } from './remediations.controller';
import { COMMAND_RUNNER, REMEDIATION_CONFIG, REMEDIATION_QUEUE } from './remediations.constants';
import { RemediationsProcessor } from './remediations.processor';
import { RemediationsService } from './remediations.service';
import { RollbackExecutorService } from './rollback-executor.service';
import { RollbackVerifierService } from './rollback-verifier.service';
import { RolloutLockService } from './rollout-lock.service';

@Module({
  imports: [
    forwardRef(() => ProjectsModule),
    forwardRef(() => IncidentsModule),
    forwardRef(() => GithubModule),
    AuditModule,
    TypeOrmModule.forFeature([
      Remediation,
      ProjectRolloutLock,
      Release,
      Incident,
      GithubInstallation,
    ]),
    BullModule.registerQueue({ name: REMEDIATION_QUEUE }, { name: NOTIFICATIONS_QUEUE }),
  ],
  controllers: [RemediationsController],
  providers: [
    {
      provide: REMEDIATION_CONFIG,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        loadRemediationConfig((key) => config.get(key)),
    },
    {
      provide: COMMAND_RUNNER,
      useFactory: () => new ExecFileCommandRunner(),
    },
    GitHubWorkflowDispatchTarget,
    LocalComposeTarget,
    DeploymentTargetResolver,
    RemediationContextService,
    RemediationNotifier,
    RolloutLockService,
    RollbackVerifierService,
    RemediationsService,
    RollbackExecutorService,
    RemediationsProcessor,
  ],
  exports: [RemediationsService],
})
export class RemediationsModule {}
