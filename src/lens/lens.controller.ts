import { Controller, Get, Param, ParseUUIDPipe, UseGuards, Version } from '@nestjs/common';
import { PermissionsGuard } from '../access/permissions.guard';
import { RequirePermission } from '../access/require-permission.decorator';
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
  @UseGuards(PermissionsGuard)
  @RequirePermission('lens.read', { personIdSource: 'params' })
  async getReport(
    @Param('personId', new ParseUUIDPipe()) personId: string,
    @CurrentUser() user: any,
  ) {
    return this.lensService.getReport(personId, { viewerRole: user?.role });
  }

  @Get(':personId/results')
  @Version('1')
  @UseGuards(PermissionsGuard)
  @RequirePermission('lens.read', { personIdSource: 'params' })
  async getResults(
    @Param('personId', new ParseUUIDPipe()) personId: string,
    @CurrentUser() user: any,
  ) {
    return this.lensService.getResults(personId, { viewerRole: user?.role });
  }
}
