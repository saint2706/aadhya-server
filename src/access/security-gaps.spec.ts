import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { LensController } from '../lens/lens.controller';
import { ResponsesController } from '../responses/responses.controller';
import { SessionsController } from '../trajectory/sessions/sessions.controller';
import { createAccessHarness } from './permissions.guard.spec';

const ADMIN_ID = '11111111-1111-4111-8111-111111111101';
const TEACHER_LINKED_ID = '22222222-2222-4222-8222-222222222201';
const TEACHER_UNLINKED_ID = '22222222-2222-4222-8222-222222222202';
const PARENT_LINKED_ID = '33333333-3333-4333-8333-333333333301';
const PARENT_UNLINKED_ID = '33333333-3333-4333-8333-333333333302';
const STUDENT_ID = '44444444-4444-4444-8444-444444444401';
const OTHER_STUDENT_ID = '44444444-4444-4444-8444-444444444402';
const EMPLOYER_ID = '55555555-5555-4555-8555-555555555501';
const ACTIVITY_ID = '66666666-6666-4666-8666-666666666601';

function makeCtx(controller: any, handler: Function, req: any): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({
      getRequest: () => ({ params: {}, body: {}, query: {}, ...req }),
    }),
  } as unknown as ExecutionContext;
}

describe('Security review gap closures (E1)', () => {
  describe('Gap 1: GET /lens/:personId/report IDOR prevention', () => {
    it('allows URF_ADMIN (all) and linked TEACHER only, and denies everyone else with 403', async () => {
      const { guard } = createAccessHarness();

      await expect(
        guard.canActivate(
          makeCtx(LensController, LensController.prototype.getReport, {
            user: { id: ADMIN_ID, role: 'URF_ADMIN' },
            params: { personId: STUDENT_ID },
          }),
        ),
      ).resolves.toBe(true);

      await expect(
        guard.canActivate(
          makeCtx(LensController, LensController.prototype.getReport, {
            user: { id: TEACHER_LINKED_ID, role: 'TEACHER' },
            params: { personId: STUDENT_ID },
          }),
        ),
      ).resolves.toBe(true);

      for (const deniedUser of [
        { id: TEACHER_UNLINKED_ID, role: 'TEACHER' },
        { id: PARENT_LINKED_ID, role: 'PARENT' },
        { id: STUDENT_ID, role: 'STUDENT' },
        { id: EMPLOYER_ID, role: 'EMPLOYER' },
      ]) {
        await expect(
          guard.canActivate(
            makeCtx(LensController, LensController.prototype.getReport, {
              user: deniedUser,
              params: { personId: STUDENT_ID },
            }),
          ),
        ).rejects.toThrow(ForbiddenException);
      }
    });
  });

  describe('Gap 2: POST /sessions/observations observerId spoofing, scope, and response redaction', () => {
    const baseDto = () => ({
      personId: STUDENT_ID,
      sessionDate: '2026-11-24',
      sessionCode: 'S1',
      role: 'Waterer & checker',
      profileHidden: true,
      scores: { nat: 3 },
    });

    it('rejects spoofed observerId from a TEACHER with 403', async () => {
      const mockService = { recordObservation: jest.fn() };
      const controller = new SessionsController(mockService as any);

      await expect(
        controller.recordObservation(
          { ...baseDto(), observerId: TEACHER_UNLINKED_ID },
          { id: TEACHER_LINKED_ID, role: 'TEACHER' },
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(mockService.recordObservation).not.toHaveBeenCalled();
    });

    it('rejects out-of-scope student via PermissionsGuard with 403', async () => {
      const { guard } = createAccessHarness();
      await expect(
        guard.canActivate(
          makeCtx(SessionsController, SessionsController.prototype.recordObservation, {
            user: { id: TEACHER_UNLINKED_ID, role: 'TEACHER' },
            body: baseDto(),
          }),
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('sets observerId = authenticated user and returns acknowledgement only (no intelligence scores) for TEACHER', async () => {
      const mockService = {
        recordObservation: jest.fn(async (dto: any, opts: any) => ({
          acknowledged: true,
          visitId: 'visit-1',
          personId: dto.personId,
          sessionDate: dto.sessionDate,
          sessionCode: dto.sessionCode,
          role: dto.role,
          observerId: dto.observerId,
          profileHidden: dto.profileHidden,
          scoringModel: 'EVIDENCE_STEP',
          scoresUpdated: true,
          eventsRecorded: [
            {
              responseId: 'r-1',
              intelligence: 'nat',
              score: 3,
              roleWeight: 0.8,
              target: 100,
              strength: 1,
              profileHidden: true,
            },
          ],
          ...(opts.includeIntelligence
            ? { intelligence: { data: { NATURALISTIC: 55 }, meta: {} } }
            : {}),
        })),
      };
      const controller = new SessionsController(mockService as any);

      const teacherResp = (await controller.recordObservation(
        { ...baseDto(), respondentRole: 'STUDENT' as any },
        { id: TEACHER_LINKED_ID, role: 'TEACHER' },
      )) as any;

      expect(mockService.recordObservation).toHaveBeenCalledWith(
        expect.objectContaining({
          observerId: TEACHER_LINKED_ID,
          respondentRole: 'TEACHER',
        }),
        expect.objectContaining({
          includeIntelligence: false,
          delegatedObserver: false,
        }),
      );
      expect(teacherResp.acknowledged).toBe(true);
      expect(teacherResp.observerId).toBe(TEACHER_LINKED_ID);
      expect(teacherResp.intelligence).toBeUndefined();
      expect(teacherResp.eventsRecorded).toBeUndefined();
      expect(teacherResp.eventsRecordedCount).toBe(1);
    });

    it('allows URF_ADMIN to record on behalf of another observer (audited) and returns full intelligence record', async () => {
      const mockService = {
        recordObservation: jest.fn(async (dto: any) => ({
          acknowledged: true,
          visitId: 'visit-2',
          personId: dto.personId,
          sessionDate: dto.sessionDate,
          sessionCode: dto.sessionCode,
          role: dto.role,
          observerId: dto.observerId,
          profileHidden: dto.profileHidden,
          scoringModel: 'EVIDENCE_STEP',
          scoresUpdated: true,
          eventsRecorded: [],
          intelligence: { data: { NATURALISTIC: 60 }, meta: {} },
        })),
      };
      const controller = new SessionsController(mockService as any);

      const adminResp = (await controller.recordObservation(
        { ...baseDto(), observerId: TEACHER_LINKED_ID },
        { id: ADMIN_ID, role: 'URF_ADMIN' },
      )) as any;

      expect(mockService.recordObservation).toHaveBeenCalledWith(
        expect.objectContaining({ observerId: TEACHER_LINKED_ID }),
        expect.objectContaining({
          recordedBy: ADMIN_ID,
          delegatedObserver: true,
          includeIntelligence: true,
        }),
      );
      expect(adminResp.intelligence).toEqual({ data: { NATURALISTIC: 60 }, meta: {} });
    });
  });

  describe('Gap 3: POST /responses/submit-answer server-derived identity, role, and profileHidden', () => {
    const buildController = () => {
      const mockService = {
        submitAnswer: jest.fn(async () => ({
          scores: { MUSICAL: 55 },
          domain: 'intelligence',
          visitId: 'v-1',
          visitClosed: false,
          scoringModel: 'EVIDENCE_STEP' as const,
        })),
      };
      return { controller: new ResponsesController(mockService as any), mockService };
    };

    it('prevents STUDENT from submitting for another personId, spoofing observerId, spoofing respondentRole, or setting profileHidden', async () => {
      const { guard } = createAccessHarness();
      const { controller, mockService } = buildController();

      // Out-of-scope personId blocked by PermissionsGuard AND controller
      await expect(
        guard.canActivate(
          makeCtx(ResponsesController, ResponsesController.prototype.submitAnswer, {
            user: { id: STUDENT_ID, role: 'STUDENT' },
            body: { activityId: ACTIVITY_ID, optionValue: 1, personId: OTHER_STUDENT_ID },
          }),
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        controller.submitAnswer(
          { activityId: ACTIVITY_ID, optionValue: 1, personId: OTHER_STUDENT_ID },
          { id: STUDENT_ID, role: 'STUDENT' },
        ),
      ).rejects.toThrow(ForbiddenException);

      // Spoofed observerId -> 403
      await expect(
        controller.submitAnswer(
          { activityId: ACTIVITY_ID, optionValue: 1, observerId: TEACHER_LINKED_ID },
          { id: STUDENT_ID, role: 'STUDENT' },
        ),
      ).rejects.toThrow(ForbiddenException);

      // profileHidden by STUDENT -> 403
      await expect(
        controller.submitAnswer(
          { activityId: ACTIVITY_ID, optionValue: 1, profileHidden: false },
          { id: STUDENT_ID, role: 'STUDENT' },
        ),
      ).rejects.toThrow(ForbiddenException);

      // Self submission ignores client-supplied respondentRole and forces STUDENT + observerId = user.id
      const resp = (await controller.submitAnswer(
        { activityId: ACTIVITY_ID, optionValue: 1, respondentRole: 'TEACHER' },
        { id: STUDENT_ID, role: 'STUDENT' },
      )) as any;

      expect(mockService.submitAnswer).toHaveBeenCalledWith(
        ACTIVITY_ID,
        1,
        STUDENT_ID,
        undefined,
        expect.objectContaining({
          respondentRole: 'STUDENT',
          observerId: STUDENT_ID,
          profileHidden: undefined,
        }),
      );
      expect(resp.acknowledged).toBe(true);
      expect(resp.scores).toBeUndefined();
    });

    it('derives PARENT respondentRole on server, blocks profileHidden and unlinked child for PARENT', async () => {
      const { guard } = createAccessHarness();
      const { controller, mockService } = buildController();

      // Linked child allowed by guard; unlinked child denied
      await expect(
        guard.canActivate(
          makeCtx(ResponsesController, ResponsesController.prototype.submitAnswer, {
            user: { id: PARENT_LINKED_ID, role: 'PARENT' },
            body: { activityId: ACTIVITY_ID, optionValue: 2, personId: STUDENT_ID },
          }),
        ),
      ).resolves.toBe(true);

      await expect(
        guard.canActivate(
          makeCtx(ResponsesController, ResponsesController.prototype.submitAnswer, {
            user: { id: PARENT_UNLINKED_ID, role: 'PARENT' },
            body: { activityId: ACTIVITY_ID, optionValue: 2, personId: STUDENT_ID },
          }),
        ),
      ).rejects.toThrow(ForbiddenException);

      // PARENT setting profileHidden -> 403
      await expect(
        controller.submitAnswer(
          { activityId: ACTIVITY_ID, optionValue: 2, personId: STUDENT_ID, profileHidden: true },
          { id: PARENT_LINKED_ID, role: 'PARENT' },
        ),
      ).rejects.toThrow(ForbiddenException);

      // PARENT submitting for linked child -> server forces respondentRole = 'PARENT'
      await controller.submitAnswer(
        {
          activityId: ACTIVITY_ID,
          optionValue: 2,
          personId: STUDENT_ID,
          respondentRole: 'TEACHER',
        },
        { id: PARENT_LINKED_ID, role: 'PARENT' },
      );

      expect(mockService.submitAnswer).toHaveBeenCalledWith(
        ACTIVITY_ID,
        2,
        STUDENT_ID,
        undefined,
        expect.objectContaining({
          respondentRole: 'PARENT',
          observerId: PARENT_LINKED_ID,
        }),
      );
    });

    it('allows TEACHER to set profileHidden for linked student, forces TEACHER role, and blocks observerId spoofing', async () => {
      const { controller, mockService } = buildController();

      await expect(
        controller.submitAnswer(
          {
            activityId: ACTIVITY_ID,
            optionValue: 1,
            personId: STUDENT_ID,
            observerId: ADMIN_ID,
          },
          { id: TEACHER_LINKED_ID, role: 'TEACHER' },
        ),
      ).rejects.toThrow(ForbiddenException);

      await controller.submitAnswer(
        {
          activityId: ACTIVITY_ID,
          optionValue: 1,
          personId: STUDENT_ID,
          respondentRole: 'PARENT',
          profileHidden: false,
        },
        { id: TEACHER_LINKED_ID, role: 'TEACHER' },
      );

      expect(mockService.submitAnswer).toHaveBeenCalledWith(
        ACTIVITY_ID,
        1,
        STUDENT_ID,
        undefined,
        expect.objectContaining({
          respondentRole: 'TEACHER',
          observerId: TEACHER_LINKED_ID,
          profileHidden: false,
        }),
      );
    });

    it('allows URF_ADMIN to delegate observerId (audited) and returns full result', async () => {
      const { controller, mockService } = buildController();

      const resp = (await controller.submitAnswer(
        {
          activityId: ACTIVITY_ID,
          optionValue: 1,
          personId: STUDENT_ID,
          observerId: TEACHER_LINKED_ID,
          respondentRole: 'TEACHER',
          profileHidden: true,
        },
        { id: ADMIN_ID, role: 'URF_ADMIN' },
      )) as any;

      expect(mockService.submitAnswer).toHaveBeenCalledWith(
        ACTIVITY_ID,
        1,
        STUDENT_ID,
        undefined,
        expect.objectContaining({
          respondentRole: 'TEACHER',
          observerId: TEACHER_LINKED_ID,
          profileHidden: true,
          recordedBy: ADMIN_ID,
          delegatedObserver: true,
        }),
      );
      expect(resp.scores).toEqual({ MUSICAL: 55 });
    });
  });

  describe('Gap 4: GET /responses/person/:personId, /stats, and GET /responses?personId=', () => {
    it('allows only URF_ADMIN or self and blocks teachers, parents, other students, and employers', async () => {
      const { guard } = createAccessHarness();

      const endpoints = [
        {
          handler: ResponsesController.prototype.findByPerson,
          reqFor: (user: any, personId?: string) => ({ user, params: { personId } }),
        },
        {
          handler: ResponsesController.prototype.getPersonStats,
          reqFor: (user: any, personId?: string) => ({ user, params: { personId } }),
        },
        {
          handler: ResponsesController.prototype.findAll,
          reqFor: (user: any, personId?: string) => ({ user, query: personId ? { personId } : {} }),
        },
      ];

      for (const ep of endpoints) {
        // URF_ADMIN allowed for any person
        await expect(
          guard.canActivate(
            makeCtx(
              ResponsesController,
              ep.handler,
              ep.reqFor({ id: ADMIN_ID, role: 'URF_ADMIN' }, STUDENT_ID),
            ),
          ),
        ).resolves.toBe(true);

        // Self allowed
        await expect(
          guard.canActivate(
            makeCtx(
              ResponsesController,
              ep.handler,
              ep.reqFor({ id: STUDENT_ID, role: 'STUDENT' }, STUDENT_ID),
            ),
          ),
        ).resolves.toBe(true);

        // Linked teacher, unlinked teacher, linked parent, other student, employer -> 403
        for (const denied of [
          { id: TEACHER_LINKED_ID, role: 'TEACHER' },
          { id: TEACHER_UNLINKED_ID, role: 'TEACHER' },
          { id: PARENT_LINKED_ID, role: 'PARENT' },
          { id: OTHER_STUDENT_ID, role: 'STUDENT' },
          { id: EMPLOYER_ID, role: 'EMPLOYER' },
        ]) {
          await expect(
            guard.canActivate(
              makeCtx(ResponsesController, ep.handler, ep.reqFor(denied, STUDENT_ID)),
            ),
          ).rejects.toThrow(ForbiddenException);
        }
      }

      // Unfiltered GET /responses without personId: allowed for URF_ADMIN, denied for STUDENT/TEACHER
      await expect(
        guard.canActivate(
          makeCtx(ResponsesController, ResponsesController.prototype.findAll, {
            user: { id: ADMIN_ID, role: 'URF_ADMIN' },
            query: {},
          }),
        ),
      ).resolves.toBe(true);

      await expect(
        guard.canActivate(
          makeCtx(ResponsesController, ResponsesController.prototype.findAll, {
            user: { id: STUDENT_ID, role: 'STUDENT' },
            query: {},
          }),
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });
});
