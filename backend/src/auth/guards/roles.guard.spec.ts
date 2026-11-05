import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/enums/role.enum';
import { IS_PUBLIC_KEY, ROLES_KEY } from '../auth.constants';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: Reflector;

  beforeEach(() => {
    reflector = new Reflector();
    guard = new RolesGuard(reflector);
  });

  const createMockContext = (
    user?: Partial<User>,
    isPublic = false,
    requiredRoles?: Role[],
  ): ExecutionContext => {
    jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
      if (key === IS_PUBLIC_KEY) return isPublic;
      if (key === ROLES_KEY) return requiredRoles;
      return undefined;
    });

    return {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
    } as unknown as ExecutionContext;
  };

  it('should allow access if endpoint is marked as public', () => {
    const context = createMockContext(undefined, true);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('should allow access if no roles are required', () => {
    const user = { role: Role.TEAM_MEMBER } as User;
    const context = createMockContext(user, false, undefined);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('should throw ForbiddenException if user is not present on request', () => {
    const context = createMockContext(undefined, false, [Role.ADMIN]);
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  describe('Super Admin role', () => {
    const superAdmin = { role: Role.SUPER_ADMIN } as User;

    it('should grant access to super_admin routes', () => {
      const context = createMockContext(superAdmin, false, [Role.SUPER_ADMIN]);
      expect(guard.canActivate(context)).toBe(true);
    });

    it('should grant access to admin routes (controlling whole system)', () => {
      const context = createMockContext(superAdmin, false, [Role.ADMIN]);
      expect(guard.canActivate(context)).toBe(true);
    });

    it('should grant access to team_member routes', () => {
      const context = createMockContext(superAdmin, false, [Role.TEAM_MEMBER]);
      expect(guard.canActivate(context)).toBe(true);
    });
  });

  describe('Admin role', () => {
    const admin = { role: Role.ADMIN } as User;

    it('should deny access to super_admin routes', () => {
      const context = createMockContext(admin, false, [Role.SUPER_ADMIN]);
      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    });

    it('should grant access to admin routes', () => {
      const context = createMockContext(admin, false, [Role.ADMIN]);
      expect(guard.canActivate(context)).toBe(true);
    });

    it('should grant access to team_member routes via hierarchy', () => {
      const context = createMockContext(admin, false, [Role.TEAM_MEMBER]);
      expect(guard.canActivate(context)).toBe(true);
    });
  });

  describe('Team Member role', () => {
    const member = { role: Role.TEAM_MEMBER } as User;

    it('should deny access to super_admin routes', () => {
      const context = createMockContext(member, false, [Role.SUPER_ADMIN]);
      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    });

    it('should deny access to admin routes', () => {
      const context = createMockContext(member, false, [Role.ADMIN]);
      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    });

    it('should grant access to team_member routes', () => {
      const context = createMockContext(member, false, [Role.TEAM_MEMBER]);
      expect(guard.canActivate(context)).toBe(true);
    });
  });
});

