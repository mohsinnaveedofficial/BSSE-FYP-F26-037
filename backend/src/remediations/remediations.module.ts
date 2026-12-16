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
import { COMMAND_RUNNER, FIX_PR_REPO_SOURCE, FIX_PR_SANDBOX, REMEDIATION_CONFIG, REMEDIATION_QUEUE } from './remediations.constants';
import { loadFixPrConfig, RemediationConfig } from './remediation-config';
import { FixPrService } from './fix-pr/fix-pr.service';
import { FixAttemptsController } from './fix-pr/fix-attempts.controller';
import { DockerSandboxRunner } from './fix-pr/sandbox';
import { GitRepoSource } from './fix-pr/repo-source';
import { FixAttempt } from './entities/fix-attempt.entity';
import { FixPrUsage } from './entities/fix-pr-usage.entity';
import { Commit } from '../github/entities/commit.entity';
import { LlmModule } from '../llm/llm.module';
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
    LlmModule,
    TypeOrmModule.forFeature([
      Remediation,
      ProjectRolloutLock,
      Release,
      Incident,
      GithubInstallation,
      FixAttempt,
      FixPrUsage,
      Commit,
    ]),
    BullModule.registerQueue({ name: REMEDIATION_QUEUE }, { name: NOTIFICATIONS_QUEUE }),
  ],
  controllers: [RemediationsController, FixAttemptsController],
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
    FixPrService,
    {
      provide: FIX_PR_SANDBOX,
      inject: [REMEDIATION_CONFIG],
      useFactory: (config: RemediationConfig) => {
        const fixPr = config.fixPr ?? loadFixPrConfig(() => undefined);
        return new DockerSandboxRunner({
          dockerBin: fixPr.sandbox.dockerBin,
          limits: { memory: fixPr.sandbox.memory, cpus: fixPr.sandbox.cpus, pidsLimit: fixPr.sandbox.pidsLimit },
          maxOutputChars: fixPr.outputMaxChars,
        });
      },
    },
    { provide: FIX_PR_REPO_SOURCE, useFactory: () => new GitRepoSource() },
  ],
  exports: [RemediationsService],
})
export class RemediationsModule {}
