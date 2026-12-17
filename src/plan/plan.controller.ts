import { Controller, Get, Param, ParseUUIDPipe, UseGuards, Version } from '@nestjs/common';
import { PermissionsGuard } from '../access/permissions.guard';
import { RequirePermission } from '../access/require-permission.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PlanService } from './plan.service';

@Controller({
  path: 'plan',
  version: '1',
})
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PlanController {
  constructor(private readonly planService: PlanService) {}

  @Get(':personId')
  @Version('1')
  @RequirePermission('plan.read', { personIdSource: 'params' })
  async getLivingPlan(
    @Param('personId', new ParseUUIDPipe()) personId: string,
    @CurrentUser() user: any,
  ) {
    return this.planService.getLivingPlan(personId, { viewerRole: user?.role });
  }
}
