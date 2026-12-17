export type ConsentScope = 'MATCHING' | 'SHOWING_TO_EMPLOYERS';

export const VALID_CONSENT_SCOPES: ReadonlySet<ConsentScope> = new Set<ConsentScope>([
  'MATCHING',
  'SHOWING_TO_EMPLOYERS',
]);

export interface VerifyStudentIdResult {
  valid: boolean;
  stub: boolean;
  reason?: string;
}

export interface ConsentCheckResult {
  allowed: boolean;
  stub: boolean;
  scope?: ConsentScope;
  reason?: string;
}

export interface ProjectOIdentityService {
  readonly isStub: boolean;
  verifyStudentId(id: string): VerifyStudentIdResult | Promise<VerifyStudentIdResult>;
}

export interface ProjectOConsentService {
  readonly isStub: boolean;
  check(studentId: string, scope: ConsentScope): ConsentCheckResult | Promise<ConsentCheckResult>;
}
