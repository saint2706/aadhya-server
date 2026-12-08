import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
} from 'class-validator';
import { validateStudentId } from '../project-o.service';

export const LENS_RESPONDENT_ROLES = ['SELF', 'TEACHER', 'PARENT', 'FACILITATOR'] as const;
export type LensRespondentRole = (typeof LENS_RESPONDENT_ROLES)[number];

export const LENS_LANGUAGES = ['en', 'mr', 'kok'] as const;
export type LensLanguageCode = (typeof LENS_LANGUAGES)[number];

export const LENS_NEP_STAGES = [
  'Foundational',
  'Preparatory',
  'Middle',
  'Secondary',
  'Post-Secondary',
] as const;
export type LensNepStage = (typeof LENS_NEP_STAGES)[number];

const trimValue = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const trimUpperValue = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export function mapUiLocaleToLensLanguage(locale?: string): LensLanguageCode {
  if (!locale || typeof locale !== 'string') {
    return 'en';
  }
  const normalized = locale.trim().toLowerCase().split(/[-_]/)[0];
  if (normalized === 'mr') {
    return 'mr';
  }
  if (normalized === 'kok') {
    return 'kok';
  }
  return 'en';
}

export function IsValidStudentId(validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) => {
    registerDecorator({
      name: 'isValidStudentId',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return typeof value === 'string' && validateStudentId(value).ok;
        },
        defaultMessage(args: ValidationArguments) {
          if (typeof args.value !== 'string') {
            return `${args.property} must match STATE-RTO-SCHOOL-SERIAL-CHECK`;
          }
          const res = validateStudentId(args.value);
          return res.errors.join('; ') || `${args.property} is invalid`;
        },
      },
    });
  };
}

export class StartLensAssessmentDto {
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  instrumentCode: string;

  @IsUUID()
  subjectPersonId: string;

  @IsOptional()
  @Transform(trimUpperValue)
  @IsString()
  @IsValidStudentId()
  subjectStudentId?: string;

  @Transform(trimUpperValue)
  @IsIn(LENS_RESPONDENT_ROLES)
  respondentRole: LensRespondentRole;

  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  @MaxLength(16)
  observerCode: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsIn(LENS_LANGUAGES)
  language?: LensLanguageCode = 'en';

  @IsOptional()
  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  schoolName?: string;

  @IsOptional()
  @Transform(trimValue)
  @IsIn(LENS_NEP_STAGES)
  nepStage?: LensNepStage;
}

export class SubmitLensAnswerDto {
  @IsUUID()
  assessmentId: string;

  @Transform(trimValue)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  itemKey: string;

  @IsOptional()
  @IsUUID()
  activityId?: string;

  @IsInt()
  @Min(1)
  @Max(5)
  responseCode: number;
}

export class CompleteLensAssessmentDto {
  @IsUUID()
  assessmentId: string;
}
