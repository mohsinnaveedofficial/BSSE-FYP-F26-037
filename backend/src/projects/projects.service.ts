import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isValidPrometheusJob, validLokiLabels } from '../incidents/telemetry/telemetry-scope';
import { Role } from '../users/enums/role.enum';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, In, QueryFailedError, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { CreateProjectDto } from './dto/create-project.dto';
import { ListProjectsQueryDto } from './dto/list-projects-query.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { Project } from './entities/project.entity';
import { ProjectMember } from './entities/project-member.entity';
import { ProjectStack } from './enums/project-stack.enum';

/** Admins and super admins: the roles that may change a project's telemetry scope. */
function isAdminRole(role: Role | undefined): boolean {
  return role === Role.ADMIN || role === Role.SUPER_ADMIN;
}

/** True when two label sets hold the same names and values, in any key order. */
function sameLabels(
  a: Record<string, string> | null,
  b: Record<string, string> | null,
): boolean {
  const normal = (labels: Record<string, string> | null) =>
    labels && Object.keys(labels).length > 0
      ? JSON.stringify(Object.entries(labels).sort(([x], [y]) => x.localeCompare(y)))
      : 'null';
  return normal(a) === normal(b);
}

@Injectable()
export class ProjectsService {
  constructor(
    @InjectRepository(Project)
    private readonly projectsRepository: Repository<Project>,
    @InjectRepository(ProjectMember)
    private readonly projectMembersRepository: Repository<ProjectMember>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) { }

