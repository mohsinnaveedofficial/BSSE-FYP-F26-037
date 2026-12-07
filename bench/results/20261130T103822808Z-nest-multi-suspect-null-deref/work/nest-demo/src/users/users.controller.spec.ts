import { NotFoundException } from '@nestjs/common';
import { UsersController } from './users.controller';

describe('UsersController', () => {
  let controller: UsersController;

  beforeEach(() => {
    controller = new UsersController();
  });

  it('lists all users', () => {
    const result = controller.list();
    expect(result.total).toBe(4);
    expect(result.data).toHaveLength(4);
  });

  it('returns user u1', () => {
    const user = controller.findOne('u1');
    expect(user.id).toBe('u1');
    expect(user.name).toBe('Alice Smith');
  });

  it('throws NotFoundException for unknown user', () => {
    expect(() => controller.findOne('u-missing')).toThrow(NotFoundException);
  });
});

// Covers 200 and 404 branches.
