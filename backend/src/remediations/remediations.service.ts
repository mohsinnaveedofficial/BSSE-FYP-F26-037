import { InjectQueue } from '@nestjs/bullmq';
import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { FixPrService } from './fix-pr/fix-pr.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { randomUUID } from 'crypto';
import { In, IsNull, LessThanOrEqual, Repository } from 'typeorm';
import { AuditActorType } from './enums/remediation.enums';
import { AuditService, AuditActor, SYSTEM_ACTOR } from '../audit/audit.service';
import { Incident } from '../incidents/entities/incident.entity';
import { IncidentState } from '../incidents/enums/incident-state.enum';
import { isUniqueViolation } from '../github/utils/unique-violation';
import { Role } from '../users/enums/role.enum';
import { User } from '../users/entities/user.entity';
import { ProjectsService } from '../projects/projects.service';
import { CreateRemediationDto } from './dto/create-remediation.dto';
import { DecideRemediationDto } from './dto/decide-remediation.dto';
import { ListRemediationsQueryDto } from './dto/list-remediations-query.dto';
import { RemediationContextService } from './remediation-context.service';
import { RemediationNotifier } from './remediation-notifier.service';
import { Remediation } from './entities/remediation.entity';
import {
  OPEN_REMEDIATION_STATUSES,
  RemediationStatus,
  RemediationType,
  SYSTEM_RECOMMENDER,
} from './enums/remediation.enums';
import {
  REMEDIATION_CONFIG,
  REMEDIATION_EXPIRE_SWEEP_EVERY_MS,
  REMEDIATION_JOB_EXECUTE,
  REMEDIATION_JOB_EXPIRE_SWEEP,
  REMEDIATION_QUEUE,
} from './remediations.constants';
import type { RemediationConfig } from './remediation-config';
import { recommendRemediation } from './rules/recommendation';
import { UNCERTAIN_WARNING } from './rules/recommendation';
import { evaluateRollbackSafety } from './rules/rollback-safety';
import type { RemediationReason, SafetyBlock } from './rules/types';
import { Release } from '../github/entities/release.entity';

const CLOSED_INCIDENT_STATES = [IncidentState.RESOLVED, IncidentState.DISMISSED];
/** Column values accepted by an UPDATE on Remediation. */
type RemediationPatch = Parameters<Repository<Remediation>['update']>[1];
/** A rollback approved this long ago but never started is re-queued by the sweep. */
const STALE_APPROVAL_MS = 5 * 60 * 1000;

export interface RecommendationOutcome {
  status: 'CREATED' | 'EXISTING' | 'SKIPPED';
  remediationId?: string;
  reason?: string;
}

/**
 * Remediation lifecycle: rule-based recommendations, requests, approval and
 * rejection, and expiry. Execution of approved rollbacks is in
 * RollbackExecutorService.
 *
 * Every status change is a conditional UPDATE (`WHERE status = <expected>`),
 * so two approvals racing each other cannot both succeed.
 */
@Injectable()
export class RemediationsService implements OnModuleInit {
  private readonly logger = new Logger(RemediationsService.name);

  constructor(
    @InjectRepository(Remediation)
    private readonly remediations: Repository<Remediation>,
    @InjectRepository(Incident)
    private readonly incidents: Repository<Incident>,
    @InjectQueue(REMEDIATION_QUEUE)
    private readonly queue: Queue,
    private readonly projects: ProjectsService,
    private readonly context: RemediationContextService,
    private readonly audit: AuditService,
    private readonly notifier: RemediationNotifier,
    @Inject(REMEDIATION_CONFIG)
    private readonly config: RemediationConfig,
    /** Optional so older fixtures that build the service by hand still work. Absent means fix PRs are refused. */
    @Optional()
    private readonly fixPr?: FixPrService,
  ) { }

