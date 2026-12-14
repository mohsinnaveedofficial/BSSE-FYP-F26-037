import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { INCIDENT_EXPLANATION_QUEUE, INCIDENT_JOB_EXPLAIN } from '../incidents.constants';
import { IncidentExplanationService } from './incident-explanation.service';

@Processor(INCIDENT_EXPLANATION_QUEUE)
export class IncidentExplanationProcessor extends WorkerHost {
  private readonly logger = new Logger(IncidentExplanationProcessor.name);

  constructor(private readonly explanations: IncidentExplanationService) {
    super();
  }

  async process(job: Job<{ incidentId?: string }>): Promise<void> {
    if (job.name !== INCIDENT_JOB_EXPLAIN || !job.data.incidentId) {
      this.logger.warn(`Ignoring job ${job.id} (${job.name}): no incident id`);
      return;
    }
    const outcome = await this.explanations.explainIncident(job.data.incidentId);
    this.logger.log(`Explanation for incident ${job.data.incidentId}: ${outcome.status}`);
  }
}
