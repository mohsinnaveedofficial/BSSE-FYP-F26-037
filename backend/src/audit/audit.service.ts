import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectsService } from '../projects/projects.service';
import { AuditActorType } from '../remediations/enums/remediation.enums';
import { AuditLog } from './entities/audit-log.entity';

export interface AuditActor {
  type: AuditActorType;
  /** User id. Omit for system actions. */
  id?: string | null;
  ip?: string | null;
}

export interface AuditEntry {
  projectId: string | null;
  actor: AuditActor;
  action: string;
  entityType: string;
  entityId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

export const SYSTEM_ACTOR: AuditActor = { type: AuditActorType.SYSTEM };

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditRepository: Repository<AuditLog>,
    private readonly projectsService: ProjectsService,
  ) { }

  /** Newest first. The caller must own the project, otherwise the project lookup returns 404. */
  async listForProject(
    projectId: string,
    userId: string,
    page = 1,
    perPage = 30,
  ): Promise<{
    items: AuditLog[];
    total: number;
    page: number;
    perPage: number;
  }> {
    await this.projectsService.findOne(projectId, userId);
    const [items, total] = await this.auditRepository.findAndCount({
      where: { projectId },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * perPage,
      take: perPage,
    });
    return { items, total, page, perPage };
  }

  async record(entry: AuditEntry): Promise<AuditLog> {
    const row = this.auditRepository.create({
      projectId: entry.projectId,
      actorType: entry.actor.type,
      actorId: entry.actor.type === AuditActorType.USER ? (entry.actor.id ?? null) : null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      before: entry.before ?? null,
      after: entry.after ?? null,
      ip: entry.actor.ip ?? null,
    });
    return this.auditRepository.save(row);
  }
}
