import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { GithubService } from '../github/github.service';
import { User } from '../users/entities/user.entity';
import { CreateProjectDto } from './dto/create-project.dto';
import { ListProjectsQueryDto } from './dto/list-projects-query.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { Project } from './entities/project.entity';
import { ProjectStack } from './enums/project-stack.enum';

@Injectable()
export class ProjectsService {
  constructor(
    @InjectRepository(Project)
    private readonly projectsRepository: Repository<Project>,
    private readonly githubService: GithubService,
  ) {}

  async create(user: User, dto: CreateProjectDto): Promise<Project> {
    const repo = await this.githubService.getRepo(user, dto.githubRepoFullName);
    const githubRepoId = repo.id;

    const duplicate = await this.projectsRepository.findOne({
      where: { ownerId: user.id, githubRepoId },
    });
    if (duplicate) {
      throw new ConflictException('Repository is already connected');
    }

    const project = this.projectsRepository.create({
      name: repo.name,
      githubRepoId,
      githubRepoFullName: repo.full_name,
      defaultBranch: repo.default_branch,
      isPrivate: repo.private,
      stack: ProjectStack.UNKNOWN,
      lokiLabels: null,
      prometheusJob: null,
      ownerId: user.id,
    });

    try {
      return await this.projectsRepository.save(project);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('Repository is already connected');
      }
      throw error;
    }
  }

  async findAll(
    userId: string,
    query: ListProjectsQueryDto,
  ): Promise<{
    items: Project[];
    total: number;
    page: number;
    perPage: number;
  }> {
    const page = query.page ?? 1;
    const perPage = query.perPage ?? 30;
    const [items, total] = await this.projectsRepository.findAndCount({
      where: this.accessibleWhere(userId),
      order: { createdAt: 'DESC' },
      skip: (page - 1) * perPage,
      take: perPage,
    });
    return { items, total, page, perPage };
  }

  async findOne(id: string, userId: string): Promise<Project> {
    return this.findAccessibleOrFail(id, userId);
  }

  async update(
    id: string,
    userId: string,
    dto: UpdateProjectDto,
  ): Promise<Project> {
    const project = await this.findAccessibleOrFail(id, userId);
    if (dto.name !== undefined) {
      project.name = dto.name;
    }
    if (dto.stack !== undefined) {
      project.stack = dto.stack;
    }
    if (dto.lokiLabels !== undefined) {
      project.lokiLabels = dto.lokiLabels;
    }
    if (dto.prometheusJob !== undefined) {
      project.prometheusJob = dto.prometheusJob;
    }
    return this.projectsRepository.save(project);
  }

  async remove(id: string, userId: string): Promise<void> {
    const project = await this.findAccessibleOrFail(id, userId);
    await this.projectsRepository.remove(project);
  }

  async getConnectedRepoIds(userId: string): Promise<Set<string>> {
    const rows = await this.projectsRepository.find({
      where: this.accessibleWhere(userId),
      select: { githubRepoId: true },
    });
    return new Set(rows.map((row) => row.githubRepoId));
  }

  /**
   * Ownership (and, later, ProjectMember role) is enforced here so controllers
   * never need to know how access is granted.
   */
  private async findAccessibleOrFail(
    id: string,
    userId: string,
  ): Promise<Project> {
    const project = await this.projectsRepository.findOne({ where: { id } });
    if (!project || !this.canAccess(project, userId)) {
      throw new NotFoundException('Project not found');
    }
    return project;
  }

  private canAccess(project: Project, userId: string): boolean {
    // Future: also return true when a ProjectMember row exists for userId.
    return project.ownerId === userId;
  }

  private accessibleWhere(userId: string): { ownerId: string } {
    // Future: expand to OR membership via QueryBuilder joining project_member.
    return { ownerId: userId };
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      error instanceof QueryFailedError &&
      (error as QueryFailedError & { driverError?: { code?: string } })
        .driverError?.code === '23505'
    );
  }
}