  async create(
    user: User,
    dto: CreateProjectDto,
    repoMeta: { id: string; name: string; full_name: string; default_branch: string; private: boolean },
  ): Promise<Project> {
    const accessible = await this.accessibleWhere(user.id);
    const duplicate = await this.projectsRepository.findOne({
      where: accessible.map((clause) => ({ ...clause, githubRepoId: repoMeta.id })),
    });
    if (duplicate) {
      throw new ConflictException('Repository is already connected');
    }

    const project = this.projectsRepository.create({
      name: repoMeta.name,
      githubRepoId: repoMeta.id,
      githubRepoFullName: repoMeta.full_name,
      defaultBranch: repoMeta.default_branch,
      isPrivate: repoMeta.private,
      stack: ProjectStack.UNKNOWN,
      lokiLabels: null,
      prometheusJob: null,
      ownerId: user.id,
    });

    try {
      const saved = await this.projectsRepository.save(project);
      // Owner is automatically a member with admin role
      await this.projectMembersRepository.save(
        this.projectMembersRepository.create({
          projectId: saved.id,
          userId: user.id,
          role: 'admin',
        }),
      );
      return saved;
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
    // Team members can see all projects in their team (including those owned by others)
    const where = await this.accessibleWhere(userId);
    const [items, total] = await this.projectsRepository.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * perPage,
      take: perPage,
    });
    return { items, total, page, perPage };
  }

  async findOne(id: string, userId: string): Promise<Project> {
    return this.findAccessibleOrFail(id, userId);
  }

  /**
   * Updates a project. The telemetry scope (Prometheus job and Loki labels)
   * can be changed by admins and super admins only. Any other member may still
   * save the other settings, as long as the telemetry values are unchanged.
   */
  async update(
    id: string,
    userId: string,
    dto: UpdateProjectDto,
    actorRole?: Role,
  ): Promise<Project> {
    const project = await this.findAccessibleOrFail(id, userId);

    // An empty job or an empty labels object means "not set".
    const prometheusJob = dto.prometheusJob === '' ? null : dto.prometheusJob;
    const lokiLabels =
      dto.lokiLabels && Object.keys(dto.lokiLabels).length === 0 ? null : dto.lokiLabels;

    if (prometheusJob !== undefined && prometheusJob !== null && !isValidPrometheusJob(prometheusJob)) {
      throw new BadRequestException(
        'prometheusJob must be 1 to 128 letters, digits, dots, colons, slashes, dashes or underscores',
      );
    }
    if (lokiLabels !== undefined && lokiLabels !== null && !validLokiLabels(lokiLabels)) {
      throw new BadRequestException(
        'lokiLabels must have up to 8 names (letters, digits, underscores) and values of 1 to 200 characters without control characters',
      );
    }

    const scopeChanged =
      (prometheusJob !== undefined && prometheusJob !== project.prometheusJob) ||
      (lokiLabels !== undefined && !sameLabels(lokiLabels, project.lokiLabels));
    if (scopeChanged && !isAdminRole(actorRole)) {
      throw new ForbiddenException('Only admins can change the Prometheus job or Loki labels');
    }

    // Fix pull requests open code changes in a repository, so the switch is an admin decision too.
    const fixPrChanged =
      dto.fixPrEnabled !== undefined && dto.fixPrEnabled !== project.fixPrEnabled;
    if (fixPrChanged && !isAdminRole(actorRole)) {
      throw new ForbiddenException('Only admins can turn fix pull requests on or off');
    }

    if (dto.name !== undefined) {
      project.name = dto.name;
    }
    if (dto.stack !== undefined) {
      project.stack = dto.stack;
    }
    if (lokiLabels !== undefined) {
      project.lokiLabels = lokiLabels;
    }
    if (prometheusJob !== undefined) {
      project.prometheusJob = prometheusJob;
    }
    if (dto.deployTargetType !== undefined) {
      project.deployTargetType = dto.deployTargetType;
    }
    if (dto.rollbackWorkflowFile !== undefined) {
      project.rollbackWorkflowFile = dto.rollbackWorkflowFile;
    }
    if (dto.healthUrl !== undefined) {
      project.healthUrl = dto.healthUrl;
    }
    if (dto.fixPrEnabled !== undefined) {
      project.fixPrEnabled = dto.fixPrEnabled;
    }
    return this.projectsRepository.save(project);
  }

  async remove(id: string, userId: string): Promise<void> {
    const project = await this.findAccessibleOrFail(id, userId);
    await this.projectsRepository.remove(project);
  }

  async getConnectedRepoIds(userId: string): Promise<Set<string>> {
    const where = await this.accessibleWhere(userId);
    const rows = await this.projectsRepository.find({
      where,
      select: { githubRepoId: true },
    });
    return new Set(rows.map((row) => row.githubRepoId));
  }

  /**
   * GitHub identifiers for the projects the user can see: repository ids and the
   * owner account of each repository (lowercase). Used to scope webhook events.
   */
  async getGithubScope(userId: string): Promise<{ repoIds: string[]; ownerLogins: string[] }> {
    const where = await this.accessibleWhere(userId);
    const rows = await this.projectsRepository.find({
      where,
      select: { githubRepoId: true, githubRepoFullName: true },
    });
    return {
      repoIds: [...new Set(rows.map((row) => String(row.githubRepoId)))],
      ownerLogins: [
        ...new Set(rows.map((row) => row.githubRepoFullName.split('/')[0].toLowerCase())),
      ],
    };
  }

  async getAccessibleProjectIds(userId: string): Promise<string[]> {
    const where = await this.accessibleWhere(userId);
    const rows = await this.projectsRepository.find({
      where,
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /**
   * Ownership, same-team membership, and explicit ProjectMember access are
   * enforced here so controllers never need to know how access is granted.
   */
  private async findAccessibleOrFail(
    id: string,
    userId: string,
  ): Promise<Project> {
    const project = await this.projectsRepository.findOne({ where: { id } });
    if (!project || !(await this.canAccess(project, userId))) {
      throw new NotFoundException('Project not found');
    }
    return project;
  }

  private async canAccess(project: Project, userId: string): Promise<boolean> {
    if (project.ownerId === userId) return true;
    if (await this.sharesTeam(project.ownerId, userId)) return true;
    return this.userIsProjectMember(project.id, userId);
  }

  /** Platform owners are treated as members of every workspace. */
  private async sharesTeam(ownerId: string, userId: string): Promise<boolean> {
    const [requester, owner] = await Promise.all([
      this.usersRepository.findOne({
        where: { id: userId },
        select: { id: true, teamId: true, role: true },
      }),
      this.usersRepository.findOne({ where: { id: ownerId }, select: { id: true, teamId: true } }),
    ]);
    if (requester?.role === Role.SUPER_ADMIN) {
      return true;
    }
    return Boolean(requester?.teamId && owner?.teamId && requester.teamId === owner.teamId);
  }

  private async userIsProjectMember(projectId: string, userId: string): Promise<boolean> {
    const member = await this.projectMembersRepository.findOne({
      where: { projectId, userId },
    });
    return Boolean(member);
  }

  private async accessibleWhere(userId: string): Promise<FindOptionsWhere<Project>[]> {
    const clauses: FindOptionsWhere<Project>[] = [{ ownerId: userId }];

    const [requester, memberships] = await Promise.all([
      this.usersRepository.findOne({
        where: { id: userId },
        select: { id: true, teamId: true, role: true },
      }),
      this.projectMembersRepository.find({ where: { userId }, select: { projectId: true } }),
    ]);

    // Platform owners see every project on the instance, not one team's.
    if (requester?.role === Role.SUPER_ADMIN) {
      return [{}];
    }
    if (requester?.teamId) {
      const teammates = await this.usersRepository.find({
        where: { teamId: requester.teamId },
        select: { id: true },
      });
      const teammateIds = teammates.map((t) => t.id).filter((id) => id !== userId);
      if (teammateIds.length > 0) {
        clauses.push({ ownerId: In(teammateIds) });
      }
    }

    const memberProjectIds = memberships.map((m) => m.projectId);
    if (memberProjectIds.length > 0) {
      clauses.push({ id: In(memberProjectIds) });
    }

    return clauses;
  }

  private isUniqueViolation(error: unknown): boolean {
    return (
      error instanceof QueryFailedError &&
      (error as QueryFailedError & { driverError?: { code?: string } })
        .driverError?.code === '23505'
    );
  }
}
