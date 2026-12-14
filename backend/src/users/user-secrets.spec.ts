import * as bcrypt from 'bcrypt';
import { instanceToPlain } from 'class-transformer';
import { getMetadataArgsStorage } from 'typeorm';
import { TokenEncryptionService } from '../common/crypto/token-encryption.service';
import { User } from './entities/user.entity';
import { Role } from './enums/role.enum';
import { UsersService } from './users.service';

/** Secret columns must not load with a default query, and must not serialize. */
describe('user secret columns', () => {
  const columnOptions = (name: string) =>
    getMetadataArgsStorage().columns.find((c) => c.target === User && c.propertyName === name)?.options;

  it('does not select the password hash by default', () => {
    expect(columnOptions('password')?.select).toBe(false);
  });

  it('does not select the refresh token hash by default', () => {
    expect(columnOptions('hashedRefreshToken')?.select).toBe(false);
  });

  it('keeps secrets out of the serialized user (GET /users shape)', () => {
    const user = Object.assign(new User(), {
      id: 'u1',
      email: 'a@example.test',
      name: 'A',
      role: Role.ADMIN,
      password: '$2b$10$hashhashhashhashhashhashhashhashhashhashhashhashhash',
      hashedRefreshToken: 'refresh-hash',
    });
    const plain = instanceToPlain(user) as Record<string, unknown>;
    expect(plain).not.toHaveProperty('password');
    expect(plain).not.toHaveProperty('hashedRefreshToken');
    expect(plain).toMatchObject({ id: 'u1', email: 'a@example.test', role: Role.ADMIN });
  });
});

/** The auth paths still get the hashes they need, through explicit selects. */
describe('auth paths after select: false', () => {
  function build(stored: Partial<User> | null) {
    const qbCalls: string[] = [];
    const qb: any = {
      addSelect: jest.fn((column: string) => {
        qbCalls.push(column);
        return qb;
      }),
      where: jest.fn(() => qb),
      getOne: jest.fn(async () => stored),
    };
    const repo = {
      createQueryBuilder: jest.fn(() => qb),
      findOne: jest.fn(async () => stored),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      save: jest.fn(async (u) => u),
    };
    const service = new UsersService(repo as never, { encrypt: jest.fn(), decrypt: jest.fn() } as unknown as TokenEncryptionService);
    return { service, repo, qbCalls };
  }

  it('login lookup selects the password hash, so bcrypt can compare it', async () => {
    const hash = await bcrypt.hash('correct horse', 4);
    const { service, qbCalls } = build({ id: 'u1', email: 'a@example.test', password: hash } as Partial<User>);

    const user = await service.findByEmail('A@Example.test');

    expect(qbCalls).toContain('user.password');
    expect(await bcrypt.compare('correct horse', user!.password)).toBe(true);
  });

  it('refresh check selects the stored token hash and accepts the matching token', async () => {
    const raw = 'refresh-token-value';
    const { service, repo } = build(null);
    await service.setRefreshToken('u1', raw);
    const storedHash = repo.update.mock.calls[0][1].hashedRefreshToken as string;
    // The raw token is never stored: only the bcrypt of its SHA-256.
    expect(storedHash).not.toContain(raw);

    const { service: service2, qbCalls } = build({ id: 'u1', hashedRefreshToken: storedHash } as Partial<User>);
    const user = await service2.validateRefreshToken('u1', raw);

    expect(qbCalls).toContain('user.hashedRefreshToken');
    expect(user?.id).toBe('u1');
  });

  it('refresh check rejects a token that does not match', async () => {
    const { service } = build({ id: 'u1', hashedRefreshToken: await bcrypt.hash('x', 4) } as Partial<User>);
    expect(await service.validateRefreshToken('u1', 'other')).toBeNull();
  });
});

