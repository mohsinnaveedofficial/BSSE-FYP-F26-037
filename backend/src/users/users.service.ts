import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { Repository } from 'typeorm';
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
  ) {}

  async create(dto: CreateUserDto): Promise<User> {
    const count = await this.usersRepository.count();
    const user = this.usersRepository.create({
      email: dto.email.toLowerCase(),
      name: dto.name,
      password: await bcrypt.hash(dto.password, 10),
      role: count === 0 ? Role.SUPER_ADMIN : Role.TEAM_MEMBER,
    });
    return this.usersRepository.save(user);
  }

  async createFromOAuth(data: { email: string; name: string }): Promise<User> {
    const count = await this.usersRepository.count();
    const user = this.usersRepository.create({
      email: data.email.toLowerCase(),
      name: data.name,
      password: '',
      role: count === 0 ? Role.SUPER_ADMIN : Role.TEAM_MEMBER,
      isEmailVerified: true,
    });
    return this.usersRepository.save(user);
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({
      where: { email: email.toLowerCase() },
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

  async updateRole(id: string, role: Role): Promise<User> {
    const user = await this.findOneOrFail(id);
    user.role = role;
    return this.usersRepository.save(user);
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
    const user = await this.findById(id);
    if (!user?.hashedRefreshToken) {
      return null;
    }
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const matches = await bcrypt.compare(tokenHash, user.hashedRefreshToken);
    return matches ? user : null;
  }
}


