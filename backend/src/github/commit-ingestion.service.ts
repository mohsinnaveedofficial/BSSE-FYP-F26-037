import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { UnrecoverableError } from 'bullmq';
import { Repository } from 'typeorm';
import { Project } from '../projects/entities/project.entity';
import { ProjectsService } from '../projects/projects.service';
import { Commit, CommitFileChange } from './entities/commit.entity';
import { GithubAppService } from './github-app.service';
import { isUniqueViolation } from './utils/unique-violation';

type PushCommit = {
  id?: string;
  message?: string;
  timestamp?: string;
  url?: string;
  author?: { name?: string; email?: string };
  added?: string[];
  removed?: string[];
  modified?: string[];
};

@Injectable()
export class CommitIngestionService {
  private readonly logger = new Logger(CommitIngestionService.name);

  constructor(
    @InjectRepository(Commit)
    private readonly commitsRepository: Repository<Commit>,
    @InjectRepository(Project)
    private readonly projectsRepository: Repository<Project>,
    private readonly githubAppService: GithubAppService,
    private readonly projectsService: ProjectsService,
  ) {}

  async ingestPush(
    payload: Record<string, unknown>,
    installationId: string | null,
  ): Promise<void> {
    const repository = payload.repository as
      | { id?: number | string; full_name?: string }
      | undefined;
    if (!repository?.id) {
      return;
    }
    const githubRepoId = String(repository.id);
    const fullName = repository.full_name ?? '';
    const projects = await this.projectsRepository.find({
      where: { githubRepoId },
    });
    if (!projects.length) {
      return;
    }

    const pushCommits = this.extractCommits(payload);
    for (const project of projects) {
      for (const pushCommit of pushCommits) {
        if (!pushCommit.id) {
          continue;
        }
        await this.upsertCommit(
          project,
          fullName,
          pushCommit,
          installationId,
        );
      }
    }
  }

  async listForProject(
    projectId: string,
    userId: string,
    page = 1,
    perPage = 30,
  ): Promise<{
    items: Commit[];
    total: number;
    page: number;
    perPage: number;
  }> {
    await this.projectsService.findOne(projectId, userId);
    const [items, total] = await this.commitsRepository.findAndCount({
      where: { projectId },
      order: { authoredAt: 'DESC', createdAt: 'DESC' },
      skip: (page - 1) * perPage,
      take: perPage,
    });
    return { items, total, page, perPage };
  }

  async listFilesBetween(
    projectId: string,
    since: Date,
    until: Date,
  ): Promise<CommitFileChange[]> {
    const commits = await this.commitsRepository.find({
      where: { projectId },
    });
    return commits
      .filter((commit) => {
        const at = commit.authoredAt ?? commit.createdAt;
        return at > since && at <= until;
      })
      .flatMap((commit) => commit.files ?? []);
  }

  private extractCommits(payload: Record<string, unknown>): PushCommit[] {
    const commits = Array.isArray(payload.commits)
      ? (payload.commits as PushCommit[])
      : [];
    if (commits.length) {
      return commits;
    }
    const head = payload.head_commit as PushCommit | null;
    return head?.id ? [head] : [];
  }

  private async upsertCommit(
    project: Project,
    fullName: string,
    pushCommit: PushCommit,
    installationId: string | null,
  ): Promise<void> {
    const existing = await this.commitsRepository.findOne({
      where: { projectId: project.id, sha: pushCommit.id },
    });
    if (existing?.files?.length) {
      return;
    }

    let files = this.pathsToFiles(pushCommit);
    if (installationId && fullName) {
      try {
        files = await this.githubAppService.fetchCommitFiles(
          installationId,
          fullName,
          pushCommit.id!,
        );
      } catch (error) {
        if (error instanceof UnrecoverableError) {
          this.logger.warn(
            `Skipping diffs for ${pushCommit.id}: ${error.message}`,
          );
        } else {
          throw error;
        }
      }
    }

    const entity = this.commitsRepository.create({
      ...(existing ?? {}),
      projectId: project.id,
      sha: pushCommit.id!,
      message: pushCommit.message ?? '',
      authorName: pushCommit.author?.name ?? null,
      authorEmail: pushCommit.author?.email ?? null,
      authoredAt: pushCommit.timestamp
        ? new Date(pushCommit.timestamp)
        : null,
      htmlUrl: pushCommit.url ?? null,
      files,
    });

    try {
      await this.commitsRepository.save(entity);
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
    }
  }

  private pathsToFiles(pushCommit: PushCommit): CommitFileChange[] {
    const files: CommitFileChange[] = [];
    for (const filename of pushCommit.added ?? []) {
      files.push({
        filename,
        status: 'added',
        patch: null,
        truncated: false,
      });
    }
    for (const filename of pushCommit.removed ?? []) {
      files.push({
        filename,
        status: 'removed',
        patch: null,
        truncated: false,
      });
    }
    for (const filename of pushCommit.modified ?? []) {
      files.push({
        filename,
        status: 'modified',
        patch: null,
        truncated: false,
      });
    }
    return files;
  }
}
