import 'reflect-metadata';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ForbiddenException, Logger } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { createAccessHarness } from '../access/permissions.guard.spec';
import { INTELLIGENCE_KEYS, toLegacyIntelligenceKey } from '../constants/intelligence.constants';
import type { Intelligence } from '../entities/intelligence.entity';
import type { Person } from '../entities/person.entity';
import type { Physical } from '../entities/physical.entity';
import type { Role } from '../entities/role.entity';
import type { Support } from '../entities/support.entity';
import { LensController } from '../lens/lens.controller';
import { LensService } from '../lens/lens.service';
import { IdentityService } from '../project-o/identity.service';
import { ProjectOStubGuardService } from '../project-o/project-o-guard.service';
import { DEFAULT_SCORING_SETTINGS } from '../scoring';
import type { SettingsService } from '../settings/settings.service';
import { TwinWorksController } from '../twinworks/twinworks.controller';
import { validateTwinWorksSeedData } from '../twinworks/twinworks-seed.service';
import { TwinWorksService } from '../twinworks/twinworks.service';
import { PlanController } from './plan.controller';
import { PlanService } from './plan.service';

const ADMIN_ID = '11111111-1111-4111-8111-111111111101';
const TEACHER_LINKED_ID = '22222222-2222-4222-8222-222222222201';
const TEACHER_UNLINKED_ID = '22222222-2222-4222-8222-222222222202';
const PARENT_LINKED_ID = '33333333-3333-4333-8333-333333333301';
const PARENT_UNLINKED_ID = '33333333-3333-4333-8333-333333333302';
const STUDENT_ID = '44444444-4444-4444-8444-444444444401';
const EMPLOYER_ID = '55555555-5555-4555-8555-555555555501';

const rawTwinWorks = JSON.parse(
  readFileSync(join(process.cwd(), 'src/data/seed/TwinWorks_Seed.json'), 'utf8'),
);
const rawPhysicalDraft = JSON.parse(
  readFileSync(join(process.cwd(), 'src/data/seed/physical_minimums_draft.json'), 'utf8'),
);

function makeCtx(controller: any, handler: Function, req: any): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({
      getRequest: () => ({ params: {}, body: {}, query: {}, ...req }),
    }),
  } as unknown as ExecutionContext;
}

function buildSampleIntelligence(): Intelligence {
  return {
    id: 'intel-student',
    personId: STUDENT_ID,
    data: {
      SPATIAL: 84,
      BODILY_KINESTHETIC: 78,
      LOGICAL_MATHEMATICAL: 72,
      LINGUISTIC: 60,
      MUSICAL: 90, // UNDER_RESEARCH (clearCount12m = 2) -> must NOT be top3 & must NOT leak score to non-admins!
      INTERPERSONAL: 55,
      INTRAPERSONAL: 42,
      NATURALISTIC: 68,
    },
    meta: {
      SPATIAL: {
        clearCount12m: 8,
        lastEvidenceAt: '2026-12-01T00:00:00.000Z',
        band: 'GREEN',
        reCheckDue: false,
      },
      BODILY_KINESTHETIC: {
        clearCount12m: 7,
        lastEvidenceAt: '2026-12-01T00:00:00.000Z',
        band: 'GREEN',
        reCheckDue: false,
      },
      LOGICAL_MATHEMATICAL: {
        clearCount12m: 6,
        lastEvidenceAt: '2026-01-01T00:00:00.000Z',
        band: 'GREEN',
        reCheckDue: true,
      },
      LINGUISTIC: {
        clearCount12m: 6,
        lastEvidenceAt: '2026-12-01T00:00:00.000Z',
        band: 'YELLOW',
        reCheckDue: false,
      },
      MUSICAL: {
        clearCount12m: 2,
        lastEvidenceAt: '2026-12-01T00:00:00.000Z',
        band: 'UNDER_RESEARCH',
        reCheckDue: false,
      },
      INTERPERSONAL: {
        clearCount12m: 5,
        lastEvidenceAt: '2026-12-01T00:00:00.000Z',
        band: 'YELLOW',
        reCheckDue: false,
      },
      INTRAPERSONAL: {
        clearCount12m: 5,
        lastEvidenceAt: '2026-12-01T00:00:00.000Z',
        band: 'LIGHT_RED',
        reCheckDue: false,
      },
      NATURALISTIC: {
        clearCount12m: 6,
        lastEvidenceAt: '2026-12-01T00:00:00.000Z',
        band: 'YELLOW',
        reCheckDue: false,
      },
    },
  } as unknown as Intelligence;
}

