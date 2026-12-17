export const USER_ROLES = ['URF_ADMIN', 'TEACHER', 'PARENT', 'STUDENT', 'EMPLOYER'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const PERMISSION_ACTIONS = [
  'lens.submit',
  'session.observe',
  'lens.read',
  'plan.read',
  'score.history.read',
  'override.request',
  'override.apply.raise',
  'override.apply.lower',
  'settings.edit',
  'rehearsal.read',
  'fairness.read',
] as const;
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export const PERMISSION_SCOPES = [
  'ALL',
  'OWN_STUDENTS',
  'OWN_CHILD',
  'SELF',
  'CONSENT_SCOPED',
  'NONE',
] as const;
export type PermissionScope = (typeof PERMISSION_SCOPES)[number];

export const LINK_TYPES = ['TEACHER_STUDENT', 'PARENT_CHILD', 'STUDENT_STUDENT'] as const;
export type LinkType = (typeof LINK_TYPES)[number];

export const ACTIVE_LINK_TYPES = ['TEACHER_STUDENT', 'PARENT_CHILD'] as const;
export type ActiveLinkType = (typeof ACTIVE_LINK_TYPES)[number];

const LEGACY_ROLE_MAP: Readonly<Record<string, UserRole>> = Object.freeze({
  URF_ADMIN: 'URF_ADMIN',
  ADMIN: 'URF_ADMIN',
  TEACHER: 'TEACHER',
  FACILITATOR: 'TEACHER',
  EDUCATOR: 'TEACHER',
  PARENT: 'PARENT',
  STUDENT: 'STUDENT',
  USER: 'STUDENT',
  EMPLOYER: 'EMPLOYER',
});

/**
 * Normalize legacy or mixed-case person.role strings into canonical spec 4.1 UserRole values.
 * Returns null for unrecognized roles (enforcing default deny).
 */
export function normalizeUserRole(role: string | null | undefined): UserRole | null {
  if (!role || typeof role !== 'string') {
    return null;
  }
  const key = role.trim().toUpperCase();
  return LEGACY_ROLE_MAP[key] ?? null;
}

export interface RolePermissionSeedRow {
  role: UserRole;
  action: PermissionAction;
  scope: PermissionScope;
}

/**
 * Spec 4.2 permission matrix (5 roles x 11 actions = 55 rows).
 */
export const DEFAULT_ROLE_PERMISSIONS: ReadonlyArray<RolePermissionSeedRow> = Object.freeze([
  // URF_ADMIN
  { role: 'URF_ADMIN', action: 'lens.submit', scope: 'ALL' },
  { role: 'URF_ADMIN', action: 'session.observe', scope: 'ALL' },
  { role: 'URF_ADMIN', action: 'lens.read', scope: 'ALL' },
  { role: 'URF_ADMIN', action: 'plan.read', scope: 'ALL' },
  { role: 'URF_ADMIN', action: 'score.history.read', scope: 'ALL' },
  { role: 'URF_ADMIN', action: 'override.request', scope: 'ALL' },
  { role: 'URF_ADMIN', action: 'override.apply.raise', scope: 'ALL' },
  { role: 'URF_ADMIN', action: 'override.apply.lower', scope: 'ALL' },
  { role: 'URF_ADMIN', action: 'settings.edit', scope: 'ALL' },
  { role: 'URF_ADMIN', action: 'rehearsal.read', scope: 'ALL' },
  { role: 'URF_ADMIN', action: 'fairness.read', scope: 'ALL' },

  // TEACHER (includes facilitator)
  { role: 'TEACHER', action: 'lens.submit', scope: 'OWN_STUDENTS' },
  { role: 'TEACHER', action: 'session.observe', scope: 'OWN_STUDENTS' },
  { role: 'TEACHER', action: 'lens.read', scope: 'OWN_STUDENTS' },
  { role: 'TEACHER', action: 'plan.read', scope: 'OWN_STUDENTS' },
  { role: 'TEACHER', action: 'score.history.read', scope: 'NONE' },
  { role: 'TEACHER', action: 'override.request', scope: 'OWN_STUDENTS' },
  { role: 'TEACHER', action: 'override.apply.raise', scope: 'NONE' },
  { role: 'TEACHER', action: 'override.apply.lower', scope: 'NONE' },
  { role: 'TEACHER', action: 'settings.edit', scope: 'NONE' },
  { role: 'TEACHER', action: 'rehearsal.read', scope: 'OWN_STUDENTS' },
  { role: 'TEACHER', action: 'fairness.read', scope: 'NONE' },

  // PARENT
  { role: 'PARENT', action: 'lens.submit', scope: 'OWN_CHILD' },
  { role: 'PARENT', action: 'session.observe', scope: 'NONE' },
  { role: 'PARENT', action: 'lens.read', scope: 'NONE' },
  { role: 'PARENT', action: 'plan.read', scope: 'OWN_CHILD' },
  { role: 'PARENT', action: 'score.history.read', scope: 'NONE' },
  { role: 'PARENT', action: 'override.request', scope: 'NONE' },
  { role: 'PARENT', action: 'override.apply.raise', scope: 'NONE' },
  { role: 'PARENT', action: 'override.apply.lower', scope: 'NONE' },
  { role: 'PARENT', action: 'settings.edit', scope: 'NONE' },
  { role: 'PARENT', action: 'rehearsal.read', scope: 'NONE' },
  { role: 'PARENT', action: 'fairness.read', scope: 'NONE' },

  // STUDENT
  { role: 'STUDENT', action: 'lens.submit', scope: 'SELF' },
  { role: 'STUDENT', action: 'session.observe', scope: 'NONE' },
  { role: 'STUDENT', action: 'lens.read', scope: 'NONE' },
  { role: 'STUDENT', action: 'plan.read', scope: 'NONE' },
  { role: 'STUDENT', action: 'score.history.read', scope: 'NONE' },
  { role: 'STUDENT', action: 'override.request', scope: 'NONE' },
  { role: 'STUDENT', action: 'override.apply.raise', scope: 'NONE' },
  { role: 'STUDENT', action: 'override.apply.lower', scope: 'NONE' },
  { role: 'STUDENT', action: 'settings.edit', scope: 'NONE' },
  { role: 'STUDENT', action: 'rehearsal.read', scope: 'NONE' },
  { role: 'STUDENT', action: 'fairness.read', scope: 'NONE' },

  // EMPLOYER
  { role: 'EMPLOYER', action: 'lens.submit', scope: 'NONE' },
  { role: 'EMPLOYER', action: 'session.observe', scope: 'NONE' },
  { role: 'EMPLOYER', action: 'lens.read', scope: 'NONE' },
  { role: 'EMPLOYER', action: 'plan.read', scope: 'NONE' },
  { role: 'EMPLOYER', action: 'score.history.read', scope: 'NONE' },
  { role: 'EMPLOYER', action: 'override.request', scope: 'NONE' },
  { role: 'EMPLOYER', action: 'override.apply.raise', scope: 'NONE' },
  { role: 'EMPLOYER', action: 'override.apply.lower', scope: 'NONE' },
  { role: 'EMPLOYER', action: 'settings.edit', scope: 'NONE' },
  { role: 'EMPLOYER', action: 'rehearsal.read', scope: 'CONSENT_SCOPED' },
  { role: 'EMPLOYER', action: 'fairness.read', scope: 'NONE' },
]);

export interface LinkTypePermissionSeedRow {
  linkType: LinkType;
  action: PermissionAction;
  active: boolean;
}

/**
 * Spec 4.5 link-type -> permission mapping (stored in link_type_permissions table).
 * Only TEACHER_STUDENT and PARENT_CHILD are active in the first release.
 * STUDENT_STUDENT grants nothing.
 */
export const DEFAULT_LINK_TYPE_PERMISSIONS: ReadonlyArray<LinkTypePermissionSeedRow> =
  Object.freeze([
    { linkType: 'TEACHER_STUDENT', action: 'lens.submit', active: true },
    { linkType: 'TEACHER_STUDENT', action: 'session.observe', active: true },
    { linkType: 'TEACHER_STUDENT', action: 'lens.read', active: true },
    { linkType: 'TEACHER_STUDENT', action: 'plan.read', active: true },
    { linkType: 'TEACHER_STUDENT', action: 'override.request', active: true },
    { linkType: 'TEACHER_STUDENT', action: 'rehearsal.read', active: true },

    { linkType: 'PARENT_CHILD', action: 'lens.submit', active: true },
    { linkType: 'PARENT_CHILD', action: 'plan.read', active: true },
  ]);

export function scopeToRequiredLinkType(scope: PermissionScope): ActiveLinkType | null {
  if (scope === 'OWN_STUDENTS') {
    return 'TEACHER_STUDENT';
  }
  if (scope === 'OWN_CHILD') {
    return 'PARENT_CHILD';
  }
  return null;
}
