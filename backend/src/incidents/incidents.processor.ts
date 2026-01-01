import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import {
  DEFAULT_INITIAL_WINDOW_MINUTES,
  INCIDENT_DETECTION_QUEUE,
  INCIDENT_JOB_MONITOR_SWEEP,
} from './incidents.constants';
import { IncidentsService } from './incidents.service';

@Processor(INCIDENT_DETECTION_QUEUE)
export class IncidentsProcessor extends WorkerHost {
  private readonly logger = new Logger(IncidentsProcessor.name);

  constructor(private readonly incidentsService: IncidentsService) {
    super();
  }

  async process(
    job: Job<{ releaseId?: string; windowMinutes?: number }>,
  ): Promise<void> {
    if (job.name === INCIDENT_JOB_MONITOR_SWEEP) {
      const result = await this.incidentsService.runMonitorSweep();
      this.logger.log(
        `Monitor sweep: ${result.checked} project(s) checked, ${result.incidents} incident(s), ${result.errors} error(s)`,
      );
      return;
    }

    const releaseId = job.data.releaseId;
    if (!releaseId) {
      this.logger.warn(`Job ${job.id} (${job.name}) has no releaseId; skipping`);
      return;
    }
    const windowMinutes =
      job.data.windowMinutes ?? DEFAULT_INITIAL_WINDOW_MINUTES;
    this.logger.log(
      `Processing incident detection job ${job.id} for release ${releaseId} (window ${windowMinutes}m)`,
    );

    try {
      await this.incidentsService.runDetectionCheck(releaseId, windowMinutes);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Job ${job.id} failed for release ${releaseId}: ${msg}`,
      );
      throw error;
    }
  }
}
