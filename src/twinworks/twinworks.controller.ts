import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
  Version,
} from '@nestjs/common';
import { PermissionsGuard } from '../access/permissions.guard';
import { RequirePermission } from '../access/require-permission.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RehearseDto } from './dto/rehearse.dto';
import { TwinWorksService } from './twinworks.service';

@Controller({
  path: 'twinworks',
  version: '1',
})
@UseGuards(JwtAuthGuard)
export class TwinWorksController {
  constructor(private readonly twinWorksService: TwinWorksService) {}

  @Get('roles')
  @Version('1')
  async listRoles(@Query('stream') stream?: string) {
    return this.twinWorksService.listRoles(stream);
  }

  @Get('supports')
  @Version('1')
  async listSupports() {
    return this.twinWorksService.listSupports();
  }

  @Post('rehearse')
  @Version('1')
  @UseGuards(PermissionsGuard)
  @RequirePermission('rehearsal.read', { personIdSource: 'body' })
  async rehearse(@Body() dto: RehearseDto, @CurrentUser() user: any) {
    return this.twinWorksService.rehearse(dto, { viewerRole: user?.role });
  }

  @Get(':personId/rehearsal')
  @Version('1')
  @UseGuards(PermissionsGuard)
  @RequirePermission('rehearsal.read', { personIdSource: 'params' })
  async getRehearsalForPerson(
    @Param('personId', new ParseUUIDPipe()) personId: string,
    @Query('roleId') roleId: string,
    @Query('supports') supports: string | string[] | undefined,
    @CurrentUser() user: any,
  ) {
    if (!roleId || typeof roleId !== 'string' || !roleId.trim()) {
      throw new BadRequestException('roleId query parameter is required');
    }
    const parsedSupports = Array.isArray(supports)
      ? supports.map((s) => s.trim()).filter(Boolean)
      : typeof supports === 'string' && supports.trim().length > 0
        ? supports
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
    return this.twinWorksService.rehearse(
      {
        personId,
        roleId: roleId.trim(),
        supports: parsedSupports,
      },
      { viewerRole: user?.role },
    );
  }
}
