import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { TokenEncryptionService } from '../common/crypto/token-encryption.service';
import { User } from './entities/user.entity';
import { Role } from './enums/role.enum';
import { UsersService } from './users.service';

describe('UsersService', () => {
  let service: UsersService;
  let mockRepo: any;

  beforeEach(async () => {
    mockRepo = {
      count: jest.fn(),
      create: jest.fn((data) => ({ ...data, id: 'user-uuid' })),
      save: jest.fn((user) => Promise.resolve(user)),
      findOne: jest.fn(),
      find: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getRepositoryToken(User),
          useValue: mockRepo,
        },
        {
          provide: TokenEncryptionService,
          useValue: {
            encrypt: jest.fn((value: string) => `enc:${value}`),
            decrypt: jest.fn((value: string) => value.replace(/^enc:/, '')),
          },
        },
      ],
    }).compile();

    // The auth lookups use query builders that add the hash columns. Delegate them to findOne.
    mockRepo.createQueryBuilder = jest.fn(() => {
      const qb: any = {
        addSelect: jest.fn(() => qb),
        where: jest.fn(() => qb),
        getOne: jest.fn(() => mockRepo.findOne()),
      };
      return qb;
    });
    service = module.get<UsersService>(UsersService);
  });

  it('should assign SUPER_ADMIN to the very first user created', async () => {
    mockRepo.count.mockResolvedValue(0);

    const user = await service.create({
      email: 'super@test.com',
      password: 'password123',
      name: 'Super Admin',
    });

    expect(user.role).toBe(Role.SUPER_ADMIN);
    expect(mockRepo.save).toHaveBeenCalled();
  });

  it('makes later self-signups ADMIN of their own team (members come from invites)', async () => {
    mockRepo.count.mockResolvedValue(1);

    const user = await service.create({
      email: 'founder@test.com',
      password: 'password123',
      name: 'Founder',
    });

    expect(user.role).toBe(Role.ADMIN);
  });

  it('creates invited users as verified members of the inviting team', async () => {
    const user = await service.createInvited({
      email: 'Member@Test.com',
      password: 'password123',
      name: 'Team Member',
      teamId: 'team-1',
      role: Role.TEAM_MEMBER,
    });

    expect(user).toMatchObject({
      email: 'member@test.com',
      role: Role.TEAM_MEMBER,
      teamId: 'team-1',
      isEmailVerified: true,
    });
    expect(user.password).not.toBe('password123');
  });

  it('should hash and store refresh token in database', async () => {
    await service.setRefreshToken('user-uuid', 'refresh-token-123');

    expect(mockRepo.update).toHaveBeenCalledWith(
      'user-uuid',
      expect.objectContaining({
        hashedRefreshToken: expect.any(String),
      }),
    );
  });

  it('should clear refresh token when token is null', async () => {
    await service.setRefreshToken('user-uuid', null);

    expect(mockRepo.update).toHaveBeenCalledWith('user-uuid', {
      hashedRefreshToken: null,
    });
  });

  it('should validate valid refresh token against hashed database value', async () => {
    const rawToken = 'valid-token';
    const hashed = await bcrypt.hash(
      crypto.createHash('sha256').update(rawToken).digest('hex'),
      10,
    );
    mockRepo.findOne.mockResolvedValue({
      id: 'user-uuid',
      email: 'user@test.com',
      hashedRefreshToken: hashed,
    });

    const result = await service.validateRefreshToken('user-uuid', rawToken);
    expect(result).not.toBeNull();
    expect(result?.id).toBe('user-uuid');
  });

  it('encrypts GitHub access tokens before storing them', async () => {
    await service.setGithubAccessToken('user-uuid', 'gho_raw_token');

    expect(mockRepo.update).toHaveBeenCalledWith('user-uuid', {
      githubAccessTokenEncrypted: 'enc:gho_raw_token',
    });
  });

  it('decrypts stored GitHub access tokens on read', async () => {
    mockRepo.findOne.mockResolvedValue({
      id: 'user-uuid',
      githubAccessTokenEncrypted: 'enc:gho_raw_token',
    });

    const token = await service.getGithubAccessToken('user-uuid');
    expect(token).toBe('gho_raw_token');
  });

  it('should return null if refresh token does not match', async () => {
    const hashed = await bcrypt.hash('different-token', 10);
    mockRepo.findOne.mockResolvedValue({
      id: 'user-uuid',
      hashedRefreshToken: hashed,
    });

    const result = await service.validateRefreshToken('user-uuid', 'wrong-token');
    expect(result).toBeNull();
  });
});

