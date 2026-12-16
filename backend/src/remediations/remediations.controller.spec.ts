import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from '../auth/guards/roles.guard';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/enums/role.enum';
import { RemediationsController } from './remediations.controller';

/** Runs the real RolesGuard against the controller's route metadata. */
function guardFor(handler: keyof RemediationsController, user: Partial<User>) {
  const guard = new RolesGuard(new Reflector());
  const context = {
    getHandler: () => RemediationsController.prototype[handler],
    getClass: () => RemediationsController,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
  return () => guard.canActivate(context);
}

describe('remediation role checks', () => {
  const member = { id: 'm', role: Role.TEAM_MEMBER } as Partial<User>;
  const admin = { id: 'a', role: Role.ADMIN } as Partial<User>;
  const superAdmin = { id: 's', role: Role.SUPER_ADMIN } as Partial<User>;

  it.each(['approve', 'reject'] as const)('a member cannot %s', (handler) => {
    expect(guardFor(handler, member)).toThrow(ForbiddenException);
  });

  it.each(['approve', 'reject'] as const)('an admin and a super admin can %s', (handler) => {
    expect(guardFor(handler, admin)()).toBe(true);
    expect(guardFor(handler, superAdmin)()).toBe(true);
  });

  it('a member can still request a rollback (no role restriction on request)', () => {
    expect(guardFor('request', member)()).toBe(true);
  });

  it('listing approvals is open to every signed-in user (scoped by project ownership in the service)', () => {
    expect(guardFor('listApprovals', member)()).toBe(true);
  });
});
