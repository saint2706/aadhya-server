import { Body, Controller, Get, Param, Patch, UseGuards, Version } from '@nestjs/common';
import { IsDefined } from 'class-validator';
import { PermissionsGuard } from '../access/permissions.guard';
import { RequirePermission } from '../access/require-permission.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { SettingsKey } from './settings.schema';
import { SettingsService } from './settings.service';

export class UpdateSettingDto {
  @IsDefined()
  value: unknown;
}

@Controller({
  path: 'settings',
  version: '1',
})
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission('settings.edit')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  @Version('1')
  async getAll() {
    return this.settingsService.getAll();
  }

  @Patch(':key')
  @Version('1')
  async updateSetting(
    @Param('key') key: string,
    @Body() dto: UpdateSettingDto,
    @CurrentUser() user: any,
  ) {
    return this.settingsService.set(key as SettingsKey, dto.value as any, {
      updatedBy: user?.id ?? null,
    });
  }
}
