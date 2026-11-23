import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { INCIDENT_DETECTION_QUEUE } from './incidents.constants';
import { IncidentsService } from './incidents.service';

@Processor(INCIDENT_DETECTION_QUEUE)
export class IncidentsProcessor extends WorkerHost {
  private readonly logger = new Logger(IncidentsProcessor.name);

  constructor(private readonly incidentsService: IncidentsService) {
    super();
  }

  async process(
    job: Job<{ releaseId: string; windowMinutes?: number }>,
  ): Promise<void> {
    this.logger.log(
      `Processing incident detection job ${job.id} for release ${job.data.releaseId} (window ${job.data.windowMinutes ?? 3}m)`,
    );

    try {
      await this.incidentsService.runDetectionCheck(
        job.data.releaseId,
        job.data.windowMinutes ?? 3,
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Job ${job.id} failed for release ${job.data.releaseId}: ${msg}`,
      );
      throw error;
    }
  }
}
