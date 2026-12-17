import 'reflect-metadata';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AuthService } from '../auth/auth.service';
import { ActivitiesController } from '../activities/activities.controller';
import { AssessmentsController } from '../assessments/assessments.controller';
import { LensController } from '../lens/lens.controller';
import { OverridesController } from '../overrides/overrides.controller';
import { PersonController } from '../person/person.controller';
import { PlanController } from '../plan/plan.controller';
import { ResponsesController } from '../responses/responses.controller';
import { ScoringController } from '../scoring/scoring.controller';
import { SettingsController } from '../settings/settings.controller';
import { SessionsController } from '../trajectory/sessions/sessions.controller';
import { TwinWorksController } from '../twinworks/twinworks.controller';
import {
  DEFAULT_LINK_TYPE_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_ACTIONS,
  USER_ROLES,
  normalizeUserRole,
  type LinkType,
  type PermissionAction,
  type PermissionScope,
  type UserRole,
} from './access.constants';
import { AccessController } from './access.controller';
import { AccessService } from './access.service';
import { PermissionsGuard } from './permissions.guard';
import { RequirePermission } from './require-permission.decorator';

const ADMIN_ID = '11111111-1111-4111-8111-111111111101';
const TEACHER_LINKED_ID = '22222222-2222-4222-8222-222222222201';
const TEACHER_UNLINKED_ID = '22222222-2222-4222-8222-222222222202';
const PARENT_LINKED_ID = '33333333-3333-4333-8333-333333333301';
const PARENT_UNLINKED_ID = '33333333-3333-4333-8333-333333333302';
const STUDENT_ID = '44444444-4444-4444-8444-444444444401';
const OTHER_STUDENT_ID = '44444444-4444-4444-8444-444444444402';
const EMPLOYER_ID = '55555555-5555-4555-8555-555555555501';

export interface AccessHarnessOptions {
  employerConsentAllowed?: boolean;
  extraLinks?: Array<{
    id?: string;
    personId: string;
    relatedPersonId: string;
    relationType: string;
    deletedAt?: Date | null;
  }>;
  disableLinkTypeActions?: Array<{ linkType: LinkType; action: PermissionAction }>;
}

