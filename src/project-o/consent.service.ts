import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  VALID_CONSENT_SCOPES,
  type ConsentCheckResult,
  type ConsentScope,
  type ProjectOConsentService,
} from './project-o.interfaces';

@Injectable()
export class ConsentService implements ProjectOConsentService {
  readonly isStub = true;
  private readonly logger = new Logger(ConsentService.name);

  check(_studentId: string, scope: ConsentScope): ConsentCheckResult {
    if (!VALID_CONSENT_SCOPES.has(scope)) {
      throw new BadRequestException(
        `Invalid consent scope "${String(scope)}". Allowed scopes: MATCHING, SHOWING_TO_EMPLOYERS`,
      );
    }

    this.logger.warn(`Project O consent check using placeholder stub (scope=${scope})`);

    return {
      allowed: true,
      stub: true,
      scope,
    };
  }
}
