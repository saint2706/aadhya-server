import { IsIn, IsUUID } from 'class-validator';
import { ACTIVE_LINK_TYPES, type ActiveLinkType } from '../access.constants';

export class CreateAccessLinkDto {
  @IsUUID()
  personId: string;

  @IsUUID()
  relatedPersonId: string;

  @IsIn(ACTIVE_LINK_TYPES)
  relationType: ActiveLinkType;
}
