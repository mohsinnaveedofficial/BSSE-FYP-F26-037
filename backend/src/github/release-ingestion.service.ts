import { Inject, Injectable, Logger, Optional, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Not, Repository } from 'typeorm';
import { IncidentsService } from '../incidents/incidents.service';
import { Remediation } from '../remediations/entities/remediation.entity';
import { RemediationStatus, RemediationType } from '../remediations/enums/remediation.enums';
import { ReleaseKind } from './enums/release-kind.enum';
import { Project } from '../projects/entities/project.entity';
import { ProjectsService } from '../projects/projects.service';
import { Release } from './entities/release.entity';
import { CommitIngestionService } from './commit-ingestion.service';
import { GithubAppService } from './github-app.service';
import { filesIncludeMigration } from './utils/migration-files';
import { isUniqueViolation } from './utils/unique-violation';

type DeploymentPayload = {
  id?: number | string;
  sha?: string;
  ref?: string;
  environment?: string;
  description?: string | null;
  created_at?: string;
  updated_at?: string;
};

type DeploymentStatusPayload = {
  id?: number | string;
  state?: string;
  created_at?: string;
  updated_at?: string;
  environment?: string;
  description?: string | null;
};

@Injectable()
export class ReleaseIngestionService {
  private readonly logger = new Logger(ReleaseIngestionService.name);

  constructor(
    @InjectRepository(Release)
    private readonly releasesRepository: Repository<Release>,
    @InjectRepository(Project)
    private readonly projectsRepository: Repository<Project>,
    private readonly githubAppService: GithubAppService,
    private readonly commitIngestionService: CommitIngestionService,
    private readonly projectsService: ProjectsService,
    @InjectRepository(Remediation)
    private readonly remediationsRepository: Repository<Remediation>,
    @Optional()
    @Inject(forwardRef(() => IncidentsService))
    private readonly incidentsService?: IncidentsService,
  ) {}

  async ingestDeployment(
    payload: Record<string, unknown>,
    installationId: string | null,
  ): Promise<void> {
    const deployment = payload.deployment as DeploymentPayload | undefined;
    if (!deployment?.id) {
      return;
    }
    const occurredAt = new Date(
      deployment.created_at ?? deployment.updated_at ?? Date.now(),
    );
    await this.upsertForProjects(payload, {
      githubDeploymentId: String(deployment.id),
      githubStatusId: null,
      sha: deployment.sha ?? '',
      ref: deployment.ref ?? null,
      environment: deployment.environment ?? null,
      status: 'pending',
      statusOccurredAt: occurredAt,
      description: deployment.description ?? null,
    }, installationId);
  }

  async ingestDeploymentStatus(
    payload: Record<string, unknown>,
    installationId: string | null,
  ): Promise<void> {
    const status = payload.deployment_status as
      | DeploymentStatusPayload
      | undefined;
    const deployment = payload.deployment as DeploymentPayload | undefined;
    if (!deployment?.id || !status) {
      return;
    }
    const occurredAt = new Date(
      status.created_at ?? status.updated_at ?? Date.now(),
    );
    await this.upsertForProjects(payload, {
      githubDeploymentId: String(deployment.id),
      githubStatusId: status.id !== undefined ? String(status.id) : null,
      sha: deployment.sha ?? '',
      ref: deployment.ref ?? null,
      environment: status.environment ?? deployment.environment ?? null,
      status: status.state ?? 'pending',
      statusOccurredAt: occurredAt,
      description: status.description ?? deployment.description ?? null,
    }, installationId);
  }

  async listForProject(
    projectId: string,
    userId: string,
    page = 1,
    perPage = 30,
  ): Promise<{
    items: Release[];
    total: number;
    page: number;
    perPage: number;
  }> {
    await this.projectsService.findOne(projectId, userId);
    const [items, total] = await this.releasesRepository.findAndCount({
      where: { projectId },
      order: { statusOccurredAt: 'DESC', createdAt: 'DESC' },
      skip: (page - 1) * perPage,
      take: perPage,
    });
    return { items, total, page, perPage };
  }

  private async upsertForProjects(
    payload: Record<string, unknown>,
    incoming: {
      githubDeploymentId: string;
      githubStatusId: string | null;
      sha: string;
      ref: string | null;
      environment: string | null;
      status: string;
      statusOccurredAt: Date;
      description: string | null;
    },
    installationId: string | null,
  ): Promise<void> {
    const repository = payload.repository as
      | { id?: number | string; full_name?: string }
      | undefined;
    if (!repository?.id || !incoming.sha) {
      return;
    }
    const projects = await this.projectsRepository.find({
      where: { githubRepoId: String(repository.id) },
    });
    const fullName = repository.full_name ?? '';

    for (const project of projects) {
      await this.upsertRelease(
        project,
        fullName,
        incoming,
        installationId,
      );
    }
  }

