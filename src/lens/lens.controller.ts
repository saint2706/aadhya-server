import { Controller, Get, Param, ParseUUIDPipe, UseGuards, Version } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { LensService } from './lens.service';

@Controller({
  path: 'lens',
  version: '1',
})
@UseGuards(JwtAuthGuard)
export class LensController {
  constructor(private readonly lensService: LensService) {}

  @Get('questions')
  @Version('1')
  async getQuestions() {
    return this.lensService.getActiveQuestions();
  }

  @Get(':personId/report')
  @Version('1')
  async getReport(
    @Param('personId', new ParseUUIDPipe()) personId: string,
    @CurrentUser() user: any,
  ) {
    return this.lensService.getReport(personId, { viewerRole: user?.role });
  }
}
