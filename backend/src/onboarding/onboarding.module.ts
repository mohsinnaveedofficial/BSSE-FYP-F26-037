import { BullModule } from '@nestjs/bullmq';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GithubModule } from '../github/github.module';
import { GithubInstallation } from '../github/entities/github-installation.entity';
import { Project } from '../projects/entities/project.entity';
import { ProjectsModule } from '../projects/projects.module';
import { ONBOARDING_QUEUE } from './onboarding.constants';
import { OnboardingController } from './onboarding.controller';
import { OnboardingService } from './onboarding.service';
import { OnboardingTimeoutProcessor } from './onboarding-timeout.processor';
import { OnboardingValidationService } from './onboarding-validation.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Project, GithubInstallation]),
    BullModule.registerQueue({ name: ONBOARDING_QUEUE }),
    forwardRef(() => GithubModule),
    forwardRef(() => ProjectsModule),
  ],
  controllers: [OnboardingController],
  providers: [
    OnboardingService,
    OnboardingValidationService,
    OnboardingTimeoutProcessor,
  ],
  exports: [OnboardingValidationService],
})
export class OnboardingModule {}
