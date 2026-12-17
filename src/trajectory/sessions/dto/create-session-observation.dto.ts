import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidateNested,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  type ValidationArguments,
} from 'class-validator';
import { INTELLIGENCE_KEYS } from '../../../constants/intelligence.constants';
import type { RespondentRole } from '../../../scoring';
import {
  getDefaultTrajectorySessions,
  isValidSessionCode,
  isValidSessionRole,
  parseSessionDateUtc,
} from '../session-roles';

const VALID_RESPONDENT_ROLES: RespondentRole[] = ['TEACHER', 'PARENT', 'FACILITATOR', 'STUDENT'];

@ValidatorConstraint({ name: 'isValidSessionDate', async: false })
export class IsValidSessionDateConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string') {
      return false;
    }
    try {
      parseSessionDateUtc(value);
      return true;
    } catch {
      return false;
    }
  }

  defaultMessage(): string {
    return 'sessionDate must be a valid ISO date string (YYYY-MM-DD)';
  }
}

@ValidatorConstraint({ name: 'isTrajectorySessionCode', async: false })
export class IsTrajectorySessionCodeConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string') {
      return false;
    }
    return isValidSessionCode(getDefaultTrajectorySessions(), value);
  }

  defaultMessage(args: ValidationArguments): string {
    return `Unknown sessionCode "${String(args.value)}" in Trajectory seed`;
  }
}

@ValidatorConstraint({ name: 'isTrajectorySessionRole', async: false })
export class IsTrajectorySessionRoleConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    if (typeof value !== 'string') {
      return false;
    }
    const dto = args.object as { sessionCode?: string };
    if (!dto?.sessionCode || typeof dto.sessionCode !== 'string') {
      return false;
    }
    return isValidSessionRole(getDefaultTrajectorySessions(), dto.sessionCode, value);
  }

  defaultMessage(args: ValidationArguments): string {
    const dto = args.object as { sessionCode?: string };
    return `Unknown role "${String(args.value)}" for session "${String(dto?.sessionCode ?? '')}" in Trajectory seed`;
  }
}

@ValidatorConstraint({ name: 'hasAtLeastOneObservationScore', async: false })
export class HasAtLeastOneObservationScoreConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    const scores = value as Record<string, unknown>;
    return INTELLIGENCE_KEYS.some((key) => scores[key] !== undefined && scores[key] !== null);
  }

  defaultMessage(): string {
    return 'scores must contain at least one non-null intelligence score (0-3)';
  }
}

export class ObservationScoresDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3)
  spa?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3)
  kin?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3)
  log?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3)
  lin?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3)
  mus?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3)
  inter?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3)
  intra?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3)
  nat?: number | null;
}

export class CreateSessionObservationDto {
  @IsUUID()
  personId: string;

  @IsString()
  @IsNotEmpty()
  @Validate(IsValidSessionDateConstraint)
  sessionDate: string;

  @IsString()
  @IsNotEmpty()
  @Validate(IsTrajectorySessionCodeConstraint)
  sessionCode: string;

  @IsString()
  @IsNotEmpty()
  @Validate(IsTrajectorySessionRoleConstraint)
  role: string;

  @IsOptional()
  @IsUUID()
  observerId?: string;

  @IsBoolean()
  profileHidden: boolean;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => ObservationScoresDto)
  @Validate(HasAtLeastOneObservationScoreConstraint)
  scores: ObservationScoresDto;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;

  @IsOptional()
  @IsIn(VALID_RESPONDENT_ROLES)
  respondentRole?: RespondentRole;
}