export function createAccessHarness(opts: AccessHarnessOptions = {}) {
  const rolePermissions = DEFAULT_ROLE_PERMISSIONS.map((row, idx) => ({
    id: `rp-${idx}`,
    ...row,
  }));

  const linkTypePermissions = DEFAULT_LINK_TYPE_PERMISSIONS.map((row, idx) => {
    const disabled = opts.disableLinkTypeActions?.some(
      (d) => d.linkType === row.linkType && d.action === row.action,
    );
    return {
      id: `ltp-${idx}`,
      ...row,
      active: disabled ? false : row.active,
    };
  });

  const relationships: Array<{
    id: string;
    personId: string;
    relatedPersonId: string;
    relationType: string;
    deletedAt: Date | null;
    data?: any;
  }> = [
    {
      id: 'rel-1',
      personId: TEACHER_LINKED_ID,
      relatedPersonId: STUDENT_ID,
      relationType: 'TEACHER_STUDENT',
      deletedAt: null,
    },
    {
      id: 'rel-2',
      personId: PARENT_LINKED_ID,
      relatedPersonId: STUDENT_ID,
      relationType: 'PARENT_CHILD',
      deletedAt: null,
    },
    {
      id: 'rel-3',
      personId: STUDENT_ID,
      relatedPersonId: OTHER_STUDENT_ID,
      relationType: 'STUDENT_STUDENT',
      deletedAt: null,
    },
    ...(opts.extraLinks ?? []).map((l, i) => ({
      id: l.id ?? `rel-extra-${i}`,
      personId: l.personId,
      relatedPersonId: l.relatedPersonId,
      relationType: l.relationType,
      deletedAt: l.deletedAt ?? null,
    })),
  ];

  const people = [
    { id: ADMIN_ID, role: 'URF_ADMIN', deletedAt: null },
    { id: TEACHER_LINKED_ID, role: 'TEACHER', deletedAt: null },
    { id: TEACHER_UNLINKED_ID, role: 'TEACHER', deletedAt: null },
    { id: PARENT_LINKED_ID, role: 'PARENT', deletedAt: null },
    { id: PARENT_UNLINKED_ID, role: 'PARENT', deletedAt: null },
    { id: STUDENT_ID, role: 'STUDENT', deletedAt: null },
    { id: OTHER_STUDENT_ID, role: 'STUDENT', deletedAt: null },
    { id: EMPLOYER_ID, role: 'EMPLOYER', deletedAt: null },
  ];

  const rolePermissionRepo = {
    findOne: jest.fn(async ({ where }: any) => {
      return (
        rolePermissions.find((r) => r.role === where.role && r.action === where.action) ?? null
      );
    }),
    find: jest.fn(async () => rolePermissions),
  };

  const linkTypePermissionRepo = {
    findOne: jest.fn(async ({ where }: any) => {
      return (
        linkTypePermissions.find(
          (r) =>
            r.linkType === where.linkType &&
            r.action === where.action &&
            (where.active === undefined || r.active === where.active),
        ) ?? null
      );
    }),
    find: jest.fn(async () => linkTypePermissions),
    create: jest.fn((data: any) => ({ id: `ltp-new`, ...data })),
    save: jest.fn(async (entity: any) => {
      const idx = linkTypePermissions.findIndex(
        (r) => r.linkType === entity.linkType && r.action === entity.action,
      );
      if (idx >= 0) linkTypePermissions[idx] = entity;
      else linkTypePermissions.push(entity);
      return entity;
    }),
  };

  const relationshipsRepo = {
    findOne: jest.fn(async ({ where }: any) => {
      return (
        relationships.find((r) => {
          if (where.id && r.id !== where.id) return false;
          if (where.personId && r.personId !== where.personId) return false;
          if (where.relatedPersonId && r.relatedPersonId !== where.relatedPersonId) return false;
          if (where.relationType && r.relationType !== where.relationType) return false;
          if (where.deletedAt !== undefined && r.deletedAt !== null) return false;
          return true;
        }) ?? null
      );
    }),
    find: jest.fn(async () => relationships.filter((r) => r.deletedAt === null)),
    create: jest.fn((data: any) => ({
      id: `rel-${relationships.length + 1}`,
      deletedAt: null,
      ...data,
    })),
    save: jest.fn(async (entity: any) => {
      const idx = relationships.findIndex((r) => r.id === entity.id);
      if (idx >= 0) relationships[idx] = entity;
      else relationships.push(entity);
      return entity;
    }),
  };

  const personRepo = {
    findOne: jest.fn(
      async ({ where }: any) =>
        people.find((p) => p.id === where.id && p.deletedAt === null) ?? null,
    ),
  };

  const consentService = {
    isStub: true,
    check: jest.fn(async (_studentId: string, scope: string) => ({
      allowed: opts.employerConsentAllowed ?? true,
      stub: true,
      scope: scope as any,
      ...(opts.employerConsentAllowed === false ? { reason: 'Consent denied' } : {}),
    })),
  };

  const accessService = new AccessService(
    rolePermissionRepo as any,
    linkTypePermissionRepo as any,
    relationshipsRepo as any,
    personRepo as any,
    consentService,
  );
  const guard = new PermissionsGuard(new Reflector(), accessService);

  return { accessService, guard, consentService, relationships, rolePermissions };
}

