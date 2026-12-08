import { ForbiddenException } from '@nestjs/common';
import {
  ConsentRequiredError,
  ProjectOService,
  assertAssessmentConsent,
  checkDigit,
  computeStages,
  parseStudentId,
  validateStudentId,
} from './project-o.service';

describe('ProjectOService', () => {
  const service = new ProjectOService();

  it('validates Luhn check digit, trim/uppercase normalization, and 00000 serial rejection', () => {
    expect(checkDigit('GA-05-DEM-00107')).toBe('1');
    expect(validateStudentId('  ga-05-dem-00107-1  ').ok).toBe(true);
    expect(parseStudentId('GA-05-DEM-00107-1')).toEqual({
      state: 'GA',
      rto: 'GA-05',
      school: 'DEM',
      serial: 107,
      check: '1',
    });

    const zeroSerialBody = 'GA-05-DEM-00000';
    const zeroSerialWithValidLuhn = `${zeroSerialBody}-${checkDigit(zeroSerialBody)}`;
    const zeroCheck = validateStudentId(zeroSerialWithValidLuhn);
    expect(zeroCheck.ok).toBe(false);
    expect(zeroCheck.errors).toContain('Serial 00000 is never issued');

    expect(validateStudentId('GA-05-DEM-00107-9').ok).toBe(false);
    expect(validateStudentId('INVALID').ok).toBe(false);
  });

  it('computes NEP and livelihood stages across all cutoffs', () => {
    expect(computeStages(2020, 2026)).toEqual({
      age: 6,
      nepStage: 'Foundational',
      livelihoodStage: 'young',
    });
    expect(computeStages(2016, 2026)).toEqual({
      age: 10,
      nepStage: 'Preparatory',
      livelihoodStage: 'young',
    });
    expect(computeStages(2013, 2026)).toEqual({
      age: 13,
      nepStage: 'Middle',
      livelihoodStage: 'young',
    });
    expect(computeStages(2010, 2026)).toEqual({
      age: 16,
      nepStage: 'Secondary',
      livelihoodStage: 'getting_ready',
    });
    expect(computeStages(2007, 2026)).toEqual({
      age: 19,
      nepStage: 'Post-Secondary',
      livelihoodStage: 'ready',
    });
  });

  it('enforces active consent, throws ForbiddenException 403, and blocks DEM sample bypass for real IDs or production', () => {
    expect(
      service.assertAssessmentConsent({
        studentId: 'GA-05-DEM-00107-1',
        sample: true,
      }),
    ).toEqual({ allowed: true, isSample: true });

    const realLvpId = `GA-05-LVP-00001-${checkDigit('GA-05-LVP-00001')}`;
    expect(
      assertAssessmentConsent({
        studentId: realLvpId,
        scopes: ['ASSESSMENT'],
      }),
    ).toEqual({ allowed: true, isSample: false });

    // Real student ID must NOT bypass consent even if record.school === 'DEM' and sample === true
    expect(() =>
      assertAssessmentConsent({
        studentId: realLvpId,
        school: 'DEM',
        sample: true,
      }),
    ).toThrow(ConsentRequiredError);

    // Sample DEM bypass disabled when allowSampleBypass is false (production guard)
    expect(() =>
      assertAssessmentConsent(
        { studentId: 'GA-05-DEM-00107-1', sample: true },
        { allowSampleBypass: false },
      ),
    ).toThrow(ConsentRequiredError);

    // Null record, missing scopes, past withdrawal, and malformed withdrawal date throw ForbiddenException
    expect(() => assertAssessmentConsent(null)).toThrow(ForbiddenException);
    expect(() => assertAssessmentConsent({ studentId: realLvpId, scopes: [] })).toThrow(
      ConsentRequiredError,
    );
    expect(() =>
      assertAssessmentConsent({
        studentId: realLvpId,
        scopes: ['ASSESSMENT'],
        withdrawnAt: '2026-11-28T10:00:00Z',
      }),
    ).toThrow(ConsentRequiredError);
    expect(() =>
      assertAssessmentConsent({
        studentId: realLvpId,
        scopes: ['ASSESSMENT'],
        withdrawnAt: 'not-a-valid-date',
      }),
    ).toThrow(ConsentRequiredError);
  });
});
