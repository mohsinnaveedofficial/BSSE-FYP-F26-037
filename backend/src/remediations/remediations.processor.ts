import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import {
  LOCK_BUSY_RESCHEDULE_MS,
  REMEDIATION_JOB_FIX_PR,
  MAX_LOCK_BUSY_RESCHEDULES,
  REMEDIATION_JOB_EXECUTE,
  REMEDIATION_JOB_EXPIRE_SWEEP,
  REMEDIATION_JOB_RECOMMEND,
  REMEDIATION_QUEUE,
} from './remediations.constants';
import { RemediationsService } from './remediations.service';
import { RollbackExecutorService } from './rollback-executor.service';
import { FixPrService } from './fix-pr/fix-pr.service';

interface RemediationJobData {
  incidentId?: string;
  remediationId?: string;
  fixAttemptId?: string;
  /** How many times this execute job was rescheduled because the project lock was busy. */
  lockWaits?: number;
}

@Processor(REMEDIATION_QUEUE)
export class RemediationsProcessor extends WorkerHost {
  private readonly logger = new Logger(RemediationsProcessor.name);

  constructor(
    private readonly remediations: RemediationsService,
    private readonly executor: RollbackExecutorService,
    @InjectQueue(REMEDIATION_QUEUE)
    private readonly queue: Queue,
    private readonly fixPr: FixPrService,
  ) {
    super();
  }

  async process(job: Job<RemediationJobData>): Promise<void> {
    switch (job.name) {
      case REMEDIATION_JOB_RECOMMEND: {
        if (!job.data.incidentId) return;
        const outcome = await this.remediations.recommendForIncident(job.data.incidentId);
        this.logger.log(`Recommendation for incident ${job.data.incidentId}: ${outcome.status}`);
        return;
      }
      case REMEDIATION_JOB_EXECUTE: {
        if (!job.data.remediationId) return;
        const outcome = await this.executor.execute(job.data.remediationId);
        this.logger.log(`Execution of remediation ${job.data.remediationId}: ${outcome}`);
        if (outcome === 'LOCK_BUSY') {
          await this.rescheduleLockBusy(job.data.remediationId, job.data.lockWaits ?? 0);
        }
        return;
      }
      case REMEDIATION_JOB_FIX_PR: {
        if (!job.data.fixAttemptId) return;
        await this.fixPr.run(job.data.fixAttemptId);
        return;
      }
      case REMEDIATION_JOB_EXPIRE_SWEEP: {
        const expiredFixAttempts = await this.fixPr.expireStale();
        if (expiredFixAttempts > 0) {
          this.logger.log(`Fix attempts expired: ${expiredFixAttempts}`);
        }
        const result = await this.remediations.expireDue();
        if (result.expired || result.requeued) {
          this.logger.log(`Remediation sweep: ${result.expired} expired, ${result.requeued} re-queued`);
        }
        return;
      }
      default:
        this.logger.warn(`Unknown remediation job name: ${job.name}`);
    }
  }

  /**
   * Another rollback holds the project lock. The rollback stays APPROVED and a
   * delayed job tries again. The wait is bounded, and the lock expires on its own.
   */
  private async rescheduleLockBusy(remediationId: string, lockWaits: number): Promise<void> {
    if (lockWaits >= MAX_LOCK_BUSY_RESCHEDULES) {
      this.logger.warn(`Remediation ${remediationId} gave up waiting for the project lock`);
      return;
    }
    await this.queue.add(
      REMEDIATION_JOB_EXECUTE,
      { remediationId, lockWaits: lockWaits + 1 },
      {
        delay: LOCK_BUSY_RESCHEDULE_MS,
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: false,
      },
    );
  }
}
