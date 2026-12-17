import { SetMetadata } from '@nestjs/common';
import type { PermissionAction } from './access.constants';

export const REQUIRE_PERMISSION_KEY = 'require_permission';

export interface RequirePermissionOptions {
  /**
   * Where to extract target personId from the HTTP request.
   * Defaults to 'auto' (checks params[field], then body[field], then query[field]).
   */
  personIdSource?: 'params' | 'body' | 'query' | 'auto';
  /**
   * Property name containing the target personId. Defaults to 'personId'.
   */
  personIdField?: string;
  /**
   * When true, allows access if targetPersonId === authenticated user.id,
   * even if the role's matrix scope is NONE (used e.g. for score.history.read OR self).
   */
  allowSelf?: boolean;
  /**
   * When true and no personId is supplied in the request, treats user.id as targetPersonId
   * (used e.g. for POST /responses/submit-answer where personId is optional).
   */
  defaultToSelfIfMissing?: boolean;
}

export interface RequirePermissionMetadata extends RequirePermissionOptions {
  action: PermissionAction;
}

export const RequirePermission = (
  action: PermissionAction,
  options: RequirePermissionOptions = {},
) =>
  SetMetadata(REQUIRE_PERMISSION_KEY, {
    action,
    ...options,
  } as RequirePermissionMetadata);