function buildContext(
  controllerClass: any,
  handler: (...args: any[]) => unknown,
  req: { user?: any; params?: any; body?: any; query?: any },
): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => controllerClass,
    switchToHttp: () => ({
      getRequest: () => ({
        params: {},
        body: {},
        query: {},
        ...req,
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('Access control: Spec 4.2 permission matrix (table-driven, all 55 cells)', () => {
  const expectedMatrix: Record<UserRole, Record<PermissionAction, PermissionScope>> = {
    URF_ADMIN: {
      'lens.submit': 'ALL',
      'session.observe': 'ALL',
      'lens.read': 'ALL',
      'plan.read': 'ALL',
      'score.history.read': 'ALL',
      'override.request': 'ALL',
      'override.apply.raise': 'ALL',
      'override.apply.lower': 'ALL',
      'settings.edit': 'ALL',
      'rehearsal.read': 'ALL',
      'fairness.read': 'ALL',
    },
    TEACHER: {
      'lens.submit': 'OWN_STUDENTS',
      'session.observe': 'OWN_STUDENTS',
      'lens.read': 'OWN_STUDENTS',
      'plan.read': 'OWN_STUDENTS',
      'score.history.read': 'NONE',
      'override.request': 'OWN_STUDENTS',
      'override.apply.raise': 'NONE',
      'override.apply.lower': 'NONE',
      'settings.edit': 'NONE',
      'rehearsal.read': 'OWN_STUDENTS',
      'fairness.read': 'NONE',
    },
    PARENT: {
      'lens.submit': 'OWN_CHILD',
      'session.observe': 'NONE',
      'lens.read': 'NONE',
      'plan.read': 'OWN_CHILD',
      'score.history.read': 'NONE',
      'override.request': 'NONE',
      'override.apply.raise': 'NONE',
      'override.apply.lower': 'NONE',
      'settings.edit': 'NONE',
      'rehearsal.read': 'NONE',
      'fairness.read': 'NONE',
    },
    STUDENT: {
      'lens.submit': 'SELF',
      'session.observe': 'NONE',
      'lens.read': 'NONE',
      'plan.read': 'NONE',
      'score.history.read': 'NONE',
      'override.request': 'NONE',
      'override.apply.raise': 'NONE',
      'override.apply.lower': 'NONE',
      'settings.edit': 'NONE',
      'rehearsal.read': 'NONE',
      'fairness.read': 'NONE',
    },
    EMPLOYER: {
      'lens.submit': 'NONE',
      'session.observe': 'NONE',
      'lens.read': 'NONE',
      'plan.read': 'NONE',
      'score.history.read': 'NONE',
      'override.request': 'NONE',
      'override.apply.raise': 'NONE',
      'override.apply.lower': 'NONE',
      'settings.edit': 'NONE',
      'rehearsal.read': 'CONSENT_SCOPED',
      'fairness.read': 'NONE',
    },
  };

  const matrixCases: Array<[UserRole, PermissionAction, PermissionScope]> = [];
  for (const role of USER_ROLES) {
    for (const action of PERMISSION_ACTIONS) {
      matrixCases.push([role, action, expectedMatrix[role][action]]);
    }
  }

  it('has exactly 55 seeded cells covering all 5 roles x 11 actions', () => {
    expect(DEFAULT_ROLE_PERMISSIONS).toHaveLength(55);
    expect(matrixCases).toHaveLength(55);
  });

  test.each(matrixCases)(
    'matrix cell [%s x %s] enforces scope %s',
    async (role, action, expectedScope) => {
      class DummyController {
        @RequirePermission(action)
        handle() {
          return true;
        }
      }

      const { guard, consentService } = createAccessHarness({ employerConsentAllowed: true });

      if (expectedScope === 'ALL') {
        const ctx = buildContext(DummyController, DummyController.prototype.handle, {
          user: { id: ADMIN_ID, role },
          params: { personId: OTHER_STUDENT_ID },
        });
        await expect(guard.canActivate(ctx)).resolves.toBe(true);
        return;
      }

      if (expectedScope === 'OWN_STUDENTS') {
        // Linked teacher -> allowed
        const linkedCtx = buildContext(DummyController, DummyController.prototype.handle, {
          user: { id: TEACHER_LINKED_ID, role },
          params: { personId: STUDENT_ID },
        });
        await expect(guard.canActivate(linkedCtx)).resolves.toBe(true);

        // Unlinked teacher -> 403
        const unlinkedCtx = buildContext(DummyController, DummyController.prototype.handle, {
          user: { id: TEACHER_UNLINKED_ID, role },
          params: { personId: STUDENT_ID },
        });
        await expect(guard.canActivate(unlinkedCtx)).rejects.toThrow(ForbiddenException);
        return;
      }

      if (expectedScope === 'OWN_CHILD') {
        // Linked parent -> allowed
        const linkedCtx = buildContext(DummyController, DummyController.prototype.handle, {
          user: { id: PARENT_LINKED_ID, role },
          params: { personId: STUDENT_ID },
        });
        await expect(guard.canActivate(linkedCtx)).resolves.toBe(true);

        // Unlinked parent -> 403
        const unlinkedCtx = buildContext(DummyController, DummyController.prototype.handle, {
          user: { id: PARENT_UNLINKED_ID, role },
          params: { personId: STUDENT_ID },
        });
        await expect(guard.canActivate(unlinkedCtx)).rejects.toThrow(ForbiddenException);
        return;
      }

      if (expectedScope === 'SELF') {
        // Own record -> allowed
        const selfCtx = buildContext(DummyController, DummyController.prototype.handle, {
          user: { id: STUDENT_ID, role },
          params: { personId: STUDENT_ID },
        });
        await expect(guard.canActivate(selfCtx)).resolves.toBe(true);

        // Other student -> 403
        const otherCtx = buildContext(DummyController, DummyController.prototype.handle, {
          user: { id: STUDENT_ID, role },
          params: { personId: OTHER_STUDENT_ID },
        });
        await expect(guard.canActivate(otherCtx)).rejects.toThrow(ForbiddenException);
        return;
      }

      if (expectedScope === 'CONSENT_SCOPED') {
        // Consent allowed -> allowed
        const allowedCtx = buildContext(DummyController, DummyController.prototype.handle, {
          user: { id: EMPLOYER_ID, role },
          params: { personId: STUDENT_ID },
        });
        await expect(guard.canActivate(allowedCtx)).resolves.toBe(true);
        expect(consentService.check).toHaveBeenCalledWith(STUDENT_ID, 'SHOWING_TO_EMPLOYERS');

        // Consent denied -> 403
        const deniedHarness = createAccessHarness({ employerConsentAllowed: false });
        const deniedCtx = buildContext(DummyController, DummyController.prototype.handle, {
          user: { id: EMPLOYER_ID, role },
          params: { personId: STUDENT_ID },
        });
        await expect(deniedHarness.guard.canActivate(deniedCtx)).rejects.toThrow(
          ForbiddenException,
        );
        return;
      }

      // NONE -> always 403 even with linked user or self
      const actorId =
        role === 'TEACHER'
          ? TEACHER_LINKED_ID
          : role === 'PARENT'
            ? PARENT_LINKED_ID
            : role === 'STUDENT'
              ? STUDENT_ID
              : EMPLOYER_ID;
      const targetId = role === 'STUDENT' ? STUDENT_ID : STUDENT_ID;
      const deniedCtx = buildContext(DummyController, DummyController.prototype.handle, {
        user: { id: actorId, role },
        params: { personId: targetId },
      });
      await expect(guard.canActivate(deniedCtx)).rejects.toThrow(ForbiddenException);
    },
  );
});

describe('Default deny, legacy role mapping, and relationship link types', () => {
  it('normalizes legacy role values safely without breaking logins', async () => {
    expect(normalizeUserRole('user')).toBe('STUDENT');
    expect(normalizeUserRole('educator')).toBe('TEACHER');
    expect(normalizeUserRole('FACILITATOR')).toBe('TEACHER');
    expect(normalizeUserRole('admin')).toBe('URF_ADMIN');
    expect(normalizeUserRole('URF_ADMIN')).toBe('URF_ADMIN');
    expect(normalizeUserRole('PARENT')).toBe('PARENT');
    expect(normalizeUserRole('EMPLOYER')).toBe('EMPLOYER');
    expect(normalizeUserRole('unknown_role')).toBeNull();
    expect(normalizeUserRole(null)).toBeNull();

    // Verify existing dummy_user ('user') and dummy_educator ('educator') logins keep working
    const hashedUser = await bcrypt.hash('dummy_user', 10);
    const hashedEducator = await bcrypt.hash('dummy_educator', 10);
    const people = [
      {
        id: STUDENT_ID,
        username: 'dummy_user',
        password: hashedUser,
        name: 'Dummy User',
        yob: 2000,
        role: 'user',
      },
      {
        id: TEACHER_LINKED_ID,
        username: 'dummy_educator',
        password: hashedEducator,
        name: 'Dummy Educator',
        yob: 2000,
        role: 'educator',
      },
    ];
    const authService = new AuthService(
      {
        findOne: jest.fn(
          async ({ where }: any) =>
            people.find((p) => p.username === where.username || p.id === where.id) ?? null,
        ),
        // login reads the hash via addSelect because Person.password is select: false
        createQueryBuilder: jest.fn(() => {
          let username: string | undefined;
          const qb: any = {
            addSelect: () => qb,
            where: (_sql: string, params: { username: string }) => {
              username = params.username;
              return qb;
            },
            getOne: async () => people.find((p) => p.username === username) ?? null,
          };
          return qb;
        }),
      } as any,
      new JwtService({ secret: 'test-secret' }),
    );

    const userLogin = await authService.login({ username: 'dummy_user', password: 'dummy_user' });
    expect(userLogin.user.role).toBe('STUDENT');

    const educatorLogin = await authService.login({
      username: 'dummy_educator',
      password: 'dummy_educator',
    });
    expect(educatorLogin.user.role).toBe('TEACHER');

    const validatedEducator = await authService.validateUser(TEACHER_LINKED_ID);
    expect(validatedEducator.role).toBe('TEACHER');
  });

  it('denies by default when @RequirePermission is missing, user is missing, or role is unknown', async () => {
    class UnannotatedController {
      handle() {
        return true;
      }
    }
    class AnnotatedController {
      @RequirePermission('lens.read')
      handle() {
        return true;
      }
    }

    const { guard } = createAccessHarness();

    await expect(
      guard.canActivate(
        buildContext(UnannotatedController, UnannotatedController.prototype.handle, {
          user: { id: ADMIN_ID, role: 'URF_ADMIN' },
        }),
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      guard.canActivate(
        buildContext(AnnotatedController, AnnotatedController.prototype.handle, {
          user: null,
          params: { personId: STUDENT_ID },
        }),
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      guard.canActivate(
        buildContext(AnnotatedController, AnnotatedController.prototype.handle, {
          user: { id: TEACHER_LINKED_ID, role: 'SUPER_HACKER' },
          params: { personId: STUDENT_ID },
        }),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('ensures STUDENT_STUDENT and legacy educator links grant nothing and respects link_type_permissions active flag', async () => {
    const { accessService } = createAccessHarness({
      extraLinks: [
        {
          personId: TEACHER_UNLINKED_ID,
          relatedPersonId: STUDENT_ID,
          relationType: 'educator',
        },
        {
          personId: TEACHER_UNLINKED_ID,
          relatedPersonId: STUDENT_ID,
          relationType: 'STUDENT_STUDENT',
        },
      ],
    });

    expect(await accessService.isLinkTypePermitted('STUDENT_STUDENT', 'lens.read')).toBe(false);
    const teacherWithLegacyLink = await accessService.checkAccess({
      userId: TEACHER_UNLINKED_ID,
      role: 'TEACHER',
      action: 'lens.read',
      targetPersonId: STUDENT_ID,
    });
    expect(teacherWithLegacyLink.allowed).toBe(false);

    // Disabling TEACHER_STUDENT -> lens.read in link_type_permissions blocks even linked teacher
    const disabledHarness = createAccessHarness({
      disableLinkTypeActions: [{ linkType: 'TEACHER_STUDENT', action: 'lens.read' }],
    });
    const decision = await disabledHarness.accessService.checkAccess({
      userId: TEACHER_LINKED_ID,
      role: 'TEACHER',
      action: 'lens.read',
      targetPersonId: STUDENT_ID,
    });
    expect(decision.allowed).toBe(false);
  });

  it('allows only URF_ADMIN to create and delete TEACHER_STUDENT / PARENT_CHILD links', async () => {
    const { accessService, guard } = createAccessHarness();

    await expect(
      guard.canActivate(
        buildContext(AccessController, AccessController.prototype.createLink, {
          user: { id: ADMIN_ID, role: 'URF_ADMIN' },
        }),
      ),
    ).resolves.toBe(true);

    for (const nonAdminRole of ['TEACHER', 'PARENT', 'STUDENT', 'EMPLOYER']) {
      await expect(
        guard.canActivate(
          buildContext(AccessController, AccessController.prototype.createLink, {
            user: { id: TEACHER_LINKED_ID, role: nonAdminRole },
          }),
        ),
      ).rejects.toThrow(ForbiddenException);
    }

    const created = await accessService.createLink(
      {
        personId: TEACHER_UNLINKED_ID,
        relatedPersonId: OTHER_STUDENT_ID,
        relationType: 'TEACHER_STUDENT',
      },
      ADMIN_ID,
    );
    expect(created.relationType).toBe('TEACHER_STUDENT');
    expect(
      await accessService.hasActiveLink(TEACHER_UNLINKED_ID, OTHER_STUDENT_ID, 'TEACHER_STUDENT'),
    ).toBe(true);

    await accessService.deleteLinkById(created.id);
    expect(
      await accessService.hasActiveLink(TEACHER_UNLINKED_ID, OTHER_STUDENT_ID, 'TEACHER_STUDENT'),
    ).toBe(false);
  });
});

describe('Route-by-route personId audit: non-linked TEACHER and unlinked PARENT receive 403 on EVERY route', () => {
  const routesWithPersonId: Array<{
    label: string;
    controller: any;
    handler: (...args: any[]) => unknown;
    buildReq: (user: any) => any;
  }> = [
    {
      label: 'GET /lens/:personId/report',
      controller: LensController,
      handler: LensController.prototype.getReport,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
    {
      label: 'GET /lens/:personId/results',
      controller: LensController,
      handler: LensController.prototype.getResults,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
    {
      label: 'POST /responses/submit-answer (other personId)',
      controller: ResponsesController,
      handler: ResponsesController.prototype.submitAnswer,
      buildReq: (user) => ({ user, body: { personId: STUDENT_ID } }),
    },
    {
      label: 'GET /responses?personId=',
      controller: ResponsesController,
      handler: ResponsesController.prototype.findAll,
      buildReq: (user) => ({ user, query: { personId: STUDENT_ID } }),
    },
    {
      label: 'GET /responses/person/:personId',
      controller: ResponsesController,
      handler: ResponsesController.prototype.findByPerson,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
    {
      label: 'GET /responses/person/:personId/stats',
      controller: ResponsesController,
      handler: ResponsesController.prototype.getPersonStats,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
    {
      label: 'POST /scoring/recompute/:personId',
      controller: ScoringController,
      handler: ScoringController.prototype.recomputePerson,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
    {
      label: 'POST /sessions/observations',
      controller: SessionsController,
      handler: SessionsController.prototype.recordObservation,
      buildReq: (user) => ({ user, body: { personId: STUDENT_ID } }),
    },
    {
      label: 'POST /twinworks/rehearse',
      controller: TwinWorksController,
      handler: TwinWorksController.prototype.rehearse,
      buildReq: (user) => ({ user, body: { personId: STUDENT_ID } }),
    },
    {
      label: 'GET /twinworks/:personId/rehearsal',
      controller: TwinWorksController,
      handler: TwinWorksController.prototype.getRehearsalForPerson,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
    {
      label: 'GET /plan/:personId',
      controller: PlanController,
      handler: PlanController.prototype.getLivingPlan,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
    {
      label: 'GET /persons/:personId',
      controller: PersonController,
      handler: PersonController.prototype.getPersonById,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
    {
      label: 'PUT /persons/:personId',
      controller: PersonController,
      handler: PersonController.prototype.updatePerson,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
    {
      label: 'DELETE /persons/:personId',
      controller: PersonController,
      handler: PersonController.prototype.softDeletePerson,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
    {
      label: 'GET /activities/intelligences/:personId',
      controller: ActivitiesController,
      handler: ActivitiesController.prototype.getIntelligences,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
    {
      label: 'GET /activities/physical/:personId',
      controller: ActivitiesController,
      handler: ActivitiesController.prototype.getPhysical,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
    {
      label: 'POST /overrides',
      controller: OverridesController,
      handler: OverridesController.prototype.createRequest,
      buildReq: (user) => ({ user, body: { personId: STUDENT_ID } }),
    },
    {
      label: 'GET /overrides/person/:personId',
      controller: OverridesController,
      handler: OverridesController.prototype.listForPerson,
      buildReq: (user) => ({ user, params: { personId: STUDENT_ID } }),
    },
  ];

  test.each(routesWithPersonId)(
    '$label denies non-linked TEACHER and unlinked PARENT with 403 and allows URF_ADMIN',
    async ({ controller, handler, buildReq }) => {
      const { guard } = createAccessHarness();

      await expect(
        guard.canActivate(
          buildContext(controller, handler, buildReq({ id: TEACHER_UNLINKED_ID, role: 'TEACHER' })),
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        guard.canActivate(
          buildContext(controller, handler, buildReq({ id: PARENT_UNLINKED_ID, role: 'PARENT' })),
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        guard.canActivate(
          buildContext(controller, handler, buildReq({ id: ADMIN_ID, role: 'URF_ADMIN' })),
        ),
      ).resolves.toBe(true);
    },
  );

  it('restricts score-changing and admin management endpoints to URF_ADMIN only', async () => {
    const { guard } = createAccessHarness();
    const adminOnlyRoutes = [
      { controller: ResponsesController, handler: ResponsesController.prototype.create },
      { controller: ScoringController, handler: ScoringController.prototype.recomputeAll },
      { controller: SettingsController, handler: SettingsController.prototype.updateSetting },
      { controller: OverridesController, handler: OverridesController.prototype.apply },
      { controller: OverridesController, handler: OverridesController.prototype.confirm },
      { controller: OverridesController, handler: OverridesController.prototype.reject },
      { controller: ActivitiesController, handler: ActivitiesController.prototype.updateActivity },
      { controller: AssessmentsController, handler: AssessmentsController.prototype.update },
    ];

    for (const route of adminOnlyRoutes) {
      for (const user of [
        { id: TEACHER_LINKED_ID, role: 'TEACHER' },
        { id: PARENT_LINKED_ID, role: 'PARENT' },
        { id: STUDENT_ID, role: 'STUDENT' },
        { id: EMPLOYER_ID, role: 'EMPLOYER' },
      ]) {
        await expect(
          guard.canActivate(buildContext(route.controller, route.handler, { user })),
        ).rejects.toThrow(ForbiddenException);
      }

      await expect(
        guard.canActivate(
          buildContext(route.controller, route.handler, {
            user: { id: ADMIN_ID, role: 'URF_ADMIN' },
          }),
        ),
      ).resolves.toBe(true);
    }
  });
});
