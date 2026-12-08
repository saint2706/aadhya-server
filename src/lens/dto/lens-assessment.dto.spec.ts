import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { checkDigit } from '../project-o.service';
import {
  CompleteLensAssessmentDto,
  StartLensAssessmentDto,
  SubmitLensAnswerDto,
  mapUiLocaleToLensLanguage,
} from './lens-assessment.dto';

describe('Lens DTO ValidationPipe & Locale Mapping', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const validPersonUuid = '550e8400-e29b-41d4-a716-446655440000';
  const validAssessmentUuid = '660e8400-e29b-41d4-a716-446655440001';

  it('accepts valid StartLensAssessmentDto and trims/uppercases inputs', async () => {
    const dto = await pipe.transform(
      {
        instrumentCode: '  EBA_OBS  ',
        subjectPersonId: validPersonUuid,
        subjectStudentId: '  ga-05-dem-00107-1  ',
        respondentRole: 'teacher',
        observerCode: '  T-A  ',
        language: 'en',
        schoolName: '  Demo School  ',
        nepStage: 'Secondary',
      },
      { type: 'body', metatype: StartLensAssessmentDto },
    );

    expect(dto.instrumentCode).toBe('EBA_OBS');
    expect(dto.subjectStudentId).toBe('GA-05-DEM-00107-1');
    expect(dto.respondentRole).toBe('TEACHER');
    expect(dto.observerCode).toBe('T-A');
    expect(dto.schoolName).toBe('Demo School');
  });

  it('rejects invalid enum, non-UUID, whitespace observerCode/schoolName, bad Luhn, and 00000 serial', async () => {
    await expect(
      pipe.transform(
        {
          instrumentCode: 'EBA_OBS',
          subjectPersonId: 'not-a-uuid',
          respondentRole: 'TEACHER',
          observerCode: 'T-A',
        },
        { type: 'body', metatype: StartLensAssessmentDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          instrumentCode: 'EBA_OBS',
          subjectPersonId: validPersonUuid,
          respondentRole: 'UNKNOWN_ROLE',
          observerCode: 'T-A',
        },
        { type: 'body', metatype: StartLensAssessmentDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          instrumentCode: 'EBA_OBS',
          subjectPersonId: validPersonUuid,
          respondentRole: 'TEACHER',
          observerCode: '   ',
        },
        { type: 'body', metatype: StartLensAssessmentDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          instrumentCode: 'EBA_OBS',
          subjectPersonId: validPersonUuid,
          respondentRole: 'TEACHER',
          observerCode: 'T-A',
          schoolName: '   ',
        },
        { type: 'body', metatype: StartLensAssessmentDto },
      ),
    ).rejects.toThrow(BadRequestException);

    const zeroSerial = `GA-05-DEM-00000-${checkDigit('GA-05-DEM-00000')}`;
    await expect(
      pipe.transform(
        {
          instrumentCode: 'EBA_OBS',
          subjectPersonId: validPersonUuid,
          subjectStudentId: zeroSerial,
          respondentRole: 'TEACHER',
          observerCode: 'T-A',
        },
        { type: 'body', metatype: StartLensAssessmentDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          instrumentCode: 'EBA_OBS',
          subjectPersonId: validPersonUuid,
          subjectStudentId: 'GA-05-DEM-00107-9',
          respondentRole: 'TEACHER',
          observerCode: 'T-A',
        },
        { type: 'body', metatype: StartLensAssessmentDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          instrumentCode: 'EBA_OBS',
          subjectPersonId: validPersonUuid,
          respondentRole: 'TEACHER',
          observerCode: 'T-A',
          language: 'es',
        },
        { type: 'body', metatype: StartLensAssessmentDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('validates SubmitLensAnswerDto and CompleteLensAssessmentDto strictly', async () => {
    await expect(
      pipe.transform(
        {
          assessmentId: validAssessmentUuid,
          itemKey: 'EBA_L_1',
          responseCode: true,
        },
        { type: 'body', metatype: SubmitLensAnswerDto },
      ),
    ).rejects.toThrow(BadRequestException);

    await expect(
      pipe.transform(
        {
          assessmentId: validAssessmentUuid,
          itemKey: 'EBA_L_1',
          responseCode: 3,
          extraField: 'forbidden',
        },
        { type: 'body', metatype: SubmitLensAnswerDto },
      ),
    ).rejects.toThrow(BadRequestException);

    const completeDto = await pipe.transform(
      { assessmentId: validAssessmentUuid },
      { type: 'body', metatype: CompleteLensAssessmentDto },
    );
    expect(completeDto.assessmentId).toBe(validAssessmentUuid);
  });

  it('maps UI locales (en, es, fr, hi -> en; mr -> mr; kok -> kok)', () => {
    expect(mapUiLocaleToLensLanguage('en')).toBe('en');
    expect(mapUiLocaleToLensLanguage('es')).toBe('en');
    expect(mapUiLocaleToLensLanguage('fr')).toBe('en');
    expect(mapUiLocaleToLensLanguage('hi')).toBe('en');
    expect(mapUiLocaleToLensLanguage('mr-IN')).toBe('mr');
    expect(mapUiLocaleToLensLanguage('kok')).toBe('kok');
  });
});
