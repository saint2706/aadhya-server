import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AccessService } from './access.service';
import {
  REQUIRE_PERMISSION_KEY,
  type RequirePermissionMetadata,
} from './require-permission.decorator';

function extractTargetPersonId(
  request: Record<string, any>,
  metadata: RequirePermissionMetadata,
): string | null {
  const field = metadata.personIdField ?? 'personId';
  const source = metadata.personIdSource ?? 'auto';

  const pick = (container: Record<string, unknown> | undefined): string | null => {
    const raw = container?.[field];
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : null;
  };

  if (source === 'params') {
    return pick(request.params);
  }
  if (source === 'body') {
    return pick(request.body);
  }
  if (source === 'query') {
    return pick(request.query);
  }

  return pick(request.params) ?? pick(request.body) ?? pick(request.query);
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly accessService: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const metadata = this.reflector.getAllAndOverride<RequirePermissionMetadata | undefined>(
      REQUIRE_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    // Default deny when PermissionsGuard is applied without @RequirePermission metadata
    if (!metadata || !metadata.action) {
      throw new ForbiddenException('Permission metadata missing (default deny)');
    }

    const request = context.switchToHttp().getRequest();
    const user = request?.user;
    const userId: string | null =
      typeof user?.id === 'string' && user.id.length > 0
        ? user.id
        : typeof user?.sub === 'string' && user.sub.length > 0
          ? user.sub
          : null;

    if (!userId) {
      throw new ForbiddenException('Authenticated user identity missing');
    }

    let targetPersonId = extractTargetPersonId(request, metadata);
    if (!targetPersonId && metadata.defaultToSelfIfMissing) {
      targetPersonId = userId;
    }

    const decision = await this.accessService.checkAccess({
      userId,
      role: user?.role,
      action: metadata.action,
      targetPersonId,
      allowSelf: metadata.allowSelf,
    });

    if (!decision.allowed) {
      throw new ForbiddenException(decision.reason ?? 'Insufficient permissions');
    }

    request.accessDecision = decision;
    return true;
  }
}
