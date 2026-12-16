import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { ONBOARDING_QUEUE } from './onboarding.constants';
import { OnboardingValidationService } from './onboarding-validation.service';

@Processor(ONBOARDING_QUEUE)
export class OnboardingTimeoutProcessor extends WorkerHost {
  constructor(private readonly validationService: OnboardingValidationService) {
    super();
  }

  async process(job: Job<{ projectId: string; startedAt: string }>): Promise<void> {
    await this.validationService.expireIfNoRun(job.data.projectId, job.data.startedAt);
  }
}
