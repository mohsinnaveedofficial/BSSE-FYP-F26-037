import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { invitationEmail } from '../auth/email-templates';
import { MailService } from '../auth/mail.service';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { UsersService } from '../users/users.service';
import { TeamInvitation } from './entities/team-invitation.entity';
import { Team } from './entities/team.entity';

const INVITATION_TTL_DAYS = 7;

export type TeamSummary = {
  id: string;
  name: string;
  ownerId: string;
  onboardingCompletedAt: Date | null;
};

export type InvitationPreview = {
  email: string;
  teamName: string;
  inviterName: string;
  expiresAt: Date;
};

@Injectable()
export class TeamsService {
  constructor(
    @InjectRepository(Team)
    private readonly teamsRepository: Repository<Team>,
    @InjectRepository(TeamInvitation)
    private readonly invitationsRepository: Repository<TeamInvitation>,
    private readonly usersService: UsersService,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
  ) { }

  /**
   * Creates a team owned by `user` and makes them its admin. Used on signup,
   * and lazily for accounts created before teams existed.
   *
   * Platform owners (SUPER_ADMIN) never get a team. Their result has `team: null`.
   */
  async createForOwner(user: User, name?: string): Promise<{ team: Team | null; user: User }> {
    if (user.role === Role.SUPER_ADMIN) {
      return { team: null, user };
    }
    const team = await this.teamsRepository.save(
      this.teamsRepository.create({
        name: name?.trim() || this.defaultTeamName(user),
        ownerId: user.id,
        onboardingCompletedAt: null,
      }),
    );
    const updated = await this.usersService.assignTeam(user.id, team.id, Role.ADMIN);
    return { team, user: updated };
  }

  /**
   * Returns the user's team, creating one if they are not in a team yet.
   * `team` is null for platform owners, who have no workspace.
   */
  async ensureTeam(user: User): Promise<{ team: Team | null; user: User }> {
    if (user.role === Role.SUPER_ADMIN) {
      return { team: null, user };
    }
    if (user.teamId) {
      const team = await this.teamsRepository.findOne({
        where: { id: user.teamId },
      });
      if (team) {
        return { team, user };
      }
    }
    return this.createForOwner(user);
  }

  async getTeamOrFail(teamId: string | null): Promise<Team> {
    const team = teamId
      ? await this.teamsRepository.findOne({ where: { id: teamId } })
      : null;
    if (!team) {
      throw new NotFoundException('Team not found');
    }
    return team;
  }

  async rename(teamId: string | null, name: string): Promise<Team> {
    const team = await this.getTeamOrFail(teamId);
    team.name = name.trim();
    return this.teamsRepository.save(team);
  }

  async completeOnboarding(teamId: string | null): Promise<Team> {
    const team = await this.getTeamOrFail(teamId);
    if (!team.onboardingCompletedAt) {
      team.onboardingCompletedAt = new Date();
      await this.teamsRepository.save(team);
    }
    return team;
  }

  async getOverview(teamId: string | null): Promise<{
    team: Team;
    members: User[];
    invitations: TeamInvitation[];
  }> {
    const team = await this.getTeamOrFail(teamId);
    const [members, invitations] = await Promise.all([
      this.usersService.findByTeam(team.id),
      this.invitationsRepository.find({
        where: {
          teamId: team.id,
          acceptedAt: IsNull(),
          expiresAt: MoreThan(new Date()),
        },
        order: { createdAt: 'DESC' },
      }),
    ]);
    return { team, members, invitations };
  }

  async invite(admin: User, rawEmail: string): Promise<TeamInvitation> {
    const team = await this.getTeamOrFail(admin.teamId);
    const email = rawEmail.trim().toLowerCase();

    if (email === admin.email.toLowerCase()) {
      throw new BadRequestException('You are already a member of this team');
    }
    const existingUser = await this.usersService.findByEmail(email);
    if (existingUser) {
      throw new ConflictException(
        existingUser.teamId === team.id
          ? 'This person is already a member of your team'
          : 'An OpsIntel account already exists for this email',
      );
    }

    // Re-inviting replaces any earlier pending invitation for the same email.
    await this.invitationsRepository.delete({
      teamId: team.id,
      email,
      acceptedAt: IsNull(),
    });

    const rawToken = randomBytes(32).toString('hex');
    const invitation = await this.invitationsRepository.save(
      this.invitationsRepository.create({
        teamId: team.id,
        email,
        role: Role.TEAM_MEMBER,
        tokenHash: this.hashToken(rawToken),
        invitedById: admin.id,
        expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * 86_400_000),
        acceptedAt: null,
      }),
    );

    const frontendUrl = (
      this.configService.get<string>('FRONTEND_URL') ?? 'http://localhost:3000'
    ).replace(/\/+$/, '');
    const mail = invitationEmail({
      inviterName: admin.name || admin.email,
      teamName: team.name,
      acceptUrl: `${frontendUrl}/accept-invite?token=${rawToken}`,
      expiresInDays: INVITATION_TTL_DAYS,
    });
    await this.mailService.sendMail(email, mail.subject, mail.text, {
      html: mail.html,
    });

    return invitation;
  }

  async revokeInvitation(teamId: string | null, invitationId: string): Promise<void> {
    const team = await this.getTeamOrFail(teamId);
    const result = await this.invitationsRepository.delete({
      id: invitationId,
      teamId: team.id,
      acceptedAt: IsNull(),
    });
    if (!result.affected) {
      throw new NotFoundException('Invitation not found');
    }
  }

  async previewInvitation(rawToken: string): Promise<InvitationPreview> {
    const invitation = await this.findValidInvitation(rawToken);
    const [team, inviter] = await Promise.all([
      this.getTeamOrFail(invitation.teamId),
      this.usersService.findById(invitation.invitedById),
    ]);
    return {
      email: invitation.email,
      teamName: team.name,
      inviterName: inviter?.name ?? 'Your team admin',
      expiresAt: invitation.expiresAt,
    };
  }

  /**
   * Validates the token and marks the invitation as used. The caller creates
   * the account. Marking first means a token can only ever be redeemed once.
   */
  async consumeInvitation(rawToken: string): Promise<TeamInvitation> {
    const invitation = await this.findValidInvitation(rawToken);
    const result = await this.invitationsRepository.update(
      { id: invitation.id, acceptedAt: IsNull() },
      { acceptedAt: new Date() },
    );
    if (!result.affected) {
      throw new BadRequestException('This invitation has already been used');
    }
    return invitation;
  }

  /** Team admin actions. Platform owners are refused: they have no workspace to manage. */
  assertTeamAdmin(user: User): void {
    if (!user.teamId || user.role !== Role.ADMIN) {
      throw new ForbiddenException('Only team admins can do this');
    }
  }

  private async findValidInvitation(rawToken: string): Promise<TeamInvitation> {
    const invitation = await this.invitationsRepository.findOne({
      where: {
        tokenHash: this.hashToken(rawToken),
        acceptedAt: IsNull(),
        expiresAt: MoreThan(new Date()),
      },
    });
    if (!invitation) {
      throw new NotFoundException(
        'This invitation link is invalid or has expired. Ask your admin to send a new one.',
      );
    }
    return invitation;
  }

  private hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  private defaultTeamName(user: User): string {
    const first = (user.name || user.email.split('@')[0]).trim().split(/\s+/)[0];
    return `${first}'s team`;
  }

  toSummary(team: Team): TeamSummary {
    return {
      id: team.id,
      name: team.name,
      ownerId: team.ownerId,
      onboardingCompletedAt: team.onboardingCompletedAt,
    };
  }
}
