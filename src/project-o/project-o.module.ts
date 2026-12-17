import { Module } from '@nestjs/common';
import { ConsentService } from './consent.service';
import { IdentityService } from './identity.service';
import { ProjectOStubGuardService } from './project-o-guard.service';
import { PROJECT_O_CONSENT_SERVICE, PROJECT_O_IDENTITY_SERVICE } from './project-o.tokens';

/**
 * Project O integration module.
 * To switch from stubs to the real Project O service later, swap the two
 * provider bindings below (PROJECT_O_IDENTITY_SERVICE and PROJECT_O_CONSENT_SERVICE).
 */
@Module({
  providers: [
    IdentityService,
    ConsentService,
    {
      provide: PROJECT_O_IDENTITY_SERVICE,
      useExisting: IdentityService,
    },
    {
      provide: PROJECT_O_CONSENT_SERVICE,
      useExisting: ConsentService,
    },
    ProjectOStubGuardService,
  ],
  exports: [
    IdentityService,
    ConsentService,
    PROJECT_O_IDENTITY_SERVICE,
    PROJECT_O_CONSENT_SERVICE,
    ProjectOStubGuardService,
  ],
})
export class ProjectOModule {}
