import { Body, Controller, Get, Post, UseGuards, Version } from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../auth/roles.decorator';
import { RolesGuard } from '../../auth/roles.guard';
import { CreateSessionObservationDto } from './dto/create-session-observation.dto';
import { SessionsService } from './sessions.service';

@Controller({
  path: 'sessions',
  version: '1',
})
@UseGuards(JwtAuthGuard, RolesGuard)
export class SessionsController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Post('observations')
  @Version('1')
  @Roles('URF_ADMIN', 'TEACHER', 'FACILITATOR')
  async recordObservation(@Body() dto: CreateSessionObservationDto) {
    return this.sessionsService.recordObservation(dto);
  }

  @Get('fairness')
  @Version('1')
  @Roles('URF_ADMIN')
  async getFairnessReport() {
    return this.sessionsService.getFairnessReport();
  }
}
