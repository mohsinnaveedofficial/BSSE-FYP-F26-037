import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { AuditLog } from '../audit/entities/audit-log.entity';
import { isUniqueViolation } from '../github/utils/unique-violation';
import { GithubInstallation } from '../github/entities/github-installation.entity';
import { Incident } from '../incidents/entities/incident.entity';
import { IncidentState } from '../incidents/enums/incident-state.enum';
import { loadLlmConfig } from '../llm/llm.config';
import { Project } from '../projects/entities/project.entity';
import { Remediation } from '../remediations/entities/remediation.entity';
import {
  AuditActorType,
  RemediationStatus,
} from '../remediations/enums/remediation.enums';
import { loadFixPrConfig } from '../remediations/remediation-config';
import { Team } from '../teams/entities/team.entity';
import { Role } from '../users/enums/role.enum';
import { User } from '../users/entities/user.entity';

const RECENT_ITEMS = 10;
const INCIDENT_WINDOW_DAYS = 7;
const CLOSED_INCIDENT_STATES = [
  IncidentState.RESOLVED,
  IncidentState.DISMISSED,
];

type CountRow = { key: string; count: string };

export interface AdminOverview {
  generatedAt: string;
  users: {
    total: number;
    platformOwners: number;
    teamAdmins: number;
    members: number;
  };
  /** Teams owned by a team admin. Platform owners never have one. */
  workspaces: number;
  /** Repositories connected by any workspace. */
  connectedRepos: number;
  incidents: { open: number; last7Days: number };
  pendingRemediations: number;
  recentIncidents: Array<{
    id: string;
    title: string;
    state: IncidentState;
    severity: string;
    projectId: string;
    projectName: string | null;
    detectedAt: Date;
  }>;
  recentAudit: AdminAuditItem[];
}

