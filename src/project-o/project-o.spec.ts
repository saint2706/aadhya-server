import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import { BadRequestException, ForbiddenException, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { checkDigit } from '../trajectory/engine/identity';
import { ConsentService } from './consent.service';
import { IdentityService } from './identity.service';
import { ProjectOStubGuardService } from './project-o-guard.service';
import { ProjectOModule } from './project-o.module';
import { type ProjectOConsentService, type ProjectOIdentityService } from './project-o.interfaces';
import { PROJECT_O_CONSENT_SERVICE, PROJECT_O_IDENTITY_SERVICE } from './project-o.tokens';
import { isAllowStubsForRealDataEnabled, isSampleStudent } from './sample-students';

const twinWorksSeed = JSON.parse(
  readFileSync(join(process.cwd(), 'src/data/seed/TwinWorks_Seed.json'), 'utf8'),
);

describe('Project O stubs and guard (D3 / spec 4.4)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.ALLOW_STUBS_FOR_REAL_DATA;
  });

  describe('IdentityService stub', () => {
    it('validates all 12 TwinWorks sample student IDs using URF format + checkDigit and logs "placeholder" without personal data', () => {
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const service = new IdentityService();

      for (const student of twinWorksSeed.students) {
        const res = service.verifyStudentId(student.studentId);
        expect(res).toEqual({ valid: true, stub: true });
      }

      expect(warnSpy).toHaveBeenCalledTimes(12);
      for (const call of warnSpy.mock.calls) {
        const msg = String(call[0]);
        expect(msg.toLowerCase()).toContain('placeholder');
        expect(msg).not.toMatch(/GA-05-DEM/);
      }
    });

    it('rejects malformed IDs and wrong check digits with valid=false, stub=true, and a reason', () => {
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const service = new IdentityService();

      const badFormat = service.verifyStudentId('not-a-valid-id');
      expect(badFormat.valid).toBe(false);
      expect(badFormat.stub).toBe(true);
      expect(badFormat.reason).toMatch(/format/i);

      // Valid format, lowercase rejected
      const lower = service.verifyStudentId('ga-05-dem-00101-4');
      expect(lower.valid).toBe(false);
      expect(lower.stub).toBe(true);
      expect(lower.reason).toMatch(/format/i);

      // Valid format, wrong check digit (GA-05-DEM-00101-4 is valid, so -5 is invalid)
      const badCheck = service.verifyStudentId('GA-05-DEM-00101-5');
      expect(badCheck.valid).toBe(false);
      expect(badCheck.stub).toBe(true);
      expect(badCheck.reason).toMatch(/check digit/i);

      for (const call of warnSpy.mock.calls) {
        expect(String(call[0])).not.toContain('not-a-valid-id');
        expect(String(call[0])).not.toContain('GA-05-DEM-00101-5');
      }
    });
  });

  describe('ConsentService stub', () => {
    it('returns {allowed: true, stub: true} for MATCHING and SHOWING_TO_EMPLOYERS and logs "placeholder" without personal data', () => {
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const service = new ConsentService();

      const matching = service.check('GA-05-DEM-00101-4', 'MATCHING');
      expect(matching).toEqual({ allowed: true, stub: true, scope: 'MATCHING' });

      const employers = service.check('GA-05-DEM-00102-2', 'SHOWING_TO_EMPLOYERS');
      expect(employers).toEqual({ allowed: true, stub: true, scope: 'SHOWING_TO_EMPLOYERS' });

      expect(warnSpy).toHaveBeenCalledTimes(2);
      for (const call of warnSpy.mock.calls) {
        const msg = String(call[0]);
        expect(msg.toLowerCase()).toContain('placeholder');
        expect(msg).not.toMatch(/GA-05-DEM/);
      }
    });

    it('rejects unknown consent scopes', () => {
      const service = new ConsentService();
      expect(() => service.check('GA-05-DEM-00101-4', 'UNKNOWN_SCOPE' as any)).toThrow(
        BadRequestException,
      );
    });
  });

  describe('Sample student detection and ALLOW_STUBS_FOR_REAL_DATA guard', () => {
    it('recognizes seed codes P-01..P-12, demo Project O IDs, and metadata.sample=true', () => {
      for (let i = 1; i <= 12; i += 1) {
        const code = `P-${String(i).padStart(2, '0')}`;
        expect(isSampleStudent({ id: 'uuid-1', username: code })).toBe(true);
        expect(isSampleStudent({ id: 'uuid-1', metadata: { code } })).toBe(true);
        expect(isSampleStudent({ id: 'uuid-1', metadata: { studentCode: code } })).toBe(true);
      }

      expect(isSampleStudent({ id: 'uuid-1', metadata: { code: 'P-13' } })).toBe(false);
      expect(isSampleStudent({ id: 'uuid-1', metadata: { sample: true } })).toBe(true);
      expect(isSampleStudent({ id: 'uuid-1', metadata: { studentId: 'GA-05-DEM-00101-4' } })).toBe(
        true,
      );
      expect(isSampleStudent({ id: 'uuid-1', username: 'real-user', metadata: null })).toBe(false);
    });

    it('defaults ALLOW_STUBS_FOR_REAL_DATA to false and blocks non-sample writes with 403', async () => {
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      expect(isAllowStubsForRealDataEnabled(undefined)).toBe(false);
      expect(isAllowStubsForRealDataEnabled('false')).toBe(false);
      expect(isAllowStubsForRealDataEnabled('true')).toBe(true);

      const guard = new ProjectOStubGuardService(new IdentityService(), new ConsentService());

      // Sample student allowed and flagged idStub/consentStub = true
      const sampleRes = await guard.checkAndGuard(
        { id: 'uuid-sample', metadata: { code: 'P-02', studentId: 'GA-05-DEM-00102-2' } },
        'MATCHING',
      );
      expect(sampleRes).toMatchObject({
        idStub: true,
        consentStub: true,
        isSample: true,
        stubsActive: true,
        scope: 'MATCHING',
      });

      // Real student blocked with 403 ForbiddenException when ALLOW_STUBS_FOR_REAL_DATA is false
      await expect(
        guard.checkAndGuard({ id: 'uuid-real', username: 'ananya', metadata: null }, 'MATCHING'),
      ).rejects.toThrow(ForbiddenException);

      // Invalid studentId format on person metadata throws 400 BadRequestException
      await expect(
        guard.checkAndGuard(
          { id: 'uuid-bad-id', metadata: { sample: true, studentId: 'BAD-ID' } },
          'MATCHING',
        ),
      ).rejects.toThrow(BadRequestException);

      // Real student allowed when ALLOW_STUBS_FOR_REAL_DATA=true
      process.env.ALLOW_STUBS_FOR_REAL_DATA = 'true';
      const overrideRes = await guard.checkAndGuard(
        { id: 'uuid-real', username: 'ananya', metadata: null },
        'SHOWING_TO_EMPLOYERS',
      );
      expect(overrideRes).toMatchObject({
        idStub: true,
        consentStub: true,
        isSample: false,
        stubsActive: true,
        scope: 'SHOWING_TO_EMPLOYERS',
      });
    });

    it('supports swapping Nest provider tokens for a real non-stub Project O implementation', async () => {
      const realIdentity: ProjectOIdentityService = {
        isStub: false,
        verifyStudentId: jest.fn(async () => ({ valid: true, stub: false })),
      };
      const realConsent: ProjectOConsentService = {
        isStub: false,
        check: jest.fn(async (_id, scope) => ({
          allowed: scope === 'MATCHING',
          stub: false,
          scope,
          reason: scope === 'MATCHING' ? undefined : 'No employer consent',
        })),
      };

      const moduleRef = await Test.createTestingModule({
        imports: [ProjectOModule],
      })
        .overrideProvider(PROJECT_O_IDENTITY_SERVICE)
        .useValue(realIdentity)
        .overrideProvider(PROJECT_O_CONSENT_SERVICE)
        .useValue(realConsent)
        .compile();

      const guard = moduleRef.get(ProjectOStubGuardService);
      const nonSampleBody = 'GA-05-SCH-00001';
      const nonSampleStudentId = `${nonSampleBody}-${checkDigit(nonSampleBody)}`;

      // Real student passes without ALLOW_STUBS_FOR_REAL_DATA because real services are not stubs
      const res = await guard.checkAndGuard(
        { id: 'uuid-real', username: 'real-student', metadata: { studentId: nonSampleStudentId } },
        'MATCHING',
      );
      expect(res).toMatchObject({
        idStub: false,
        consentStub: false,
        isSample: false,
        stubsActive: false,
      });

      // Denied consent scope throws 403
      await expect(
        guard.checkAndGuard(
          {
            id: 'uuid-real',
            username: 'real-student',
            metadata: { studentId: nonSampleStudentId },
          },
          'SHOWING_TO_EMPLOYERS',
        ),
      ).rejects.toThrow(ForbiddenException);

      await moduleRef.close();
    });
  });
});
