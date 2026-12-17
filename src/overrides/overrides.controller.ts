import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
  Version,
} from '@nestjs/common';
import { PermissionsGuard } from '../access/permissions.guard';
import { RequirePermission } from '../access/require-permission.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  CreateOverrideRequestDto,
  RejectOverrideRequestDto,
} from './dto/create-override-request.dto';
import { OverridesService } from './overrides.service';

@Controller({
  path: 'overrides',
  version: '1',
})
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OverridesController {
  constructor(private readonly overridesService: OverridesService) {}

  @Post()
  @Version('1')
  @RequirePermission('override.request', { personIdSource: 'body' })
  async createRequest(@Body() dto: CreateOverrideRequestDto, @CurrentUser() user: any) {
    return this.overridesService.createRequest(dto, user.id);
  }

  @Get('person/:personId')
  @Version('1')
  @RequirePermission('override.request', { personIdSource: 'params' })
  async listForPerson(@Param('personId', new ParseUUIDPipe()) personId: string) {
    return this.overridesService.listForPerson(personId);
  }

  @Post(':id/apply')
  @Version('1')
  @RequirePermission('override.apply.raise')
  async apply(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: any) {
    return this.overridesService.apply(id, { id: user.id, role: user.role });
  }

  @Post(':id/confirm')
  @Version('1')
  @RequirePermission('override.apply.lower')
  async confirm(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: any) {
    return this.overridesService.confirm(id, { id: user.id, role: user.role });
  }

  @Post(':id/reject')
  @Version('1')
  @RequirePermission('override.apply.raise')
  async reject(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RejectOverrideRequestDto,
    @CurrentUser() user: any,
  ) {
    return this.overridesService.reject(id, { id: user.id, role: user.role }, dto);
  }
}
