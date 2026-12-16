import { Test, TestingModule } from '@nestjs/testing';
import { Role } from './enums/role.enum';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

describe('UsersController', () => {
  let controller: UsersController;
  let service: UsersService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [UsersController],
      providers: [
        {
          provide: UsersService,
          useValue: {
            findAll: jest.fn().mockResolvedValue([]),
            findOneOrFail: jest.fn().mockResolvedValue({ id: 'uuid-1', role: Role.TEAM_MEMBER }),
            updateRole: jest.fn().mockResolvedValue({ id: 'uuid-1', role: Role.ADMIN }),
          },
        },
      ],
    }).compile();

    controller = module.get<UsersController>(UsersController);
    service = module.get<UsersService>(UsersService);
  });

  it('should find all users', async () => {
    const result = await controller.findAll();
    expect(result).toEqual([]);
    expect(service.findAll).toHaveBeenCalled();
  });

  it('should find one user by id', async () => {
    const platformOwner = { id: 'owner-1', role: Role.SUPER_ADMIN, teamId: null } as never;
    const result = await controller.findOne(platformOwner, 'uuid-1');
    expect(result).toEqual(expect.objectContaining({ id: 'uuid-1' }));
    expect(service.findOneOrFail).toHaveBeenCalledWith('uuid-1');
  });

  it('should update user role', async () => {
    const result = await controller.updateRole('uuid-1', { role: Role.ADMIN });
    expect(result).toEqual(expect.objectContaining({ role: Role.ADMIN }));
    expect(service.updateRole).toHaveBeenCalledWith('uuid-1', Role.ADMIN);
  });
});

