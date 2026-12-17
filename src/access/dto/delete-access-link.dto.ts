import { IsBoolean, IsIn, IsOptional, IsUUID } from 'class-validator';
import {
  ACTIVE_LINK_TYPES,
  LINK_TYPES,
  PERMISSION_ACTIONS,
  type ActiveLinkType,
  type LinkType,
  type PermissionAction,
} from '../access.constants';

export class DeleteAccessLinkDto {
  @IsOptional()
  @IsUUID()
  id?: string;

  @IsOptional()
  @IsUUID()
  personId?: string;

  @IsOptional()
  @IsUUID()
  relatedPersonId?: string;

  @IsOptional()
  @IsIn(ACTIVE_LINK_TYPES)
  relationType?: ActiveLinkType;
}

export class UpdateLinkTypePermissionDto {
  @IsIn(LINK_TYPES)
  linkType: LinkType;

  @IsIn(PERMISSION_ACTIONS)
  action: PermissionAction;

  @IsBoolean()
  active: boolean;
}
