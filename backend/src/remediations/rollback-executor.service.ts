import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RemediationStatus, RemediationType } from './enums/remediation.enums';
import { AuditService, AuditActor, SYSTEM_ACTOR } from '../audit/audit.service';
import { Release } from '../github/entities/release.entity';
import { ReleaseKind } from '../github/enums/release-kind.enum';
import { Incident } from '../incidents/entities/incident.entity';
import { IncidentState } from '../incidents/enums/incident-state.enum';
import { IncidentsService } from '../incidents/incidents.service';
import { DeploymentTargetResolver } from './deployment-targets/deployment-target-resolver.service';
import type { RollbackDispatch } from './deployment-targets/deployment-target';
import { RemediationContextService } from './remediation-context.service';
import { RemediationNotifier } from './remediation-notifier.service';
import type { RemediationConfig } from './remediation-config';
import { Remediation } from './entities/remediation.entity';
import { REMEDIATION_CONFIG, LOCAL_DEPLOYMENT_ID_PREFIX } from './remediations.constants';

type RemediationPatch = Parameters<Repository<Remediation>['update']>[1];
import { RolloutLockService } from './rollout-lock.service';
import { RollbackVerifierService, HealthResult, RecoveryResult } from './rollback-verifier.service';
import { evaluateRollbackSafety } from './rules/rollback-safety';
import type { SafetyBlock } from './rules/types';

export type ExecutionOutcome = 'SUCCEEDED' | 'FAILED' | 'REFUSED' | 'SKIPPED' | 'LOCK_BUSY';

const CLOSED_INCIDENT_STATES = [IncidentState.RESOLVED, IncidentState.DISMISSED];
const SYSTEM_TIMELINE_ACTOR = 'system:remediation';

type DeployWait =
  | { kind: 'ok'; release: Release }
  | { kind: 'failed'; release: Release }
  | { kind: 'timeout' };

/**
 * Runs one approved rollback. The job is safe to retry because the APPROVED ->
 * EXECUTING claim is conditional and runs under the project lock. A failed
 * rollback is never retried. It ends as FAILED and the incident stays open.
 *
 * Order of work:
 *   1. take the per-project lock (busy -> LOCK_BUSY, and the processor reschedules)
 *   2. claim APPROVED -> EXECUTING
 *   3. re-check every safety rule against current state (refuse -> REFUSED)
 *   4. dispatch through the deploy target
 *   5. wait for the ROLLBACK release (GitHub) or record it (local compose)
 *   6. health check with retries, then recovery against the pre-incident baseline
 *   7. success: SUCCEEDED, incident RESOLVED. Failure: FAILED, incident open.
 */
@Injectable()
export class RollbackExecutorService {
  private readonly logger = new Logger(RollbackExecutorService.name);

  constructor(
    @InjectRepository(Remediation)
    private readonly remediations: Repository<Remediation>,
    @InjectRepository(Release)
    private readonly releases: Repository<Release>,
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    private readonly incidentsService: IncidentsService,
    private readonly context: RemediationContextService,
    private readonly targets: DeploymentTargetResolver,
    private readonly locks: RolloutLockService,
    private readonly verifier: RollbackVerifierService,
    private readonly audit: AuditService,
    private readonly notifier: RemediationNotifier,
    @Inject(REMEDIATION_CONFIG)
    private readonly config: RemediationConfig,
  ) { }