  async onModuleInit(): Promise<void> {
    try {
      const queue = this.queue as unknown as {
        upsertJobScheduler?: (
          id: string,
          repeat: { every: number },
          template: { name: string; data: unknown; opts: unknown },
        ) => Promise<unknown>;
      };
      if (typeof queue.upsertJobScheduler === 'function') {
        await queue.upsertJobScheduler(
          REMEDIATION_JOB_EXPIRE_SWEEP,
          { every: REMEDIATION_EXPIRE_SWEEP_EVERY_MS },
          {
            name: REMEDIATION_JOB_EXPIRE_SWEEP,
            data: {},
            opts: { removeOnComplete: true, removeOnFail: true },
          },
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Could not schedule the remediation expiry sweep: ${msg}`);
    }
  }

  /**
   * Rule-based recommendation for an incident that reached SUSPECT_FOUND (or
   * NOTIFIED). The result is stored as a PENDING remediation for approval.
   * Repeating the call for the same incident and target returns the stored row.
   */
  async recommendForIncident(incidentId: string, now: Date = new Date()): Promise<RecommendationOutcome> {
    const incident = await this.incidents.findOne({
      where: { id: incidentId },
      relations: { project: true, release: true },
    });
    if (!incident || !incident.project || !incident.release) {
      return { status: 'SKIPPED', reason: 'Incident, project or release not found' };
    }
    if (incident.state !== IncidentState.SUSPECT_FOUND && incident.state !== IncidentState.NOTIFIED) {
      return { status: 'SKIPPED', reason: `Incident is ${incident.state}` };
    }

    const { ctx, rollbackTo } = await this.context.buildRollbackContext({
      incident,
      release: incident.release,
      project: incident.project,
      now,
    });
    const topSuspect = incident.suspects?.[0]
      ? { sha: incident.suspects[0].sha, score: incident.suspects[0].score }
      : null;
    const rec = recommendRemediation({
      causeHints: incident.evidence?.causeHints ?? null,
      topSuspect,
      minSuspectScore: this.config.rollbackMinSuspectScore,
      safety: ctx,
      fixPrAvailable: this.fixPr ? this.fixPr.availabilityReason(incident, incident.project) === null : false,
      now,
    });

    const rollbackToId = rollbackTo?.id ?? null;
    const row = this.remediations.create({
      incidentId: incident.id,
      projectId: incident.projectId,
      type: rec.type,
      status: RemediationStatus.PENDING,
      targetReleaseId: incident.releaseId,
      rollbackToReleaseId: rollbackToId,
      recommendedBy: SYSTEM_RECOMMENDER,
      requestedByMember: false,
      confidence: rec.confidence,
      confidenceUncalibrated: true,
      reasons: rec.reasons,
      safetyBlocks: rec.safetyBlocks,
      idempotencyKey: `system:${incident.id}:${rec.type}:${rollbackToId ?? 'none'}`,
      expiresAt: this.expiry(now),
    });

    const { row: saved, created } = await this.insertOnce(row);
    if (!created) {
      return { status: 'EXISTING', remediationId: saved.id };
    }
    await this.audit.record({
      projectId: incident.projectId,
      actor: SYSTEM_ACTOR,
      action: 'remediation.recommended',
      entityType: 'remediation',
      entityId: saved.id,
      after: {
        incidentId: incident.id,
        type: saved.type,
        status: saved.status,
        confidence: saved.confidence,
        rollbackToReleaseId: rollbackToId,
        safetyBlocks: rec.safetyBlocks.map((b) => b.code),
      },
    });
    await this.notifier.approvalNeeded(saved.id);
    return { status: 'CREATED', remediationId: saved.id };
  }

  /**
   * A member or admin asks for a rollback or a notify action. Rollbacks that
   * already fail a safety rule are stored as REFUSED with the reasons, so the
   * request is on the record but cannot be approved.
   */
  async requestForIncident(params: {
    incidentId: string;
    user: User;
    dto: CreateRemediationDto;
    ip: string | null;
    idempotencyKey?: string | null;
    now?: Date;
  }): Promise<Remediation> {
    const { incidentId, user, dto, ip } = params;
    const now = params.now ?? new Date();

    const incident = await this.incidents.findOne({
      where: { id: incidentId },
      relations: { project: true, release: true },
    });
    if (!incident || !incident.project) {
      throw new NotFoundException('Incident not found');
    }
    await this.projects.findOne(incident.projectId, user.id);

    if (CLOSED_INCIDENT_STATES.includes(incident.state)) {
      throw new ConflictException(`Incident is ${incident.state}; no new remediation can be requested`);
    }
    if (dto.type === RemediationType.PROPOSE_PR) {
      const reason =
        this.fixPr?.availabilityReason(incident, incident.project) ??
        'Fix PRs are not available in this deployment.';
      if (reason) {
        throw new UnprocessableEntityException(reason);
      }
    }

    const key = `request:${incident.id}:${dto.type}:${params.idempotencyKey ?? randomUUID()}`;
    if (params.idempotencyKey) {
      const existing = await this.remediations.findOne({ where: { idempotencyKey: key } });
      if (existing) return existing;
    }

    const open = await this.remediations.findOne({
      where: { incidentId: incident.id, type: dto.type, status: In([...OPEN_REMEDIATION_STATUSES]) },
    });
    if (open) {
      throw new ConflictException({
        message: `An open ${dto.type} remediation already exists for this incident`,
        remediationId: open.id,
      });
    }

    const requestedByMember = user.role === Role.TEAM_MEMBER;
    const reasons: RemediationReason[] = [
      {
        rule: 'REQUEST',
        outcome: 'INFO',
        detail: `Requested by ${requestedByMember ? 'a member' : 'an admin'}${dto.comment ? `: ${dto.comment}` : ''}`,
      },
    ];
    let status = RemediationStatus.PENDING;
    let safetyBlocks: SafetyBlock[] = [];
    let rollbackToId: string | null = null;

    if (dto.type === RemediationType.ROLLBACK) {
      if (!incident.release) {
        safetyBlocks = [
          {
            code: 'TARGET_RELEASE_MISSING',
            message: 'The suspect release no longer exists.',
            at: now.toISOString(),
          },
        ];
      } else {
        const bundle = await this.context.buildRollbackContext({
          incident,
          release: incident.release,
          project: incident.project,
          now,
        });
        safetyBlocks = evaluateRollbackSafety(bundle.ctx, now);
        rollbackToId = bundle.rollbackTo?.id ?? null;
        if (bundle.ctx.causeVerdict === 'UNCERTAIN') {
          reasons.push({ rule: 'WARNING_UNCERTAIN', outcome: 'INFO', detail: UNCERTAIN_WARNING });
        }
      }
      if (safetyBlocks.length > 0) {
        status = RemediationStatus.REFUSED;
      }
    }

    const row = this.remediations.create({
      incidentId: incident.id,
      projectId: incident.projectId,
      type: dto.type,
      status,
      targetReleaseId: incident.releaseId,
      rollbackToReleaseId: rollbackToId,
      recommendedBy: user.id,
      requestedByMember,
      confidence: null,
      confidenceUncalibrated: true,
      reasons,
      safetyBlocks,
      idempotencyKey: key,
      expiresAt: this.expiry(now),
      failureReason: status === RemediationStatus.REFUSED ? `Refused at request: ${safetyBlocks.map((b) => b.code).join(', ')}` : null,
      executionFinishedAt: status === RemediationStatus.REFUSED ? now : null,
    });
    const { row: saved, created } = await this.insertOnce(row);
    if (!created) {
      throw new ConflictException('An identical request is already being processed');
    }

    const actor: AuditActor = { type: AuditActorType.USER, id: user.id, ip };
    await this.auditEntry(saved, actor, 'remediation.requested', null, {
      type: saved.type,
      status: saved.status,
      requestedByMember,
    });
    if (saved.status === RemediationStatus.REFUSED) {
      await this.auditEntry(saved, SYSTEM_ACTOR, 'remediation.refused', { status: RemediationStatus.PENDING }, {
        status: RemediationStatus.REFUSED,
        safetyBlocks: safetyBlocks.map((b) => b.code),
      });
      await this.notifier.result(saved.id);
    } else {
      await this.notifier.approvalNeeded(saved.id);
    }
    return saved;
  }

  /** Remediations for projects the user can access, newest first. */
  async listForUser(userId: string, query: ListRemediationsQueryDto) {
    const page = query.page ?? 1;
    const perPage = query.perPage ?? 30;
    const projectIds = await this.projects.getAccessibleProjectIds(userId);
    if (projectIds.length === 0) {
      return { items: [], total: 0, page, perPage };
    }
    const qb = this.remediations
      .createQueryBuilder('r')
      .innerJoinAndSelect('r.project', 'p')
      .leftJoinAndSelect('r.incident', 'i')
      .where('r.projectId IN (:...projectIds)', { projectIds })
      .orderBy('r.createdAt', 'DESC')
      .skip((page - 1) * perPage)
      .take(perPage);
    if (query.status) {
      qb.andWhere('r.status = :status', { status: query.status });
    }
    const [items, total] = await qb.getManyAndCount();
    return { items, total, page, perPage };
  }

  async listForIncident(incidentId: string, userId: string): Promise<Remediation[]> {
    const incident = await this.incidents.findOne({ where: { id: incidentId } });
    if (!incident) {
      throw new NotFoundException('Incident not found');
    }
    await this.projects.findOne(incident.projectId, userId);
    return this.remediations.find({
      where: { incidentId },
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Approves a PENDING remediation. Safety rules are checked again here, using
   * current state. A rollback that is no longer safe is REFUSED and the caller
   * gets a 409 with the reasons.
   */
  async approve(
    id: string,
    user: User,
    dto: DecideRemediationDto,
    ip: string | null,
    now: Date = new Date(),
  ): Promise<Remediation> {
    const rem = await this.loadAccessible(id, user.id);
    if (rem.status !== RemediationStatus.PENDING) {
      throw new ConflictException(`Remediation is ${rem.status}; only PENDING remediations can be approved`);
    }
    if (rem.expiresAt.getTime() <= now.getTime()) {
      await this.expireOne(rem, now);
      throw new ConflictException('Remediation expired before it was approved');
    }

    if (rem.type === RemediationType.PROPOSE_PR) {
      // Approval starts the fix attempt. Only admins reach this method (see the controller).
      if (!this.fixPr) {
        throw new ConflictException('Fix PRs are not available in this deployment.');
      }
      const prActor: AuditActor = { type: AuditActorType.USER, id: user.id, ip };
      const prDecision = {
        decidedBy: user.id,
        decidedAt: now,
        decisionComment: dto.comment ?? null,
      };
      await this.fixPr.startForApproval({
        remediation: rem,
        incident: rem.incident,
        project: rem.project,
        actor: prActor,
        now,
        moveToApproved: () =>
          this.move(rem, RemediationStatus.PENDING, { ...prDecision, status: RemediationStatus.APPROVED }),
      });
      await this.auditEntry(rem, prActor, 'remediation.approved', { status: RemediationStatus.PENDING }, { status: RemediationStatus.APPROVED });
      return this.reload(rem.id);
    }

    const actor: AuditActor = { type: AuditActorType.USER, id: user.id, ip };
    const decision = {
      decidedBy: user.id,
      decidedAt: now,
      decisionComment: dto.comment ?? null,
    };

    if (rem.type === RemediationType.NOTIFY_ONLY) {
      const moved = await this.move(rem, RemediationStatus.PENDING, {
        ...decision,
        status: RemediationStatus.SUCCEEDED,
        executionStartedAt: now,
        executionFinishedAt: now,
      });
      if (!moved) throw this.raceConflict();
      await this.auditEntry(rem, actor, 'remediation.approved', { status: RemediationStatus.PENDING }, { status: RemediationStatus.SUCCEEDED });
      await this.auditEntry(rem, SYSTEM_ACTOR, 'remediation.succeeded', null, { type: RemediationType.NOTIFY_ONLY });
      await this.notifier.result(rem.id);
      return this.reload(rem.id);
    }

    // ROLLBACK: re-check every safety rule against current state.
    if (!rem.targetRelease) {
      await this.refuseAtApproval(
        rem,
        [{ code: 'TARGET_RELEASE_MISSING', message: 'The suspect release no longer exists.', at: now.toISOString() }],
        decision,
        actor,
      );
    }
    const bundle = await this.context.buildRollbackContext({
      incident: rem.incident,
      release: rem.targetRelease as Release,
      project: rem.project,
      remediationId: rem.id,
      now,
    });
    const blocks = evaluateRollbackSafety(bundle.ctx, now);
    if (blocks.length > 0) {
      await this.refuseAtApproval(rem, blocks, decision, actor);
    }

    const moved = await this.move(rem, RemediationStatus.PENDING, {
      ...decision,
      status: RemediationStatus.APPROVED,
      rollbackToReleaseId: bundle.rollbackTo?.id ?? rem.rollbackToReleaseId,
    });
    if (!moved) throw this.raceConflict();
    await this.auditEntry(rem, actor, 'remediation.approved', { status: RemediationStatus.PENDING }, { status: RemediationStatus.APPROVED });
    await this.enqueueExecute(rem.id);
    return this.reload(rem.id);
  }

  async reject(
    id: string,
    user: User,
    dto: DecideRemediationDto,
    ip: string | null,
    now: Date = new Date(),
  ): Promise<Remediation> {
    const rem = await this.loadAccessible(id, user.id);
    if (rem.status !== RemediationStatus.PENDING) {
      throw new ConflictException(`Remediation is ${rem.status}; only PENDING remediations can be rejected`);
    }
    if (rem.expiresAt.getTime() <= now.getTime()) {
      await this.expireOne(rem, now);
      throw new ConflictException('Remediation expired before it was rejected');
    }
    const moved = await this.move(rem, RemediationStatus.PENDING, {
      status: RemediationStatus.REJECTED,
      decidedBy: user.id,
      decidedAt: now,
      decisionComment: dto.comment ?? null,
    });
    if (!moved) throw this.raceConflict();
    await this.auditEntry(
      rem,
      { type: AuditActorType.USER, id: user.id, ip },
      'remediation.rejected',
      { status: RemediationStatus.PENDING },
      { status: RemediationStatus.REJECTED },
    );
    return this.reload(rem.id);
  }

  /**
   * Expires PENDING remediations past their deadline, and re-queues approved
   * rollbacks that never started (for example, when enqueueing failed).
   */
  async expireDue(now: Date = new Date()): Promise<{ expired: number; requeued: number }> {
    const due = await this.remediations.find({
      where: { status: RemediationStatus.PENDING, expiresAt: LessThanOrEqual(now) },
      take: 200,
    });
    let expired = 0;
    for (const rem of due) {
      if (await this.expireOne(rem, now)) expired += 1;
    }

    const staleBefore = new Date(now.getTime() - STALE_APPROVAL_MS);
    const stale = await this.remediations.find({
      where: {
        status: RemediationStatus.APPROVED,
        executionStartedAt: IsNull(),
        decidedAt: LessThanOrEqual(staleBefore),
      },
      take: 50,
    });
    for (const rem of stale) {
      await this.enqueueExecute(rem.id);
    }
    return { expired, requeued: stale.length };
  }

  /** Loads a remediation and checks the caller owns its project. Other teams get 404. */
  private async loadAccessible(id: string, userId: string): Promise<Remediation> {
    const rem = await this.remediations.findOne({
      where: { id },
      relations: { incident: true, project: true, targetRelease: true, rollbackToRelease: true },
    });
    if (!rem) {
      throw new NotFoundException('Remediation not found');
    }
    await this.projects.findOne(rem.projectId, userId);
    return rem;
  }

  private async refuseAtApproval(
    rem: Remediation,
    blocks: SafetyBlock[],
    decision: RemediationPatch,
    actor: AuditActor,
  ): Promise<never> {
    const codes = blocks.map((b) => b.code).join(', ');
    const moved = await this.move(rem, RemediationStatus.PENDING, {
      ...decision,
      status: RemediationStatus.REFUSED,
      safetyBlocks: blocks,
      failureReason: `Refused at approval: ${codes}`,
      executionFinishedAt: new Date(),
    });
    if (!moved) throw this.raceConflict();
    await this.auditEntry(rem, actor, 'remediation.refused', { status: RemediationStatus.PENDING }, {
      status: RemediationStatus.REFUSED,
      safetyBlocks: blocks.map((b) => b.code),
    });
    await this.notifier.result(rem.id);
    throw new ConflictException({
      message: 'Rollback refused by safety rules',
      code: 'SAFETY_REFUSED',
      remediationId: rem.id,
      safetyBlocks: blocks,
    });
  }

  private async expireOne(rem: Remediation, now: Date): Promise<boolean> {
    const moved = await this.move(rem, RemediationStatus.PENDING, { status: RemediationStatus.EXPIRED });
    if (moved) {
      await this.auditEntry(rem, SYSTEM_ACTOR, 'remediation.expired', { status: RemediationStatus.PENDING }, {
        status: RemediationStatus.EXPIRED,
        expiredAt: now.toISOString(),
      });
    }
    return moved;
  }

  private async enqueueExecute(remediationId: string): Promise<void> {
    await this.queue.add(
      REMEDIATION_JOB_EXECUTE,
      { remediationId },
      {
        jobId: `remediation:${remediationId}`,
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: false,
      },
    );
  }

  /**
   * Conditional status change. Returns false when the row is no longer in the
   * expected state, which means another request won the race.
   */
  private async move(
    rem: Remediation,
    from: RemediationStatus,
    patch: RemediationPatch,
  ): Promise<boolean> {
    const result = await this.remediations.update({ id: rem.id, status: from }, patch);
    return (result.affected ?? 0) > 0;
  }

  private raceConflict(): ConflictException {
    return new ConflictException('Remediation changed state while it was being decided. Reload and try again.');
  }

  private async insertOnce(row: Remediation): Promise<{ row: Remediation; created: boolean }> {
    try {
      return { row: await this.remediations.save(row), created: true };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const existing =
        (await this.remediations.findOne({ where: { idempotencyKey: row.idempotencyKey } })) ??
        (await this.remediations.findOne({
          where: { incidentId: row.incidentId, type: row.type, status: In([...OPEN_REMEDIATION_STATUSES]) },
        }));
      if (!existing) throw error;
      return { row: existing, created: false };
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

  private expiry(now: Date): Date {
    return new Date(now.getTime() + this.config.ttlMinutes * 60_000);
  }

  private async reload(id: string): Promise<Remediation> {
    const rem = await this.remediations.findOne({
      where: { id },
      relations: { incident: true, project: true, targetRelease: true, rollbackToRelease: true },
    });
    if (!rem) throw new NotFoundException('Remediation not found');
    return rem;
  }
}
