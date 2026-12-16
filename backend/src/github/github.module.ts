import { BullModule } from '@nestjs/bullmq';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IncidentsModule } from '../incidents/incidents.module';
import { Remediation } from '../remediations/entities/remediation.entity';
import { OnboardingModule } from '../onboarding/onboarding.module';
import { Project } from '../projects/entities/project.entity';
import { ProjectsController } from '../projects/projects.controller';
import { ProjectsModule } from '../projects/projects.module';
import { UsersModule } from '../users/users.module';
import { CommitIngestionService } from './commit-ingestion.service';
import { Commit } from './entities/commit.entity';
import { GithubInstallation } from './entities/github-installation.entity';
import { Release } from './entities/release.entity';
import { WebhookDelivery } from './entities/webhook-delivery.entity';
import { GithubAppService } from './github-app.service';
import { GITHUB_WEBHOOK_QUEUE } from './github.constants';
import { GithubService } from './github.service';
import { GithubController } from './github.controller';
import { GithubWebhookController } from './github-webhook.controller';
import { GithubWebhookProcessor } from './github-webhook.processor';
import { GithubWebhookService } from './github-webhook.service';
import { GithubWebhookSignatureService } from './github-webhook-signature.service';
import { InstallationIngestionService } from './installation-ingestion.service';
import { ReleaseIngestionService } from './release-ingestion.service';

@Module({
  imports: [
    UsersModule,
    ProjectsModule,
    forwardRef(() => IncidentsModule),
    forwardRef(() => OnboardingModule),
    TypeOrmModule.forFeature([
      WebhookDelivery,
      GithubInstallation,
      Commit,
      Release,
      Project,
      Remediation,
    ]),
    BullModule.registerQueue({ name: GITHUB_WEBHOOK_QUEUE }),
  ],
  controllers: [GithubWebhookController, GithubController, ProjectsController],
  providers: [
    GithubService,
    GithubAppService,
    GithubWebhookSignatureService,
    GithubWebhookService,
    GithubWebhookProcessor,
    CommitIngestionService,
    ReleaseIngestionService,
    InstallationIngestionService,
  ],
  exports: [
    GithubService,
    GithubAppService,
    CommitIngestionService,
    ReleaseIngestionService,
  ],
})
export class GithubModule { }