export interface AdminAuditItem {
  id: string;
  createdAt: Date;
  action: string;
  entityType: string;
  entityId: string;
  actorType: string;
  /** Email of the acting user. Null for system actions or deleted users. */
  actorEmail: string | null;
  projectId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export interface AdminWorkspaceItem {
  id: string;
  name: string;
  createdAt: Date;
  onboardingCompletedAt: Date | null;
  owner: { name: string; email: string };
  memberCount: number;
  projectCount: number;
}

export interface AdminIntegrationItem {
  id: string;
  accountLogin: string;
  accountType: string;
  repositorySelection: string | null;
  status: 'active' | 'suspended' | 'removed';
  /** Projects whose repository belongs to this GitHub account. */
  connectedRepos: number;
  createdAt: Date;
}

export interface AdminSettings {
  platform: { frontendUrl: string | null; nodeEnv: string };
  mail: {
    smtpHost: string | null;
    from: string | null;
    smtpConfigured: boolean;
  };
  github: {
    appSlug: string | null;
    appConfigured: boolean;
    oauthConfigured: boolean;
    webhookSecretConfigured: boolean;
    callbackHost: string | null;
  };
  detection: {
    monitorEnabled: boolean;
    prometheusHost: string | null;
    lokiHost: string | null;
  };
  fixPr: {
    enabled: boolean;
    dailyLimitPerProject: number;
    maxFiles: number;
    maxChangedLines: number;
    maxRuntimeMinutes: number;
  };
  llm: {
    enabled: boolean;
    provider: string | null;
    model: string | null;
    baseHost: string | null;
    apiKeyConfigured: boolean;
    dailyCallLimitPerProject: number;
  };
}

/**
 * Platform-wide reads for the super-admin pages. Nothing here is scoped to a
 * team. Settings are read-only, and they show whether a secret is set without
 * returning its value.
 */
@Injectable()
export class AdminService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    @InjectRepository(Team)
    private readonly teamsRepository: Repository<Team>,
    @InjectRepository(Project)
    private readonly projectsRepository: Repository<Project>,
    @InjectRepository(Incident)
    private readonly incidentsRepository: Repository<Incident>,
    @InjectRepository(Remediation)
    private readonly remediationsRepository: Repository<Remediation>,
    @InjectRepository(AuditLog)
    private readonly auditRepository: Repository<AuditLog>,
    @InjectRepository(GithubInstallation)
    private readonly installationsRepository: Repository<GithubInstallation>,
    private readonly configService: ConfigService,
    private readonly audit: AuditService,
  ) { }

  /** One workspace with its admin, members and repositories. For managing it from the platform. */
  async getWorkspace(id: string): Promise<{
    id: string;
    name: string;
    createdAt: Date;
    onboardingCompletedAt: Date | null;
    owner: { id: string; name: string; email: string } | null;
    members: Array<{ id: string; name: string; email: string; role: Role; createdAt: Date }>;
    projects: Array<{
      id: string;
      name: string;
      githubRepoFullName: string;
      onboardingState: string;
      ownerId: string;
    }>;
  }> {
    const team = await this.teamsRepository.findOne({ where: { id } });
    if (!team) {
      throw new NotFoundException('Workspace not found');
    }
    const [owner, members] = await Promise.all([
      this.usersRepository.findOne({
        where: { id: team.ownerId },
        select: { id: true, name: true, email: true },
      }),
      this.usersRepository.find({
        where: { teamId: id },
        order: { createdAt: 'ASC' },
        select: { id: true, name: true, email: true, role: true, createdAt: true },
      }),
    ]);
    const memberIds = members.map((member) => member.id);
    const projects = memberIds.length
      ? await this.projectsRepository.find({
        where: { ownerId: In(memberIds) },
        order: { createdAt: 'DESC' },
        select: {
          id: true,
          name: true,
          githubRepoFullName: true,
          onboardingState: true,
          ownerId: true,
        },
      })
      : [];

    return {
      id: team.id,
      name: team.name,
      createdAt: team.createdAt,
      onboardingCompletedAt: team.onboardingCompletedAt,
      owner: owner ? { id: owner.id, name: owner.name, email: owner.email } : null,
      members: members.map((member) => ({
        id: member.id,
        name: member.name,
        email: member.email,
        role: member.role,
        createdAt: member.createdAt,
      })),
      projects: projects.map((project) => ({
        id: project.id,
        name: project.name,
        githubRepoFullName: project.githubRepoFullName,
        onboardingState: project.onboardingState,
        ownerId: project.ownerId,
      })),
    };
  }

  async renameWorkspace(id: string, name: string): Promise<{ id: string; name: string }> {
    const team = await this.teamsRepository.findOne({ where: { id } });
    if (!team) {
      throw new NotFoundException('Workspace not found');
    }
    team.name = name.trim();
    const saved = await this.teamsRepository.save(team);
    return { id: saved.id, name: saved.name };
  }

  /**
   * Moves a repository to another account. The account's team then sees it. A
   * platform owner cannot own a repository, because platform owners have no workspace.
   */
  async assignProjectOwner(actor: User, projectId: string, ownerId: string): Promise<Project> {
    const project = await this.projectsRepository.findOne({ where: { id: projectId } });
    if (!project) {
      throw new NotFoundException('Repository not found');
    }
    const target = await this.usersRepository.findOne({ where: { id: ownerId } });
    if (!target) {
      throw new NotFoundException('Account not found');
    }
    if (target.role === Role.SUPER_ADMIN) {
      throw new BadRequestException('Platform owners have no workspace, so they cannot own a repository.');
    }
    if (target.id === project.ownerId) {
      return project;
    }

    const before = { ownerId: project.ownerId };
    project.ownerId = target.id;
    let saved: Project;
    try {
      saved = await this.projectsRepository.save(project);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('That account already has this repository connected.');
      }
      throw error;
    }
    await this.audit.record({
      projectId: saved.id,
      actor: { type: AuditActorType.USER, id: actor.id },
      action: 'project.owner_changed',
      entityType: 'project',
      entityId: saved.id,
      before,
      after: { ownerId: saved.ownerId },
    });
    return saved;
  }

  async getOverview(): Promise<AdminOverview> {
    const since = new Date(Date.now() - INCIDENT_WINDOW_DAYS * 86_400_000);
    const [
      roleRows,
      workspaces,
      connectedRepos,
      openIncidents,
      recentIncidentCount,
      pendingRemediations,
      recentIncidents,
      recentAudit,
    ] = await Promise.all([
      this.usersRepository
        .createQueryBuilder('user')
        .select('user.role', 'key')
        .addSelect('COUNT(user.id)', 'count')
        .groupBy('user.role')
        .getRawMany<CountRow>(),
      this.workspaceQuery().getCount(),
      this.projectsRepository.count(),
      this.incidentsRepository.count({
        where: { state: Not(In(CLOSED_INCIDENT_STATES)) },
      }),
      this.incidentsRepository.count({
        where: { detectedAt: MoreThanOrEqual(since) },
      }),
      this.remediationsRepository.count({
        where: { status: RemediationStatus.PENDING },
      }),
      this.incidentsRepository.find({
        order: { detectedAt: 'DESC' },
        take: 5,
        relations: { project: true },
      }),
      this.auditRepository.find({
        order: { createdAt: 'DESC' },
        take: RECENT_ITEMS,
      }),
    ]);

    const roleCount = (role: Role) =>
      Number(roleRows.find((row) => row.key === String(role))?.count ?? 0);
    const platformOwners = roleCount(Role.SUPER_ADMIN);
    const teamAdmins = roleCount(Role.ADMIN);
    const members = roleCount(Role.TEAM_MEMBER);

    return {
      generatedAt: new Date().toISOString(),
      users: {
        total: platformOwners + teamAdmins + members,
        platformOwners,
        teamAdmins,
        members,
      },
      workspaces,
      connectedRepos,
      incidents: { open: openIncidents, last7Days: recentIncidentCount },
      pendingRemediations,
      recentIncidents: recentIncidents.map((incident) => ({
        id: incident.id,
        title: incident.title,
        state: incident.state,
        severity: incident.severity,
        projectId: incident.projectId,
        projectName: incident.project?.name ?? null,
        detectedAt: incident.detectedAt,
      })),
      recentAudit: await this.toAuditItems(recentAudit),
    };
  }

  /** Teams owned by team admins. Teams owned by platform owners are not workspaces. */
  async listWorkspaces(
    page: number,
    perPage: number,
  ): Promise<{
    items: AdminWorkspaceItem[];
    total: number;
    page: number;
    perPage: number;
  }> {
    const [teams, total] = await this.workspaceQuery()
      .orderBy('team.createdAt', 'DESC')
      .skip((page - 1) * perPage)
      .take(perPage)
      .getManyAndCount();

    if (teams.length === 0) {
      return { items: [], total, page, perPage };
    }

    const teamIds = teams.map((team) => team.id);
    const ownerIds = [...new Set(teams.map((team) => team.ownerId))];
    const [owners, memberRows, projectRows] = await Promise.all([
      this.usersRepository.find({
        where: { id: In(ownerIds) },
        select: { id: true, name: true, email: true },
      }),
      this.usersRepository
        .createQueryBuilder('member')
        .select('member.teamId', 'key')
        .addSelect('COUNT(member.id)', 'count')
        .where('member.teamId IN (:...teamIds)', { teamIds })
        .groupBy('member.teamId')
        .getRawMany<CountRow>(),
      this.projectsRepository
        .createQueryBuilder('project')
        .innerJoin(User, 'projectOwner', 'projectOwner.id = project.ownerId')
        .select('projectOwner.teamId', 'key')
        .addSelect('COUNT(project.id)', 'count')
        .where('projectOwner.teamId IN (:...teamIds)', { teamIds })
        .groupBy('projectOwner.teamId')
        .getRawMany<CountRow>(),
    ]);

    const ownerById = new Map(owners.map((owner) => [owner.id, owner]));
    const membersByTeam = countsByKey(memberRows);
    const projectsByTeam = countsByKey(projectRows);

    return {
      items: teams.map((team) => {
        const owner = ownerById.get(team.ownerId);
        return {
          id: team.id,
          name: team.name,
          createdAt: team.createdAt,
          onboardingCompletedAt: team.onboardingCompletedAt,
          owner: { name: owner?.name ?? '', email: owner?.email ?? '' },
          memberCount: membersByTeam.get(team.id) ?? 0,
          projectCount: projectsByTeam.get(team.id) ?? 0,
        };
      }),
      total,
      page,
      perPage,
    };
  }

  async listAudit(
    page: number,
    perPage: number,
  ): Promise<{
    items: AdminAuditItem[];
    total: number;
    page: number;
    perPage: number;
  }> {
    const [rows, total] = await this.auditRepository.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (page - 1) * perPage,
      take: perPage,
    });
    return { items: await this.toAuditItems(rows), total, page, perPage };
  }

  async getIntegrations(): Promise<{ items: AdminIntegrationItem[] }> {
    const [installations, repoRows] = await Promise.all([
      this.installationsRepository.find({ order: { createdAt: 'DESC' } }),
      this.projectsRepository
        .createQueryBuilder('project')
        .select("LOWER(SPLIT_PART(project.githubRepoFullName, '/', 1))", 'key')
        .addSelect('COUNT(project.id)', 'count')
        .groupBy("LOWER(SPLIT_PART(project.githubRepoFullName, '/', 1))")
        .getRawMany<CountRow>(),
    ]);
    const reposByOwner = countsByKey(repoRows);

    return {
      items: installations.map((installation) => ({
        id: installation.id,
        accountLogin: installation.accountLogin,
        accountType: installation.accountType,
        repositorySelection: installation.repositorySelection,
        status: installation.deletedAt
          ? 'removed'
          : installation.suspendedAt
            ? 'suspended'
            : 'active',
        connectedRepos:
          reposByOwner.get(installation.accountLogin.toLowerCase()) ?? 0,
        createdAt: installation.createdAt,
      })),
    };
  }

  /** Read-only view of the running configuration. Secrets are reported as set or not set. */
  getSettings(): AdminSettings {
    const get = (key: string): unknown => this.configService.get(key);
    const text = (key: string): string => {
      const raw = get(key);
      return typeof raw === 'string' ? raw.trim() : '';
    };
    const llm = loadLlmConfig(get);
    const fixPr = loadFixPrConfig(get);

    return {
      platform: {
        frontendUrl: originOf(text('FRONTEND_URL')),
        nodeEnv: text('NODE_ENV') || 'development',
      },
      mail: {
        smtpHost: text('SMTP_HOST') || null,
        from: text('SMTP_FROM') || null,
        smtpConfigured: Boolean(text('SMTP_HOST')),
      },
      github: {
        appSlug: text('GITHUB_APP_SLUG') || null,
        appConfigured: Boolean(
          text('GITHUB_APP_ID') && text('GITHUB_APP_PRIVATE_KEY'),
        ),
        oauthConfigured: Boolean(
          text('GITHUB_CLIENT_ID') && text('GITHUB_CLIENT_SECRET'),
        ),
        webhookSecretConfigured: Boolean(text('GITHUB_WEBHOOK_SECRET')),
        callbackHost: hostOf(text('GITHUB_CALLBACK_URL')),
      },
      detection: {
        monitorEnabled: text('DETECTOR_MONITOR_ENABLED') === 'true',
        prometheusHost: hostOf(text('PROMETHEUS_URL')),
        lokiHost: hostOf(text('LOKI_URL')),
      },
      fixPr: {
        enabled: fixPr.enabled,
        dailyLimitPerProject: fixPr.dailyLimitPerProject,
        maxFiles: fixPr.maxFiles,
        maxChangedLines: fixPr.maxChangedLines,
        maxRuntimeMinutes: fixPr.maxRuntimeMinutes,
      },
      llm: {
        enabled: llm.provider !== null && llm.problems.length === 0,
        provider: llm.provider,
        model: llm.model,
        baseHost: hostOf(llm.baseUrl),
        apiKeyConfigured: Boolean(llm.apiKey),
        dailyCallLimitPerProject: llm.dailyCallLimitPerProject,
      },
    };
  }

  private workspaceQuery() {
    return this.teamsRepository
      .createQueryBuilder('team')
      .innerJoin(User, 'owner', 'owner.id = team.ownerId')
      .where('owner.role <> :platformOwner', {
        platformOwner: Role.SUPER_ADMIN,
      });
  }

  private async toAuditItems(rows: AuditLog[]): Promise<AdminAuditItem[]> {
    const actorIds = [
      ...new Set(
        rows
          .map((row) => row.actorId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const actors = actorIds.length
      ? await this.usersRepository.find({
        where: { id: In(actorIds) },
        select: { id: true, email: true },
      })
      : [];
    const emailById = new Map(actors.map((actor) => [actor.id, actor.email]));

    return rows.map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      actorType: row.actorType,
      actorEmail: row.actorId ? (emailById.get(row.actorId) ?? null) : null,
      projectId: row.projectId,
      before: row.before,
      after: row.after,
    }));
  }
}

function countsByKey(rows: CountRow[]): Map<string, number> {
  return new Map(rows.map((row) => [String(row.key), Number(row.count)]));
}

/** Scheme and host only. Paths, query strings and credentials are dropped. */
function originOf(value: string): string | null {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/** Host and port only, so connection URLs are never echoed back. */
function hostOf(value: string): string | null {
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}
