import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { Not, Repository } from 'typeorm';
import { TokenEncryptionService } from '../common/crypto/token-encryption.service';
import { CreateUserDto } from './dto/create-user.dto';
import { User } from './entities/user.entity';
import { Role } from './enums/role.enum';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly tokenEncryption: TokenEncryptionService,
  ) { }

  /**
   * Self-service signup. The person who signs up becomes the admin of their
   * own team; the very first account on the instance is the platform owner.
   * Team members are only created through invitations (see createInvited).
   */
  async create(dto: CreateUserDto): Promise<User> {
    const user = this.usersRepository.create({
      email: dto.email.toLowerCase(),
      name: dto.name,
      password: await bcrypt.hash(dto.password, 10),
      role: await this.signupRole(),
    });
    return this.usersRepository.save(user);
  }

  async createFromOAuth(data: {
    email: string;
    name: string;
    githubId?: string | null;
    githubLogin?: string | null;
  }): Promise<User> {
    const user = this.usersRepository.create({
      email: data.email.toLowerCase(),
      name: data.name,
      password: '',
      role: await this.signupRole(),
      isEmailVerified: true,
      githubId: data.githubId ?? null,
      githubLogin: data.githubLogin ?? null,
    });
    return this.usersRepository.save(user);
  }

  /** Creates a verified team member from an accepted invitation. */
  async createInvited(data: {
    email: string;
    name: string;
    password: string;
    teamId: string;
    role: Role;
  }): Promise<User> {
    const user = this.usersRepository.create({
      email: data.email.toLowerCase(),
      name: data.name,
      password: await bcrypt.hash(data.password, 10),
      role: data.role,
      teamId: data.teamId,
      isEmailVerified: true,
    });
    return this.usersRepository.save(user);
  }

  private async signupRole(): Promise<Role> {
    const count = await this.usersRepository.count();
    return count === 0 ? Role.SUPER_ADMIN : Role.ADMIN;
  }

  /** Login needs the password hash, so this lookup selects it explicitly. */
  async findByEmail(email: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.email = :email', { email: email.toLowerCase() })
      .getOne();
  }

  /** The refresh check needs the stored token hash, so this lookup selects it explicitly. */
  async findByIdWithRefreshHash(id: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.hashedRefreshToken')
      .where('user.id = :id', { id })
      .getOne();
  }

  async findByGithubId(githubId: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { githubId } });
  }

  async findByTeam(teamId: string): Promise<User[]> {
    return this.usersRepository.find({
      where: { teamId },
      order: { createdAt: 'ASC' },
    });
  }

  async assignTeam(id: string, teamId: string, role?: Role): Promise<User> {
    const user = await this.findOneOrFail(id);
    user.teamId = teamId;
    if (role) {
      user.role = role;
    }
    return this.usersRepository.save(user);
  }

  async removeFromTeam(id: string): Promise<void> {
    await this.usersRepository.update(id, {
      teamId: null,
      hashedRefreshToken: null,
    });
  }

  async findById(id: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { id } });
  }

  async findAll(): Promise<User[]> {
    return this.usersRepository.find({
      order: { createdAt: 'DESC' },
    });
  }

  async findOneOrFail(id: string): Promise<User> {
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  /**
   * Platform owners have no workspace, so promoting someone detaches them from their team.
   * A team admin's role cannot change away from ADMIN if that leaves the team with
   * members and no admin.
   */
  async updateRole(id: string, role: Role): Promise<User> {
    const user = await this.findOneOrFail(id);
    if (user.role === Role.ADMIN && role !== Role.ADMIN && user.teamId) {
      await this.assertTeamKeepsAdmin(user.teamId, user.id);
    }
    user.role = role;
    if (role === Role.SUPER_ADMIN) {
      user.teamId = null;
    }
    return this.usersRepository.save(user);
  }

  /**
   * Only team admins invite people, approve remediations, rename the workspace and
   * finish setup. A team with other members must keep at least one admin.
   */
  private async assertTeamKeepsAdmin(teamId: string, userId: string): Promise<void> {
    const [otherAdmins, otherMembers] = await Promise.all([
      this.usersRepository.count({
        where: { teamId, role: Role.ADMIN, id: Not(userId) },
      }),
      this.usersRepository.count({ where: { teamId, id: Not(userId) } }),
    ]);
    if (otherAdmins === 0 && otherMembers > 0) {
      throw new ConflictException(
        "This is the team's only admin, and the team has other members. Make another member an admin first, then change this role.",
      );
    }
  }

  async markEmailVerified(id: string): Promise<User> {
    const user = await this.findOneOrFail(id);
    user.isEmailVerified = true;
    return this.usersRepository.save(user);
  }

  async updatePassword(id: string, newPassword: string): Promise<void> {
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await this.usersRepository.update(id, {
      password: hashedPassword,
      hashedRefreshToken: null,
    });
  }

  async setRefreshToken(id: string, token: string | null): Promise<void> {
    const hashed = token
      ? await bcrypt.hash(
        crypto.createHash('sha256').update(token).digest('hex'),
        10,
      )
      : null;
    await this.usersRepository.update(id, { hashedRefreshToken: hashed });
  }

  async setGithubAccessToken(id: string, token: string): Promise<void> {
    const encrypted = this.tokenEncryption.encrypt(token);
    await this.usersRepository.update(id, {
      githubAccessTokenEncrypted: encrypted,
    });
  }

  /** Links a GitHub identity (and its OAuth token) to an existing account. */
  async linkGithubAccount(
    id: string,
    data: { githubId: string; githubLogin: string; accessToken: string },
  ): Promise<void> {
    await this.usersRepository.update(id, {
      githubId: data.githubId,
      githubLogin: data.githubLogin,
      githubAccessTokenEncrypted: this.tokenEncryption.encrypt(
        data.accessToken,
      ),
    });
  }

  async clearGithubAccessToken(id: string): Promise<void> {
    await this.usersRepository.update(id, { githubAccessTokenEncrypted: null });
  }

  async hasGithubAccessToken(id: string): Promise<boolean> {
    const user = await this.usersRepository.findOne({
      where: { id },
      select: { id: true, githubAccessTokenEncrypted: true },
    });
    return Boolean(user?.githubAccessTokenEncrypted);
  }

  async getGithubAccessToken(id: string): Promise<string | null> {
    const user = await this.usersRepository.findOne({
      where: { id },
      select: { id: true, githubAccessTokenEncrypted: true },
    });
    if (!user?.githubAccessTokenEncrypted) {
      return null;
    }
    return this.tokenEncryption.decrypt(user.githubAccessTokenEncrypted);
  }

  async validateRefreshToken(id: string, token: string): Promise<User | null> {
    const user = await this.findByIdWithRefreshHash(id);
    if (!user?.hashedRefreshToken) {
      return null;
    }
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const matches = await bcrypt.compare(tokenHash, user.hashedRefreshToken);
    return matches ? user : null;
  }
}


