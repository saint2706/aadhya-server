import { Injectable, Logger } from '@nestjs/common';
import { idIsValid } from '../trajectory/engine/identity';
import type { ProjectOIdentityService, VerifyStudentIdResult } from './project-o.interfaces';

export const PROJECT_O_STUDENT_ID_PATTERN = /^[A-Z]{2}-\d{2}-[A-Z]{3}-\d{5}-\d$/;

@Injectable()
export class IdentityService implements ProjectOIdentityService {
  readonly isStub = true;
  private readonly logger = new Logger(IdentityService.name);

  verifyStudentId(id: string): VerifyStudentIdResult {
    this.logger.warn('Project O identity verification using placeholder stub');

    if (typeof id !== 'string' || !PROJECT_O_STUDENT_ID_PATTERN.test(id)) {
      return {
        valid: false,
        stub: true,
        reason: 'Invalid student ID format (expected AA-00-AAA-00000-0)',
      };
    }

    if (!idIsValid(id)) {
      return {
        valid: false,
        stub: true,
        reason: 'Invalid student ID check digit',
      };
    }

    return {
      valid: true,
      stub: true,
    };
  }
}