  async execute(remediationId: string, now: Date = new Date()): Promise<ExecutionOutcome> {
    const rem = await this.remediations.findOne({
      where: { id: remediationId },
      relations: { incident: true, project: true, targetRelease: true, rollbackToRelease: true },
    });
    if (!rem || rem.type !== RemediationType.ROLLBACK || rem.status !== RemediationStatus.APPROVED) {
      return 'SKIPPED';
    }

    const lock = await this.locks.acquire(rem.projectId, rem.id, now);
    if (!lock) {
      return 'LOCK_BUSY';
    }
    try {
      const claimed = await this.remediations.update(
        { id: rem.id, status: RemediationStatus.APPROVED },
        { status: RemediationStatus.EXECUTING, executionStartedAt: now },
      );
      if ((claimed.affected ?? 0) === 0) {
        return 'SKIPPED';
      }
      await this.auditEntry(rem, SYSTEM_ACTOR, 'remediation.execution_started', {
        status: RemediationStatus.APPROVED,
      }, { status: RemediationStatus.EXECUTING });
      try {
        return await this.run(rem, now);
      } catch (error) {
        // Anything unexpected after the claim must not leave the row EXECUTING.
        return this.fail(rem, `Unexpected error: ${errorMessage(error)}`, now);
      }
    } finally {
      await lock.release().catch((error: unknown) => {
        const msg = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Could not release rollout lock for project ${rem.projectId}: ${msg}`);
      });
    }
  }

  private async run(rem: Remediation, now: Date): Promise<ExecutionOutcome> {
    if (!rem.targetRelease || !rem.incident || !rem.project) {
      return this.refuse(rem, [
        { code: 'TARGET_RELEASE_MISSING', message: 'The suspect release no longer exists.', at: now.toISOString() },
      ]);
    }

    // Step 3: safety rules, re-checked now. Nothing approved earlier is trusted.
    const bundle = await this.context.buildRollbackContext({
      incident: rem.incident,
      release: rem.targetRelease,
      project: rem.project,
      remediationId: rem.id,
      now,
    });
    const blocks = evaluateRollbackSafety(bundle.ctx, now);
    const rollbackTo = bundle.rollbackTo;
    const target = this.targets.resolve(rem.project);
    if (blocks.length > 0 || !rollbackTo || !target) {
      return this.refuse(rem, blocks);
    }

    // Step 4: dispatch.
    let dispatch: RollbackDispatch;
    try {
      dispatch = await target.rollback({
        project: rem.project,
        badRelease: rem.targetRelease,
        rollbackTo,
        remediationId: rem.id,
      });
    } catch (error) {
      return this.fail(rem, `Deploy dispatch failed: ${errorMessage(error)}`, now);
    }

    // Step 5: the ROLLBACK release.
    let rollbackRelease: Release;
    if (dispatch.mode === 'SYNC') {
      rollbackRelease = await this.releases.save(
        this.releases.create({
          projectId: rem.projectId,
          githubDeploymentId: `${LOCAL_DEPLOYMENT_ID_PREFIX}${now.getTime()}`,
          githubStatusId: null,
          environment: rollbackTo.environment,
          sha: rollbackTo.sha,
          ref: null,
          status: 'success',
          statusOccurredAt: now,
          previousReleaseId: rem.targetRelease.id,
          hasMigration: false,
          description: `Rollback for remediation ${rem.id}`,
          kind: ReleaseKind.ROLLBACK,
          remediationId: rem.id,
        }),
      );
    } else {
      const waited = await this.waitForRollbackRelease(rem.id);
      if (waited.kind === 'timeout') {
        return this.fail(
          rem,
          `No successful rollback deployment arrived within ${this.config.rollbackDeployTimeoutMinutes} minutes`,
          now,
        );
      }
      if (waited.kind === 'failed') {
        return this.fail(rem, `The rollback deployment reported status ${waited.release.status}`, now);
      }
      rollbackRelease = waited.release;
    }

    // Step 6: health, then recovery. Recovery is measured after a full window
    // of post-rollback traffic, so the window does not include pre-rollback data.
    const health: HealthResult = await this.verifier.checkHealth(rem.project.healthUrl as string);
    if (!health.ok) {
      return this.fail(
        rem,
        `Health check failed after ${health.attempts} attempt(s): ${health.error ?? `HTTP ${health.lastStatus}`}`,
        now,
        { health },
      );
    }
    await this.sleep(this.config.recovery.windowMinutes * 60_000);
    let recovery: RecoveryResult;
    try {
      recovery = await this.verifier.checkRecovery({
        project: rem.project,
        incident: rem.incident,
        now: new Date(),
      });
    } catch (error) {
      return this.fail(rem, `Recovery check could not run: ${errorMessage(error)}`, now, { health });
    }
    if (!recovery.recovered) {
      return this.fail(rem, `Recovery not confirmed: ${recovery.reasons.join('; ')}`, now, { health, recovery });
    }

    // Step 7: success.
    const verification = { health, recovery, rollbackReleaseId: rollbackRelease.id };
    await this.remediations.update(
      { id: rem.id, status: RemediationStatus.EXECUTING },
      {
        status: RemediationStatus.SUCCEEDED,
        executionFinishedAt: new Date(),
        verification,
      },
    );
    await this.auditEntry(rem, SYSTEM_ACTOR, 'remediation.succeeded', { status: RemediationStatus.EXECUTING }, {
      status: RemediationStatus.SUCCEEDED,
      rollbackReleaseId: rollbackRelease.id,
    });
    await this.resolveIncident(rem.incidentId, rollbackTo.sha);
    await this.notifier.result(rem.id);
    return 'SUCCEEDED';
  }

  private async resolveIncident(incidentId: string, sha: string): Promise<void> {
    try {
      const incident = await this.incidents.findOne({ where: { id: incidentId } });
      if (!incident) return;
      if (CLOSED_INCIDENT_STATES.includes(incident.state)) {
        await this.incidentsService.addTimelineNote(
          incidentId,
          'Rollback verified, but the incident was already closed',
          SYSTEM_TIMELINE_ACTOR,
        );
        return;
      }
      await this.incidentsService.transitionState(
        incident,
        IncidentState.RESOLVED,
        `Auto-resolved: rollback to ${sha.slice(0, 7)} passed health and recovery checks`,
        SYSTEM_TIMELINE_ACTOR,
      );
    } catch (error) {
      // The rollback itself succeeded. Surface the mismatch instead of hiding it.
      this.logger.error(`Incident ${incidentId} could not be resolved after rollback: ${errorMessage(error)}`);
    }
  }

  /** Polls for the ROLLBACK release that the GitHub webhook records. */
  private async waitForRollbackRelease(remediationId: string): Promise<DeployWait> {
    const pollMs = this.config.rollbackDeployPollMs;
    const polls = Math.max(1, Math.ceil((this.config.rollbackDeployTimeoutMinutes * 60_000) / pollMs));
    for (let i = 0; i < polls; i++) {
      const release = await this.releases.findOne({
        where: { remediationId, kind: ReleaseKind.ROLLBACK },
        order: { statusOccurredAt: 'DESC' },
      });
      if (release?.status === 'success') {
        return { kind: 'ok', release };
      }
      if (release && (release.status === 'failure' || release.status === 'error')) {
        return { kind: 'failed', release };
      }
      if (i < polls - 1) {
        await this.sleep(pollMs);
      }
    }
    return { kind: 'timeout' };
  }

  private async refuse(rem: Remediation, blocks: SafetyBlock[]): Promise<ExecutionOutcome> {
    const codes = blocks.map((b) => b.code).join(', ') || 'unknown';
    await this.remediations.update(
      { id: rem.id, status: RemediationStatus.EXECUTING },
      {
        status: RemediationStatus.REFUSED,
        safetyBlocks: blocks,
        failureReason: `Refused at execution: ${codes}`,
        executionFinishedAt: new Date(),
      },
    );
    await this.auditEntry(rem, SYSTEM_ACTOR, 'remediation.refused', { status: RemediationStatus.EXECUTING }, {
      status: RemediationStatus.REFUSED,
      safetyBlocks: blocks.map((b) => b.code),
    });
    await this.addNote(rem.incidentId, `Rollback refused before execution: ${codes}. The incident stays open.`);
    await this.notifier.result(rem.id);
    return 'REFUSED';
  }

  /** Ends the attempt as FAILED. The incident stays open and nothing is retried. */
  private async fail(
    rem: Remediation,
    reason: string,
    now: Date,
    verification?: Record<string, unknown>,
  ): Promise<ExecutionOutcome> {
    const patch: RemediationPatch = {
      status: RemediationStatus.FAILED,
      failureReason: reason,
      executionFinishedAt: new Date(),
      // jsonb column: TypeORM's deep-partial type does not model Record values.
      verification: (verification ?? null) as unknown as RemediationPatch['verification'],
    };
    await this.remediations.update({ id: rem.id, status: RemediationStatus.EXECUTING }, patch);
    await this.auditEntry(rem, SYSTEM_ACTOR, 'remediation.failed', { status: RemediationStatus.EXECUTING }, {
      status: RemediationStatus.FAILED,
      reason,
      startedAt: now.toISOString(),
    });
    await this.addNote(rem.incidentId, `Rollback failed: ${reason}. The incident stays open.`);
    await this.notifier.result(rem.id);
    return 'FAILED';
  }

  private async addNote(incidentId: string, reason: string): Promise<void> {
    try {
      await this.incidentsService.addTimelineNote(incidentId, reason, SYSTEM_TIMELINE_ACTOR);
    } catch (error) {
      this.logger.warn(`Could not add timeline note to incident ${incidentId}: ${errorMessage(error)}`);
    }
  }

  private async auditEntry(
    rem: Remediation,
    actor: AuditActor,
    action: string,
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
  ): Promise<void> {
    await this.audit.record({
      projectId: rem.projectId,
      actor,
      action,
      entityType: 'remediation',
      entityId: rem.id,
      before,
      after,
    });
  }

  /** Overridden in tests so waits do not run in real time. */
  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
