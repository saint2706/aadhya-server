import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  type ConsentScope,
  type ProjectOConsentService,
  type ProjectOIdentityService,
} from './project-o.interfaces';
import { PROJECT_O_CONSENT_SERVICE, PROJECT_O_IDENTITY_SERVICE } from './project-o.tokens';
import {
  isAllowStubsForRealDataEnabled,
  isSampleStudent,
  type SampleCheckPerson,
} from './sample-students';

export interface ProjectOGuardResult {
  idStub: boolean;
  consentStub: boolean;
  isSample: boolean;
  stubsActive: boolean;
  scope: ConsentScope;
}

export interface ProjectOGuardOptions {
  studentId?: string | null;
  allowStubsForRealData?: boolean;
}

@Injectable()
export class ProjectOStubGuardService {
  private readonly logger = new Logger(ProjectOStubGuardService.name);

  constructor(
    @Inject(PROJECT_O_IDENTITY_SERVICE)
    private readonly identityService: ProjectOIdentityService,
    @Inject(PROJECT_O_CONSENT_SERVICE)
    private readonly consentService: ProjectOConsentService,
  ) {}

  async checkAndGuard(
    person: SampleCheckPerson,
    scope: ConsentScope,
    options?: ProjectOGuardOptions,
  ): Promise<ProjectOGuardResult> {
    const candidateStudentId =
      typeof options?.studentId === 'string' && options.studentId.trim().length > 0
        ? options.studentId.trim()
        : typeof person.metadata?.studentId === 'string' &&
            person.metadata.studentId.trim().length > 0
          ? person.metadata.studentId.trim()
          : null;

    let idStub = this.identityService.isStub;
    if (candidateStudentId) {
      const idResult = await this.identityService.verifyStudentId(candidateStudentId);
      idStub = idResult.stub;
      if (!idResult.valid) {
        throw new BadRequestException(idResult.reason ?? 'Invalid Project O student ID');
      }
    } else if (idStub) {
      this.logger.warn(
        'Project O identity check skipped (no studentId set); placeholder stub active',
      );
    }

    const consentResult = await this.consentService.check(
      candidateStudentId ?? person.id ?? '',
      scope,
    );
    const consentStub = consentResult.stub;
    if (!consentResult.allowed) {
      throw new ForbiddenException(
        consentResult.reason ?? `Consent is required for scope ${scope}`,
      );
    }

    const stubsActive =
      idStub || consentStub || this.identityService.isStub || this.consentService.isStub;
    const allowReal = options?.allowStubsForRealData ?? isAllowStubsForRealDataEnabled();
    const sample = isSampleStudent(person);

    if (stubsActive && !allowReal && !sample) {
      throw new ForbiddenException(
        'Project O identity/consent stubs are active: only sample students (P-01..P-12 or sample-flagged person metadata) are allowed while ALLOW_STUBS_FOR_REAL_DATA is false',
      );
    }

    return {
      idStub,
      consentStub,
      isSample: sample,
      stubsActive,
      scope,
    };
  }
}
