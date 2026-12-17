import { Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { normalizeUserRole } from '../access/access.constants';
import { ROLES_KEY } from './roles.decorator';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest();
    const userRole = normalizeUserRole(user?.role) ?? user?.role;
    if (!userRole) {
      return false;
    }
    const normalizedRequired = requiredRoles.map((r) => normalizeUserRole(r) ?? r);
    return normalizedRequired.includes(userRole);
  }
}
