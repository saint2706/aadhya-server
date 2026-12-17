import { IsBoolean, IsIn, IsInt, IsOptional, IsUUID, Min, Max } from 'class-validator';
import type { RespondentRole } from '../../scoring/types';

const VALID_RESPONDENT_ROLES: ReadonlyArray<RespondentRole> = [
  'TEACHER',
  'PARENT',
  'FACILITATOR',
  'STUDENT',
];

export class SubmitAnswerDto {
  @IsUUID()
  activityId: string;

  @IsInt()
  @Min(1)
  @Max(10)
  optionValue: number;

  @IsInt()
  @Min(0)
  @IsOptional()
  timeSpentSeconds?: number;

  @IsOptional()
  @IsIn(VALID_RESPONDENT_ROLES)
  respondentRole?: RespondentRole;

  @IsOptional()
  @IsUUID()
  personId?: string;

  @IsOptional()
  @IsUUID()
  observerId?: string;

  @IsOptional()
  @IsBoolean()
  profileHidden?: boolean;
}