describe('E3: Lens results, Living Plan, and Employer consent-scoped rehearsal read', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('GET /lens/:personId/results', () => {
    const buildLensService = () => {
      const intelligence = buildSampleIntelligence();
      const settingsService = {
        get: jest.fn(async () => 'EVIDENCE_STEP'),
        getScoringSettings: jest.fn(async () => ({
          ...DEFAULT_SCORING_SETTINGS,
          model: 'EVIDENCE_STEP' as const,
        })),
      } as unknown as SettingsService;

      return new LensService(
        { findOne: jest.fn() } as any,
        { find: jest.fn() } as any,
        { find: jest.fn() } as any,
        { findOne: jest.fn(async () => intelligence) } as any,
        settingsService,
      );
    };

    it('denies PARENT (even for own child), STUDENT, EMPLOYER, and non-linked TEACHER with 403', async () => {
      const { guard } = createAccessHarness();

      for (const denied of [
        { id: PARENT_LINKED_ID, role: 'PARENT' },
        { id: PARENT_UNLINKED_ID, role: 'PARENT' },
        { id: STUDENT_ID, role: 'STUDENT' },
        { id: EMPLOYER_ID, role: 'EMPLOYER' },
        { id: TEACHER_UNLINKED_ID, role: 'TEACHER' },
      ]) {
        await expect(
          guard.canActivate(
            makeCtx(LensController, LensController.prototype.getResults, {
              user: denied,
              params: { personId: STUDENT_ID },
            }),
          ),
        ).rejects.toThrow(ForbiddenException);
      }

      await expect(
        guard.canActivate(
          makeCtx(LensController, LensController.prototype.getResults, {
            user: { id: TEACHER_LINKED_ID, role: 'TEACHER' },
            params: { personId: STUDENT_ID },
          }),
        ),
      ).resolves.toBe(true);
    });

    it('returns {band, top3, reCheckDue} with numeric score ONLY for URF_ADMIN and never shows UNDER_RESEARCH numbers to non-admins', async () => {
      const service = buildLensService();
      const now = new Date('2026-12-17T00:00:00Z');

      const teacherResults = await service.getResults(STUDENT_ID, {
        viewerRole: 'TEACHER',
        now,
      });
      expect(teacherResults.results).toHaveLength(8);
      for (const entry of teacherResults.results) {
        expect(entry.score).toBeUndefined();
        expect(entry.clearCount12m).toBeUndefined();
        expect(typeof entry.band).toBe('string');
        expect(typeof entry.top3).toBe('boolean');
        expect(typeof entry.reCheckDue).toBe('boolean');
      }

      // MUSICAL is UNDER_RESEARCH despite raw score 90, so top3 must be spa, kin, log (NOT mus)
      const top3Keys = teacherResults.results.filter((r) => r.top3).map((r) => r.key);
      expect(top3Keys).toEqual(['spa', 'kin', 'log']);
      expect(teacherResults.results.find((r) => r.key === 'mus')?.band).toBe('UNDER_RESEARCH');
      expect(teacherResults.results.find((r) => r.key === 'mus')?.top3).toBe(false);
      expect(teacherResults.results.find((r) => r.key === 'log')?.reCheckDue).toBe(true);

      // URF_ADMIN receives numeric scores including UNDER_RESEARCH
      const adminResults = await service.getResults(STUDENT_ID, {
        viewerRole: 'URF_ADMIN',
        now,
      });
      expect(adminResults.results.find((r) => r.key === 'spa')?.score).toBe(84);
      expect(adminResults.results.find((r) => r.key === 'mus')?.score).toBe(90);
      expect(adminResults.results.find((r) => r.key === 'mus')?.band).toBe('UNDER_RESEARCH');
    });
  });

  describe('GET /plan/:personId (Living Plan)', () => {
    const buildPlanService = () => {
      const person = { id: STUDENT_ID, name: 'Asha', deletedAt: null } as unknown as Person;
      const intelligence = buildSampleIntelligence();
      const physical = {
        id: 'phys-1',
        personId: STUDENT_ID,
        data: { vision: 80, movement: 70 },
      } as unknown as Physical;
      const settingsService = {
        getScoringSettings: jest.fn(async () => ({
          ...DEFAULT_SCORING_SETTINGS,
          model: 'EVIDENCE_STEP' as const,
        })),
      } as unknown as SettingsService;

      return new PlanService(
        {
          findOne: jest.fn(async ({ where }: any) => (where.id === STUDENT_ID ? person : null)),
        } as any,
        { findOne: jest.fn(async () => intelligence) } as any,
        { findOne: jest.fn(async () => physical) } as any,
        settingsService,
      );
    };

    it('allows PARENT to read living plan of own child ONLY, denies other child, and returns ZERO numbers to PARENT', async () => {
      const { guard } = createAccessHarness();

      // Own child -> allowed
      await expect(
        guard.canActivate(
          makeCtx(PlanController, PlanController.prototype.getLivingPlan, {
            user: { id: PARENT_LINKED_ID, role: 'PARENT' },
            params: { personId: STUDENT_ID },
          }),
        ),
      ).resolves.toBe(true);

      // Unlinked child -> 403
      await expect(
        guard.canActivate(
          makeCtx(PlanController, PlanController.prototype.getLivingPlan, {
            user: { id: PARENT_UNLINKED_ID, role: 'PARENT' },
            params: { personId: STUDENT_ID },
          }),
        ),
      ).rejects.toThrow(ForbiddenException);

      // Linked TEACHER -> allowed; unlinked TEACHER, STUDENT, EMPLOYER -> 403
      await expect(
        guard.canActivate(
          makeCtx(PlanController, PlanController.prototype.getLivingPlan, {
            user: { id: TEACHER_LINKED_ID, role: 'TEACHER' },
            params: { personId: STUDENT_ID },
          }),
        ),
      ).resolves.toBe(true);

      for (const denied of [
        { id: TEACHER_UNLINKED_ID, role: 'TEACHER' },
        { id: STUDENT_ID, role: 'STUDENT' },
        { id: EMPLOYER_ID, role: 'EMPLOYER' },
      ]) {
        await expect(
          guard.canActivate(
            makeCtx(PlanController, PlanController.prototype.getLivingPlan, {
              user: denied,
              params: { personId: STUDENT_ID },
            }),
          ),
        ).rejects.toThrow(ForbiddenException);
      }

      const planService = buildPlanService();
      const parentPlan = await planService.getLivingPlan(STUDENT_ID, {
        viewerRole: 'PARENT',
        now: new Date('2026-12-17T00:00:00Z'),
      });

      expect(parentPlan.readOnly).toBe(true);
      expect(parentPlan.intelligences).toHaveLength(8);
      for (const item of parentPlan.intelligences) {
        expect(item.score).toBeUndefined();
        expect(item.clearCount12m).toBeUndefined();
      }
      for (const phys of parentPlan.physical) {
        expect(phys.value).toBeUndefined();
      }

      // Admin plan includes numeric scores
      const adminPlan = await planService.getLivingPlan(STUDENT_ID, {
        viewerRole: 'URF_ADMIN',
        now: new Date('2026-12-17T00:00:00Z'),
      });
      expect(adminPlan.intelligences.find((i) => i.key === 'spa')?.score).toBe(84);
      expect(adminPlan.physical.find((p) => p.attribute === 'vision')?.value).toBe(80);
    });
  });

  describe('EMPLOYER read of rehearsal results (consent scope SHOWING_TO_EMPLOYERS)', () => {
    const buildTwinWorks = (consentAllowed: boolean) => {
      const bundle = validateTwinWorksSeedData(rawTwinWorks, rawPhysicalDraft);
      const roles: Role[] = bundle.roles.map((r) => ({ ...r }) as Role);
      const supports: Support[] = bundle.supports.map((s) => ({ ...s }) as Support);
      const intelData: Record<string, number> = {};
      for (const k of INTELLIGENCE_KEYS) {
        intelData[toLegacyIntelligenceKey(k)] = 75;
      }
      const consentService = {
        isStub: true,
        check: jest.fn(async (_id: string, scope: any) => ({
          allowed: consentAllowed,
          stub: true,
          scope,
          ...(consentAllowed ? {} : { reason: 'No employer consent' }),
        })),
      };
      const service = new TwinWorksService(
        {
          find: jest.fn(async () => roles),
          findOne: jest.fn(async ({ where }: any) => roles.find((r) => r.id === where.id) ?? null),
        } as any,
        { find: jest.fn(async () => supports) } as any,
        {
          findOne: jest.fn(async () => ({
            id: STUDENT_ID,
            username: 'P-02',
            metadata: { code: 'P-02', sample: true },
          })),
        } as any,
        {
          findOne: jest.fn(async () => ({ personId: STUDENT_ID, data: intelData, meta: null })),
        } as any,
        {
          findOne: jest.fn(async () => ({
            personId: STUDENT_ID,
            data: { vision: 80, movement: 80 },
          })),
        } as any,
        new ProjectOStubGuardService(new IdentityService(), consentService),
      );
      return { service, consentService };
    };

    it('allows EMPLOYER rehearsal read when SHOWING_TO_EMPLOYERS consent is granted and blocks with 403 when denied', async () => {
      const allowedHarness = createAccessHarness({ employerConsentAllowed: true });
      await expect(
        allowedHarness.guard.canActivate(
          makeCtx(TwinWorksController, TwinWorksController.prototype.getRehearsalForPerson, {
            user: { id: EMPLOYER_ID, role: 'EMPLOYER' },
            params: { personId: STUDENT_ID },
          }),
        ),
      ).resolves.toBe(true);

      const deniedHarness = createAccessHarness({ employerConsentAllowed: false });
      await expect(
        deniedHarness.guard.canActivate(
          makeCtx(TwinWorksController, TwinWorksController.prototype.getRehearsalForPerson, {
            user: { id: EMPLOYER_ID, role: 'EMPLOYER' },
            params: { personId: STUDENT_ID },
          }),
        ),
      ).rejects.toThrow(ForbiddenException);

      // Service layer also enforces SHOWING_TO_EMPLOYERS consent scope
      const allowedSvc = buildTwinWorks(true);
      const res = await allowedSvc.service.rehearse(
        { personId: STUDENT_ID, roleId: 'R01', supports: [] },
        { viewerRole: 'EMPLOYER' },
      );
      expect(allowedSvc.consentService.check).toHaveBeenCalledWith(
        STUDENT_ID,
        'SHOWING_TO_EMPLOYERS',
      );
      expect(res.consentScope).toBe('SHOWING_TO_EMPLOYERS');
      expect(res.confirmedValuesOnly).toBe(true);

      const deniedSvc = buildTwinWorks(false);
      await expect(
        deniedSvc.service.rehearse(
          { personId: STUDENT_ID, roleId: 'R01', supports: [] },
          { viewerRole: 'EMPLOYER' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
