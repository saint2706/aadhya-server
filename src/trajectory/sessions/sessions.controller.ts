import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Post,
  UseGuards,
  Version,
} from '@nestjs/common';
import { normalizeUserRole } from '../../access/access.constants';
import { PermissionsGuard } from '../../access/permissions.guard';
import { RequirePermission } from '../../access/require-permission.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../auth/roles.decorator';
import { RolesGuard } from '../../auth/roles.guard';
import type { RespondentRole } from '../../scoring';
import { CreateSessionObservationDto } from './dto/create-session-observation.dto';
import { SessionsService } from './sessions.service';

@Controller({
  path: 'sessions',
  version: '1',
})
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class SessionsController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Post('observations')
  @Version('1')
  @Roles('URF_ADMIN', 'TEACHER', 'FACILITATOR')
  @RequirePermission('session.observe', { personIdSource: 'body' })
  async recordObservation(@Body() dto: CreateSessionObservationDto, @CurrentUser() user: any) {
    const callerId: string = user?.id ?? user?.sub;
    const callerRole = normalizeUserRole(user?.role);
    if (!callerId || !callerRole) {
      throw new ForbiddenException('Authenticated observer identity is required');
    }

    // Server sets observerId = authenticated user's id; only URF_ADMIN may record on behalf of another observer (audited)
    let effectiveObserverId = callerId;
    let delegatedObserver = false;
    if (dto.observerId && dto.observerId !== callerId) {
      if (callerRole !== 'URF_ADMIN') {
        throw new ForbiddenException(
          'Only URF_ADMIN may record observations on behalf of another observer',
        );
      }
      effectiveObserverId = dto.observerId;
      delegatedObserver = true;
    }

    const effectiveRespondentRole: RespondentRole =
      callerRole === 'URF_ADMIN'
        ? (dto.respondentRole ?? 'FACILITATOR')
        : typeof user?.rawRole === 'string' && user.rawRole.trim().toUpperCase() === 'FACILITATOR'
          ? 'FACILITATOR'
          : 'TEACHER';

    const includeIntelligence = callerRole === 'URF_ADMIN';

    const result = await this.sessionsService.recordObservation(
      {
        ...dto,
        observerId: effectiveObserverId,
        respondentRole: effectiveRespondentRole,
      },
      {
        recordedBy: callerId,
        delegatedObserver,
        includeIntelligence,
      },
    );

    if (!includeIntelligence) {
      return {
        acknowledged: true,
        visitId: result.visitId,
        personId: result.personId,
        sessionDate: result.sessionDate,
        sessionCode: result.sessionCode,
        role: result.role,
        observerId: result.observerId,
        profileHidden: result.profileHidden,
        scoringModel: result.scoringModel,
        scoresUpdated: result.scoresUpdated,
        eventsRecordedCount: result.eventsRecorded.length,
        ...(result.message ? { message: result.message } : {}),
      };
    }

    return result;
  }

  @Get('fairness')
  @Version('1')
  @Roles('URF_ADMIN')
  @RequirePermission('fairness.read')
  async getFairnessReport() {
    return this.sessionsService.getFairnessReport();
  }
}
