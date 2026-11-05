import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { User } from '../../users/entities/user.entity';
import { Role } from '../../users/enums/role.enum';
import { IS_PUBLIC_KEY, ROLES_KEY } from '../auth.constants';

const ROLE_RANK: Record<Role, number> = {
  [Role.SUPER_ADMIN]: 3,
  [Role.ADMIN]: 2,
  [Role.TEAM_MEMBER]: 1,
};

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles?.length) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest<{ user?: User }>();

    const minRequired = Math.min(...requiredRoles.map((r) => ROLE_RANK[r]));
    const userRank = user ? (ROLE_RANK[user.role] ?? 0) : 0;

    if (!user || userRank < minRequired) {
      throw new ForbiddenException('Insufficient role');
    }
    return true;
  }
}