  async upsertRelease(
    project: Project,
    fullName: string,
    incoming: {
      githubDeploymentId: string;
      githubStatusId: string | null;
      sha: string;
      ref: string | null;
      environment: string | null;
      status: string;
      statusOccurredAt: Date;
      description: string | null;
    },
    installationId: string | null,
  ): Promise<Release> {
    let release = await this.releasesRepository.findOne({
      where: {
        projectId: project.id,
        githubDeploymentId: incoming.githubDeploymentId,
      },
    });

    if (release && this.isStaleStatus(release, incoming)) {
      return release;
    }

    const previous = await this.findPreviousSuccessful(
      project.id,
      incoming.environment,
      incoming.statusOccurredAt,
      release?.id,
    );

    const rollback = await this.findRollbackRemediation(project.id, incoming.sha);
    const hasMigration = await this.detectMigration(
      project.id,
      fullName,
      incoming.sha,
      previous,
      installationId,
    );

    if (!release) {
      release = this.releasesRepository.create({
        projectId: project.id,
        githubDeploymentId: incoming.githubDeploymentId,
        githubStatusId: incoming.githubStatusId,
        environment: incoming.environment,
        sha: incoming.sha,
        ref: incoming.ref,
        status: incoming.status,
        statusOccurredAt: incoming.statusOccurredAt,
        previousReleaseId: previous?.id ?? null,
        hasMigration,
        description: incoming.description,
        kind: rollback ? ReleaseKind.ROLLBACK : ReleaseKind.DEPLOY,
        remediationId: rollback?.id ?? null,
      });
    } else {
      release.githubStatusId = incoming.githubStatusId ?? release.githubStatusId;
      release.environment = incoming.environment ?? release.environment;
      release.sha = incoming.sha || release.sha;
      release.ref = incoming.ref ?? release.ref;
      release.status = incoming.status;
      release.statusOccurredAt = incoming.statusOccurredAt;
      release.previousReleaseId = previous?.id ?? release.previousReleaseId;
      release.hasMigration = hasMigration || release.hasMigration;
      release.description = incoming.description ?? release.description;
      if (rollback) {
        release.kind = ReleaseKind.ROLLBACK;
        release.remediationId = rollback.id;
      }
    }

    try {
      const saved = await this.releasesRepository.save(release);
      if (saved.status === 'success' && this.incidentsService) {
        await this.incidentsService.scheduleChecks(saved);
      }
      return saved;
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      const existing = await this.releasesRepository.findOne({
        where: {
          projectId: project.id,
          githubDeploymentId: incoming.githubDeploymentId,
        },
      });
      return existing ?? release;
    }
  }

  isStaleStatus(
    existing: Pick<Release, 'statusOccurredAt' | 'githubStatusId'>,
    incoming: { statusOccurredAt: Date; githubStatusId: string | null },
  ): boolean {
    if (incoming.statusOccurredAt < existing.statusOccurredAt) {
      return true;
    }
    if (
      incoming.statusOccurredAt.getTime() ===
        existing.statusOccurredAt.getTime() &&
      existing.githubStatusId &&
      incoming.githubStatusId
    ) {
      try {
        return BigInt(incoming.githubStatusId) <= BigInt(existing.githubStatusId);
      } catch {
        return incoming.githubStatusId <= existing.githubStatusId;
      }
    }
    return false;
  }

  /**
   * A deployment of the sha an executing rollback is redeploying is that rollback.
   * The release is marked ROLLBACK and detection treats it as verification only.
   */
  private async findRollbackRemediation(
    projectId: string,
    sha: string,
  ): Promise<Remediation | null> {
    const candidates = await this.remediationsRepository.find({
      where: {
        projectId,
        type: RemediationType.ROLLBACK,
        status: RemediationStatus.EXECUTING,
      },
      relations: { rollbackToRelease: true },
    });
    return candidates.find((r) => r.rollbackToRelease?.sha === sha) ?? null;
  }

  private async findPreviousSuccessful(
    projectId: string,
    environment: string | null,
    before: Date,
    excludeId?: string,
  ): Promise<Release | null> {
    const where: Record<string, unknown> = {
      projectId,
      status: 'success',
      statusOccurredAt: LessThan(before),
    };
    if (environment) {
      where.environment = environment;
    }
    if (excludeId) {
      where.id = Not(excludeId);
    }
    return this.releasesRepository.findOne({
      where,
      order: { statusOccurredAt: 'DESC' },
    });
  }

  private async detectMigration(
    projectId: string,
    fullName: string,
    headSha: string,
    previous: Release | null,
    installationId: string | null,
  ): Promise<boolean> {
    if (installationId && fullName && previous?.sha) {
      try {
        const files = await this.githubAppService.fetchCompareFiles(
          installationId,
          fullName,
          previous.sha,
          headSha,
        );
        return filesIncludeMigration(files);
      } catch (error) {
        this.logger.warn(
          `Compare failed for migration flag on ${headSha}; falling back to stored commits`,
        );
      }
    }
    if (previous) {
      const files = await this.commitIngestionService.listFilesBetween(
        projectId,
        previous.statusOccurredAt,
        new Date(),
      );
      return filesIncludeMigration(files);
    }
    return false;
  }
}
