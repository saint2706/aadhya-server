import {
  Controller,
  ForbiddenException,
  Get,
  Post,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  Version,
} from '@nestjs/common';
import { normalizeUserRole } from '../access/access.constants';
import { PermissionsGuard } from '../access/permissions.guard';
import { RequirePermission } from '../access/require-permission.decorator';
import { ResponsesService } from './responses.service';
import { CreateResponseDto } from './dto/create-response.dto';
import { SubmitAnswerDto } from '../activities/dto/submit-answer.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { RespondentRole } from '../scoring';

@Controller({
  path: 'responses',
  version: '1',
})
@UseGuards(JwtAuthGuard)
export class ResponsesController {
  constructor(private readonly responsesService: ResponsesService) {}

  @Post()
  @Version('1')
  @UseGuards(PermissionsGuard)
  @RequirePermission('settings.edit')
  async create(@Body() createResponseDto: CreateResponseDto) {
    return await this.responsesService.create(createResponseDto);
  }

  @Post('submit-answer')
  @Version('1')
  @UseGuards(PermissionsGuard)
  @RequirePermission('lens.submit', { personIdSource: 'body', defaultToSelfIfMissing: true })
  async submitAnswer(@Body() submitAnswerDto: SubmitAnswerDto, @CurrentUser() user: any) {
    const callerId: string = user?.id ?? user?.sub;
    const callerRole = normalizeUserRole(user?.role);
    if (!callerId || !callerRole) {
      throw new ForbiddenException('Authenticated user role is required');
    }

    const targetPersonId = submitAnswerDto.personId ?? callerId;
    if (callerRole === 'STUDENT' && targetPersonId !== callerId) {
      throw new ForbiddenException('Students may only submit answers for themselves');
    }

    // observerId is always the authenticated user; only URF_ADMIN may submit on behalf of another observer (audited)
    let observerId = callerId;
    let delegatedObserver = false;
    if (submitAnswerDto.observerId && submitAnswerDto.observerId !== callerId) {
      if (callerRole !== 'URF_ADMIN') {
        throw new ForbiddenException(
          'Only URF_ADMIN may submit answers on behalf of another observer',
        );
      }
      observerId = submitAnswerDto.observerId;
      delegatedObserver = true;
    }

    // respondentRole is derived on the server from caller role / link type, never trusted from body for non-admins
    let respondentRole: RespondentRole;
    if (callerRole === 'STUDENT') {
      respondentRole = 'STUDENT';
    } else if (callerRole === 'TEACHER') {
      respondentRole =
        typeof user?.rawRole === 'string' && user.rawRole.trim().toUpperCase() === 'FACILITATOR'
          ? 'FACILITATOR'
          : 'TEACHER';
    } else if (callerRole === 'PARENT') {
      respondentRole = 'PARENT';
    } else if (callerRole === 'URF_ADMIN') {
      respondentRole =
        submitAnswerDto.respondentRole ?? (targetPersonId === callerId ? 'STUDENT' : 'TEACHER');
    } else {
      throw new ForbiddenException('Role is not permitted to submit answers');
    }

    // profileHidden is settable only by URF_ADMIN or TEACHER
    if (
      submitAnswerDto.profileHidden !== undefined &&
      callerRole !== 'URF_ADMIN' &&
      callerRole !== 'TEACHER'
    ) {
      throw new ForbiddenException('Only URF_ADMIN or TEACHER may set profileHidden');
    }

    const result = await this.responsesService.submitAnswer(
      submitAnswerDto.activityId,
      submitAnswerDto.optionValue,
      targetPersonId,
      submitAnswerDto.timeSpentSeconds,
      {
        respondentRole,
        observerId,
        profileHidden:
          callerRole === 'URF_ADMIN' || callerRole === 'TEACHER'
            ? submitAnswerDto.profileHidden
            : undefined,
        recordedBy: callerId,
        delegatedObserver,
      },
    );

    if (result.scoringModel === 'EVIDENCE_STEP' && callerRole !== 'URF_ADMIN') {
      return {
        acknowledged: true,
        domain: result.domain,
        visitId: result.visitId,
        visitClosed: result.visitClosed,
        scoringModel: result.scoringModel,
      };
    }

    return result;
  }

  @Get()
  @Version('1')
  @UseGuards(PermissionsGuard)
  @RequirePermission('score.history.read', { allowSelf: true, personIdSource: 'query' })
  async findAll(
    @Query('personId') personId?: string,
    @Query('activityId') activityId?: string,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ) {
    return await this.responsesService.findAll({
      personId,
      activityId,
      limit,
      offset,
    });
  }

  @Get('my-responses')
  @Version('1')
  async getMyResponses(@CurrentUser() user: any) {
    return await this.responsesService.findByPerson(user.id ?? user.sub);
  }

  @Get('my-stats')
  @Version('1')
  async getMyStats(@CurrentUser() user: any) {
    return await this.responsesService.getPersonStats(user.id ?? user.sub);
  }

  @Get(':id')
  @Version('1')
  @UseGuards(PermissionsGuard)
  @RequirePermission('score.history.read')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    return await this.responsesService.findOne(id);
  }

  @Get('person/:personId')
  @Version('1')
  @UseGuards(PermissionsGuard)
  @RequirePermission('score.history.read', { allowSelf: true, personIdSource: 'params' })
  async findByPerson(@Param('personId', ParseUUIDPipe) personId: string) {
    return await this.responsesService.findByPerson(personId);
  }

  @Get('activity/:activityId')
  @Version('1')
  @UseGuards(PermissionsGuard)
  @RequirePermission('score.history.read')
  async findByActivity(@Param('activityId', ParseUUIDPipe) activityId: string) {
    return await this.responsesService.findByActivity(activityId);
  }

  @Get('person/:personId/stats')
  @Version('1')
  @UseGuards(PermissionsGuard)
  @RequirePermission('score.history.read', { allowSelf: true, personIdSource: 'params' })
  async getPersonStats(@Param('personId', ParseUUIDPipe) personId: string) {
    return await this.responsesService.getPersonStats(personId);
  }
}
