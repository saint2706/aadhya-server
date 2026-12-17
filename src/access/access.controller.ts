import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
  Version,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AccessService } from './access.service';
import { CreateAccessLinkDto } from './dto/create-access-link.dto';
import { DeleteAccessLinkDto, UpdateLinkTypePermissionDto } from './dto/delete-access-link.dto';
import { PermissionsGuard } from './permissions.guard';
import { RequirePermission } from './require-permission.decorator';

@Controller({
  path: 'access',
  version: '1',
})
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission('settings.edit')
export class AccessController {
  constructor(private readonly accessService: AccessService) {}

  @Post('links')
  @Version('1')
  async createLink(@Body() dto: CreateAccessLinkDto, @CurrentUser() user: any) {
    return this.accessService.createLink(dto, user.id);
  }

  @Delete('links')
  @Version('1')
  async deleteLink(
    @Body() body: DeleteAccessLinkDto,
    @Query('id') id?: string,
    @Query('personId') personId?: string,
    @Query('relatedPersonId') relatedPersonId?: string,
    @Query('relationType') relationType?: string,
  ) {
    return this.accessService.deleteLink({
      id: body?.id ?? id,
      personId: body?.personId ?? personId,
      relatedPersonId: body?.relatedPersonId ?? relatedPersonId,
      relationType: (body?.relationType ?? relationType) as any,
    });
  }

  @Delete('links/:id')
  @Version('1')
  async deleteLinkById(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.accessService.deleteLinkById(id);
  }

  @Get('links')
  @Version('1')
  async listLinks(
    @Query('personId') personId?: string,
    @Query('relatedPersonId') relatedPersonId?: string,
    @Query('relationType') relationType?: string,
  ) {
    return this.accessService.listLinks({ personId, relatedPersonId, relationType });
  }

  @Get('permissions')
  @Version('1')
  async listPermissions() {
    const [rolePermissions, linkTypePermissions] = await Promise.all([
      this.accessService.listRolePermissions(),
      this.accessService.listLinkTypePermissions(),
    ]);
    return { rolePermissions, linkTypePermissions };
  }

  @Patch('link-type-permissions')
  @Version('1')
  async updateLinkTypePermission(@Body() dto: UpdateLinkTypePermissionDto) {
    return this.accessService.upsertLinkTypePermission(dto);
  }
}
